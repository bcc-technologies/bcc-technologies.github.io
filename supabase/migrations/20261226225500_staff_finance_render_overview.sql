-- Partial indexes to keep startup OOM recovery and Finance/Ops overview fast.
create index if not exists idx_map_api_jobs_running_started
  on map_api.jobs ((coalesce(started_at, created_at)))
  where status = 'running';

create index if not exists idx_usage_events_v1_mcp_started
  on map_metering.usage_events (started_at_utc desc)
  where route_template like '/v1/%' or route_template like '/mcp%';

create or replace function private.get_staff_finance_render_overview(range_days integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'private', 'map_api', 'map_metering', 'pg_temp'
as $function$
declare
  v_days integer := greatest(1, least(coalesce(range_days, 30), 365));
  v_cutoff timestamptz := now() - make_interval(days => v_days);
  v_cutoff_30d timestamptz := now() - interval '30 days';
  v_cutoff_7d timestamptz := now() - interval '7 days';

  v_paying_mrr numeric := 0;
  v_trialing_mrr numeric := 0;
  v_paying_subs integer := 0;
  v_trialing_subs integer := 0;
  v_sub_breakdown jsonb := '[]'::jsonb;

  v_api_events_30d integer := 0;
  v_api_credits_30d numeric := 0;
  v_api_revenue_30d numeric := 0;
  v_total_monthly_usd numeric := 0;

  v_jobs_total integer := 0;
  v_jobs_7d integer := 0;
  v_jobs_failed integer := 0;
  v_jobs_oom_or_restart integer := 0;
  v_jobs_orphaned_running integer := 0;

  v_analyses_count integer := 0;
  v_analyses_7d integer := 0;
  v_active_actors integer := 0;
  v_avg_compute_ms numeric := 0;
  v_p95_compute_ms numeric := 0;

  v_live_keys integer := 0;
  v_test_keys integer := 0;
  v_keys_used_7d integer := 0;

  v_credits_consumed numeric := 0;
  v_active_quota_accounts integer := 0;

  v_req_count integer := 0;
  v_http_5xx integer := 0;
  v_http_429 integer := 0;
  v_http_402 integer := 0;
  v_http_413 integer := 0;
  v_p95_wall_ms numeric := 0;
  v_analysis_p95_wall_ms numeric := 0;
  v_max_rss_mb numeric := 0;
  v_avg_rss_mb numeric := 0;

  v_signals_open integer := 0;
  v_signals_high_open integer := 0;
  v_signals_oom_window integer := 0;
  v_signals_explicit_window integer := 0;
  v_recent_signals jsonb := '[]'::jsonb;

  v_ram_pressure boolean := false;
  v_recommended_action text := 'stay_free';
  v_recommended_tier text := 'free';
  v_status_tone text := 'neutral';
begin
  if auth.uid() is null or not (private.can_manage_signals() or private.is_admin()) then
    raise exception 'Permiso insuficiente.' using errcode = '42501';
  end if;

  -- 1. Live Stripe subscriptions (normalized monthly USD)
  with live_subs as (
    select
      bs.status,
      coalesce(lp.product_key, bs.product_key, 'unknown') as product_key,
      coalesce(lp.display_name, bs.product_key, 'Plan') as plan_name,
      coalesce(bpc.recurring_interval, 'month') as recurring_interval,
      case
        when lower(coalesce(bpc.currency, 'usd')) = 'usd' and bpc.unit_amount is not null then
          case
            when bpc.recurring_interval = 'year' then round((bpc.unit_amount::numeric / 100.0) / 12.0, 2)
            else round(bpc.unit_amount::numeric / 100.0, 2)
          end
        else 0::numeric
      end as monthly_usd
    from public.billing_subscriptions bs
    left join public.billing_price_catalog bpc
      on bpc.stripe_price_id = bs.stripe_price_id
     and bpc.livemode = bs.livemode
    left join public.license_plans lp
      on lp.id = coalesce(bs.plan_id, bpc.plan_id)
    where bs.livemode = true
      and bs.status in ('active', 'trialing')
  )
  select
    coalesce(sum(monthly_usd) filter (where status = 'active'), 0),
    coalesce(sum(monthly_usd) filter (where status = 'trialing'), 0),
    count(*) filter (where status = 'active'),
    count(*) filter (where status = 'trialing'),
    coalesce((
      select jsonb_agg(jsonb_build_object(
        'productKey', product_key,
        'planName', plan_name,
        'status', status,
        'interval', recurring_interval,
        'count', cnt,
        'monthlyUsd', mrr
      ) order by mrr desc, plan_name asc)
      from (
        select product_key, plan_name, status, recurring_interval, count(*)::integer as cnt, sum(monthly_usd) as mrr
        from live_subs
        group by product_key, plan_name, status, recurring_interval
      ) grouped
    ), '[]'::jsonb)
  into v_paying_mrr, v_trialing_mrr, v_paying_subs, v_trialing_subs, v_sub_breakdown
  from live_subs;

  -- 2. API billing events (last 30d normalized for monthly run-rate comparison)
  select
    count(*)::integer,
    round(coalesce(sum(
      case
        when (result_json->>'credits_added') ~ '^-?[0-9]+(\.[0-9]+)?$' then (result_json->>'credits_added')::numeric
        when (result_json->>'credits_granted') ~ '^-?[0-9]+(\.[0-9]+)?$' then (result_json->>'credits_granted')::numeric
        else 0::numeric
      end
    ), 0), 2),
    round(coalesce(sum(
      case
        when (result_json->>'amount_usd') ~ '^-?[0-9]+(\.[0-9]+)?$' then (result_json->>'amount_usd')::numeric
        when (result_json->>'price_usd') ~ '^-?[0-9]+(\.[0-9]+)?$' then (result_json->>'price_usd')::numeric
        when (result_json->>'amount_cents') ~ '^-?[0-9]+(\.[0-9]+)?$' then ((result_json->>'amount_cents')::numeric / 100.0)
        else 0::numeric
      end
    ), 0), 2)
  into v_api_events_30d, v_api_credits_30d, v_api_revenue_30d
  from map_api.billing_events
  where processed_at >= v_cutoff_30d
    and result_json is not null;

  v_total_monthly_usd := round(coalesce(v_paying_mrr, 0) + coalesce(v_api_revenue_30d, 0), 2);

  -- 3. MAP-Nano Jobs & OOM/orphan signals
  select
    count(*) filter (where created_at >= v_cutoff)::integer,
    count(*) filter (where created_at >= v_cutoff_7d)::integer,
    count(*) filter (where created_at >= v_cutoff and status = 'failed')::integer,
    count(*) filter (where created_at >= v_cutoff and error_code = 'server_restart_or_oom')::integer,
    count(*) filter (where status = 'running' and coalesce(started_at, created_at) < now() - interval '10 minutes')::integer
  into v_jobs_total, v_jobs_7d, v_jobs_failed, v_jobs_oom_or_restart, v_jobs_orphaned_running
  from map_api.jobs;

  -- 4. Analyses & compute latency
  select
    count(*) filter (where created_at >= v_cutoff)::integer,
    count(*) filter (where created_at >= v_cutoff_7d)::integer,
    count(distinct actor_key) filter (where created_at >= v_cutoff)::integer,
    round(coalesce(avg(compute_ms) filter (where created_at >= v_cutoff and compute_ms is not null), 0)::numeric, 1),
    round(coalesce(percentile_cont(0.95) within group (order by compute_ms) filter (where created_at >= v_cutoff and compute_ms is not null), 0)::numeric, 1)
  into v_analyses_count, v_analyses_7d, v_active_actors, v_avg_compute_ms, v_p95_compute_ms
  from map_api.analyses;

  -- 5. API Keys
  select
    count(*) filter (where revoked_at is null and environment = 'live')::integer,
    count(*) filter (where revoked_at is null and environment <> 'live')::integer,
    count(*) filter (where revoked_at is null and last_used_at >= v_cutoff_7d)::integer
  into v_live_keys, v_test_keys, v_keys_used_7d
  from map_api.api_keys;

  -- 6. Nano Credits consumed & quota accounts
  select
    round(coalesce(sum(settled_units), 0)::numeric / 1000.0, 2)
  into v_credits_consumed
  from map_metering.quota_reservations
  where policy_version = 'nano-credits-v1'
    and state = 'settled'
    and created_at_utc >= v_cutoff;

  select count(*)::integer
  into v_active_quota_accounts
  from map_metering.quota_accounts
  where policy_version = 'nano-credits-v1';

  -- 7. HTTP / MCP Telemetry + Peak RSS Memory (vs Render 512 MB limit)
  select
    count(*)::integer,
    count(*) filter (where status_code >= 500)::integer,
    count(*) filter (where status_code = 429)::integer,
    count(*) filter (where status_code = 402)::integer,
    count(*) filter (where status_code = 413)::integer,
    round(coalesce(percentile_cont(0.95) within group (order by wall_ms) filter (where wall_ms is not null), 0)::numeric, 1),
    round(coalesce(percentile_cont(0.95) within group (order by wall_ms) filter (where wall_ms is not null and route_template = '/v1/nano/analyses'), 0)::numeric, 1),
    round(coalesce(max(greatest(coalesce(process_peak_rss_bytes, 0), coalesce(worker_peak_rss_bytes, 0))), 0)::numeric / 1048576.0, 1),
    round(coalesce(avg(greatest(coalesce(process_peak_rss_bytes, 0), coalesce(worker_peak_rss_bytes, 0))) filter (where coalesce(process_peak_rss_bytes, 0) > 0 or coalesce(worker_peak_rss_bytes, 0) > 0), 0)::numeric / 1048576.0, 1)
  into
    v_req_count, v_http_5xx, v_http_429, v_http_402, v_http_413,
    v_p95_wall_ms, v_analysis_p95_wall_ms, v_max_rss_mb, v_avg_rss_mb
  from map_metering.usage_events
  where started_at_utc >= v_cutoff
    and (route_template like '/v1/%' or route_template like '/mcp%');

  -- 8. Capacity signals
  select
    count(*) filter (where status <> 'resolved')::integer,
    count(*) filter (where status <> 'resolved' and severity in ('high', 'critical'))::integer,
    count(*) filter (where created_at >= v_cutoff and signal_type in ('server_restart_or_oom', 'compute_timeout_or_error'))::integer,
    count(*) filter (where created_at >= v_cutoff and source in ('ai_agent', 'api_client'))::integer
  into v_signals_open, v_signals_high_open, v_signals_oom_window, v_signals_explicit_window
  from map_api.capacity_signals;

  select coalesce(jsonb_agg(jsonb_build_object(
    'signalId', s.signal_id,
    'source', s.source,
    'signalType', s.signal_type,
    'severity', s.severity,
    'summary', s.summary,
    'status', s.status,
    'occurrences', s.occurrence_count,
    'estimatedMonthlyImages', s.estimated_monthly_images,
    'typicalResolutionMp', s.typical_resolution_mp,
    'updatedAt', s.updated_at
  ) order by (s.status = 'resolved'), s.updated_at desc), '[]'::jsonb)
  into v_recent_signals
  from (
    select *
    from map_api.capacity_signals
    order by (status = 'resolved'), updated_at desc
    limit 8
  ) s;

  -- 9. Deterministic Render scaling recommendation
  v_ram_pressure := (
    v_max_rss_mb >= 410
    or v_jobs_orphaned_running > 0
    or v_jobs_oom_or_restart > 0
    or v_signals_oom_window > 0
  );

  if v_ram_pressure and v_total_monthly_usd >= 25 then
    v_recommended_action := 'upgrade_standard_funded';
    v_recommended_tier := 'standard';
    v_status_tone := 'danger';
  elsif v_ram_pressure then
    v_recommended_action := 'upgrade_standard_pressure';
    v_recommended_tier := 'standard';
    v_status_tone := 'warning';
  elsif v_total_monthly_usd >= 25 and (v_paying_subs > 0 or v_analyses_count > 0 or v_live_keys > 0) then
    v_recommended_action := 'standard_funded_ready';
    v_recommended_tier := 'standard';
    v_status_tone := 'success';
  elsif v_total_monthly_usd >= 7 and (v_analyses_count > 0 or v_live_keys > 0 or v_signals_open > 0) then
    v_recommended_action := 'starter_funded_ready';
    v_recommended_tier := 'starter';
    v_status_tone := 'success';
  else
    v_recommended_action := 'stay_free';
    v_recommended_tier := 'free';
    v_status_tone := 'neutral';
  end if;

  return jsonb_build_object(
    'generatedAt', now(),
    'rangeDays', v_days,
    'revenue', jsonb_build_object(
      'activePayingMrrUsd', v_paying_mrr,
      'trialingMrrUsd', v_trialing_mrr,
      'activePayingSubscriptions', v_paying_subs,
      'trialingSubscriptions', v_trialing_subs,
      'apiBillingEvents30d', v_api_events_30d,
      'apiCreditsGranted30d', v_api_credits_30d,
      'apiRevenue30dUsd', v_api_revenue_30d,
      'totalMonthlyRunRateUsd', v_total_monthly_usd,
      'subscriptionsBreakdown', v_sub_breakdown
    ),
    'renderTiers', jsonb_build_array(
      jsonb_build_object(
        'id', 'free',
        'name', 'Render Free',
        'monthlyCostUsd', 0,
        'specs', '0.1 vCPU · 512 MB RAM · Cold starts (15 min)',
        'funded', true,
        'coveragePct', 100
      ),
      jsonb_build_object(
        'id', 'starter',
        'name', 'Render Starter',
        'monthlyCostUsd', 7,
        'specs', '0.5 vCPU · 512 MB RAM · Always-on (sin cold starts)',
        'funded', (v_total_monthly_usd >= 7),
        'coveragePct', round(least(999, (v_total_monthly_usd / 7.0) * 100.0), 0)
      ),
      jsonb_build_object(
        'id', 'standard',
        'name', 'Render Standard',
        'monthlyCostUsd', 25,
        'specs', '1 vCPU · 2 GB RAM · Always-on · 5 motores SEM sin OOM',
        'funded', (v_total_monthly_usd >= 25),
        'coveragePct', round(least(999, (v_total_monthly_usd / 25.0) * 100.0), 0)
      )
    ),
    'operations', jsonb_build_object(
      'analysesCount', v_analyses_count,
      'analyses7d', v_analyses_7d,
      'activeActors', v_active_actors,
      'avgComputeMs', v_avg_compute_ms,
      'p95ComputeMs', v_p95_compute_ms,
      'jobsTotal', v_jobs_total,
      'jobs7d', v_jobs_7d,
      'jobsFailed', v_jobs_failed,
      'jobsOomOrRestart', v_jobs_oom_or_restart,
      'jobsOrphanedRunning', v_jobs_orphaned_running,
      'liveApiKeysActive', v_live_keys,
      'testApiKeysActive', v_test_keys,
      'keysUsed7d', v_keys_used_7d,
      'creditsConsumed', v_credits_consumed,
      'activeQuotaAccounts', v_active_quota_accounts,
      'requestCount', v_req_count,
      'http5xxCount', v_http_5xx,
      'http429Count', v_http_429,
      'http402Count', v_http_402,
      'http413Count', v_http_413,
      'p95WallMs', v_p95_wall_ms,
      'analysisP95WallMs', v_analysis_p95_wall_ms,
      'maxRssMb', v_max_rss_mb,
      'avgRssMb', v_avg_rss_mb,
      'freeRamLimitMb', 512,
      'ramUtilizationPct', round(least(150, (v_max_rss_mb / 512.0) * 100.0), 1)
    ),
    'capacitySignals', jsonb_build_object(
      'openCount', v_signals_open,
      'highOpenCount', v_signals_high_open,
      'oomOrComputeSignalsInWindow', v_signals_oom_window,
      'explicitRequestsInWindow', v_signals_explicit_window,
      'recent', v_recent_signals
    ),
    'recommendation', jsonb_build_object(
      'action', v_recommended_action,
      'recommendedTier', v_recommended_tier,
      'tone', v_status_tone,
      'ramPressureHigh', v_ram_pressure,
      'starterFunded', (v_total_monthly_usd >= 7),
      'standardFunded', (v_total_monthly_usd >= 25)
    )
  );
end;
$function$;

create or replace function public.get_staff_finance_render_overview(range_days integer default 30)
returns jsonb
language sql
stable
set search_path to 'public', 'private', 'pg_temp'
as $function$
  select private.get_staff_finance_render_overview(range_days);
$function$;

revoke all on function private.get_staff_finance_render_overview(integer) from public, anon;
grant execute on function private.get_staff_finance_render_overview(integer) to authenticated;

revoke all on function public.get_staff_finance_render_overview(integer) from public, anon;
grant execute on function public.get_staff_finance_render_overview(integer) to authenticated;
