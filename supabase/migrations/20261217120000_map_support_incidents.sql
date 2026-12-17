-- MAP support incidents: errors that MAP products (MAP-Nano first) hit in
-- production, delivered to the developers through the shared workspace
-- notification pipeline.
--
-- * MAP backends call report_map_support_incident() with the end user's own
--   Supabase access token, so every incident is tied to auth.uid() and no
--   service-role key has to live in the MAP runtime.
-- * Repeated reports of the same error collapse into one open incident
--   (occurrence_count) so a crash loop cannot flood the developers.
-- * Only users whose platform roles grant map.dev.access can read or triage
--   incidents. Nobody gets direct table access; everything goes through RPCs.

create table if not exists public.map_support_incidents (
  id uuid primary key default gen_random_uuid(),
  fingerprint text not null check (fingerprint ~ '^[0-9a-f]{32}$'),
  source text not null check (source in ('client', 'server')),
  product_key text not null default 'map-nano' check (product_key ~ '^[a-z0-9][a-z0-9-]{1,39}$'),
  message text not null check (char_length(message) between 1 and 2000),
  stack text check (stack is null or char_length(stack) <= 8000),
  component_stack text check (component_stack is null or char_length(component_stack) <= 8000),
  location text check (location is null or char_length(location) <= 500),
  user_agent text check (user_agent is null or char_length(user_agent) <= 500),
  app_version text check (app_version is null or char_length(app_version) <= 80),
  trace_id text check (trace_id is null or char_length(trace_id) <= 120),
  local_incident_id text check (local_incident_id is null or char_length(local_incident_id) <= 120),
  reporter_id uuid references auth.users(id) on delete set null,
  status text not null default 'open' check (status in ('open', 'acknowledged', 'resolved')),
  occurrence_count integer not null default 1 check (occurrence_count >= 1),
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  check (last_seen_at >= first_seen_at)
);

-- One unresolved incident per fingerprint; a resolved error that comes back
-- opens a new incident (a regression) and notifies again.
create unique index if not exists map_support_incidents_open_fingerprint_idx
  on public.map_support_incidents (fingerprint)
  where status <> 'resolved';
create index if not exists map_support_incidents_status_seen_idx
  on public.map_support_incidents (status, last_seen_at desc);
create index if not exists map_support_incidents_reporter_idx
  on public.map_support_incidents (reporter_id);
create index if not exists map_support_incidents_resolved_by_idx
  on public.map_support_incidents (resolved_by);

-- Per-reporter log used only for rate limiting.
create table if not exists public.map_support_incident_reports (
  id bigint generated always as identity primary key,
  reporter_id uuid not null references auth.users(id) on delete cascade,
  reported_at timestamptz not null default now()
);
create index if not exists map_support_incident_reports_reporter_idx
  on public.map_support_incident_reports (reporter_id, reported_at desc);

alter table public.map_support_incidents enable row level security;
alter table public.map_support_incident_reports enable row level security;
revoke all on public.map_support_incidents from public, anon, authenticated;
revoke all on public.map_support_incident_reports from public, anon, authenticated;

alter table public.workspace_notification_queue
  drop constraint if exists workspace_notification_queue_type_check;
alter table public.workspace_notification_queue
  add constraint workspace_notification_queue_type_check
  check (notification_type in (
    'task_assigned', 'task_suggested', 'task_due', 'task_overdue', 'calendar_event',
    'prospect_overdue', 'prospect_unassigned', 'prospect_stalled',
    'map_support_incident'
  ));

create or replace function private.is_map_developer(p_actor_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p_actor_id is not null and exists (
    select 1
    from public.platform_user_roles user_role
    join public.platform_role_permissions role_permission
      on role_permission.role_key = user_role.role_key
    where user_role.user_id = p_actor_id
      and user_role.revoked_at is null
      and role_permission.permission_key = 'map.dev.access'
  );
$$;

revoke all on function private.is_map_developer(uuid) from public, anon, authenticated;
grant execute on function private.is_map_developer(uuid) to service_role;

create or replace function private.clean_incident_text(p_value text, p_max integer)
returns text
language sql
immutable
set search_path = public, pg_temp
as $$
  select nullif(left(btrim(coalesce(p_value, '')), p_max), '');
$$;

revoke all on function private.clean_incident_text(text, integer) from public, anon, authenticated;

create or replace function public.report_map_support_incident(p_report jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  actor uuid := auth.uid();
  report jsonb := coalesce(p_report, '{}'::jsonb);
  v_source text := lower(coalesce(report->>'source', 'client'));
  v_product text := lower(coalesce(report->>'product_key', 'map-nano'));
  v_message text := private.clean_incident_text(report->>'message', 2000);
  v_stack text := private.clean_incident_text(report->>'stack', 8000);
  v_fingerprint text;
  v_incident_id uuid;
  v_occurrences integer;
  v_inserted boolean;
  v_developer uuid;
  v_notified integer := 0;
begin
  if actor is null then
    raise exception 'permission denied: authentication required' using errcode = '42501';
  end if;
  if jsonb_typeof(report) <> 'object' then
    raise exception 'The incident report must be a JSON object' using errcode = '22023';
  end if;
  if v_source not in ('client', 'server') then
    raise exception 'Unsupported incident source' using errcode = '22023';
  end if;
  if v_product !~ '^[a-z0-9][a-z0-9-]{1,39}$' then
    raise exception 'Unsupported product key' using errcode = '22023';
  end if;
  if v_message is null then
    raise exception 'The incident message is required' using errcode = '22023';
  end if;

  -- Rate limit: a crash loop or a hostile client cannot flood the table or
  -- the developers. Over the limit the report is dropped, not an error, so
  -- the caller's own error handling never fails because of it.
  delete from public.map_support_incident_reports
  where reporter_id = actor and reported_at < now() - interval '1 day';
  if (
    select count(*) from public.map_support_incident_reports
    where reporter_id = actor and reported_at > now() - interval '1 hour'
  ) >= 30 then
    return jsonb_build_object('accepted', false, 'reason', 'rate_limited');
  end if;
  insert into public.map_support_incident_reports (reporter_id) values (actor);

  -- Same product, source, normalized message and top stack frame = same
  -- error. Digits are masked so ids, sizes and line offsets in messages do
  -- not split one bug into many incidents.
  v_fingerprint := md5(concat_ws('|',
    v_product,
    v_source,
    regexp_replace(lower(left(v_message, 300)), '[0-9]+', '#', 'g'),
    regexp_replace(lower(coalesce(split_part(v_stack, E'\n', 2), '')), '[0-9]+', '#', 'g')
  ));

  insert into public.map_support_incidents as incident (
    fingerprint, source, product_key, message, stack, component_stack, location,
    user_agent, app_version, trace_id, local_incident_id, reporter_id
  ) values (
    v_fingerprint,
    v_source,
    v_product,
    v_message,
    v_stack,
    private.clean_incident_text(report->>'component_stack', 8000),
    private.clean_incident_text(report->>'location', 500),
    private.clean_incident_text(report->>'user_agent', 500),
    private.clean_incident_text(report->>'app_version', 80),
    private.clean_incident_text(report->>'trace_id', 120),
    private.clean_incident_text(report->>'local_incident_id', 120),
    actor
  )
  on conflict (fingerprint) where status <> 'resolved'
  do update set
    occurrence_count = incident.occurrence_count + 1,
    last_seen_at = now()
  returning incident.id, incident.occurrence_count, (incident.xmax = 0)
  into v_incident_id, v_occurrences, v_inserted;

  -- Only a new incident notifies; repeats just bump the counter.
  if v_inserted then
    for v_developer in
      select distinct user_role.user_id
      from public.platform_user_roles user_role
      join public.platform_role_permissions role_permission
        on role_permission.role_key = user_role.role_key
      where user_role.revoked_at is null
        and role_permission.permission_key = 'map.dev.access'
    loop
      perform private.queue_workspace_notification(
        v_developer,
        'map_support_incident',
        case when v_source = 'server' then 'Error del servidor en MAP' else 'Error en MAP' end,
        v_message,
        '/staff-dashboard.html#incidencias-map',
        'map-incident-' || v_incident_id::text,
        null,
        null,
        now(),
        null
      );
      v_notified := v_notified + 1;
    end loop;
  end if;

  return jsonb_build_object(
    'accepted', true,
    'incident_id', v_incident_id,
    'is_new', v_inserted,
    'occurrence_count', v_occurrences,
    'notified', v_notified
  );
end;
$$;

revoke all on function public.report_map_support_incident(jsonb) from public, anon;
grant execute on function public.report_map_support_incident(jsonb) to authenticated, service_role;

create or replace function public.list_map_support_incidents(
  p_status text default null,
  p_limit integer default 100
)
returns table (
  id uuid,
  source text,
  product_key text,
  message text,
  stack text,
  component_stack text,
  location text,
  user_agent text,
  app_version text,
  trace_id text,
  local_incident_id text,
  reporter_email text,
  status text,
  occurrence_count integer,
  first_seen_at timestamptz,
  last_seen_at timestamptz,
  resolved_at timestamptz,
  resolved_by_email text
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not private.is_map_developer(auth.uid()) then
    raise exception 'permission denied: MAP developer access is required' using errcode = '42501';
  end if;
  if p_status is not null and p_status not in ('open', 'acknowledged', 'resolved') then
    raise exception 'Unsupported incident status' using errcode = '22023';
  end if;

  return query
  select
    incident.id,
    incident.source,
    incident.product_key,
    incident.message,
    incident.stack,
    incident.component_stack,
    incident.location,
    incident.user_agent,
    incident.app_version,
    incident.trace_id,
    incident.local_incident_id,
    reporter.email::text,
    incident.status,
    incident.occurrence_count,
    incident.first_seen_at,
    incident.last_seen_at,
    incident.resolved_at,
    resolver.email::text
  from public.map_support_incidents incident
  left join auth.users reporter on reporter.id = incident.reporter_id
  left join auth.users resolver on resolver.id = incident.resolved_by
  where p_status is null or incident.status = p_status
  order by (incident.status = 'resolved'), incident.last_seen_at desc
  limit least(greatest(coalesce(p_limit, 100), 1), 500);
end;
$$;

revoke all on function public.list_map_support_incidents(text, integer) from public, anon;
grant execute on function public.list_map_support_incidents(text, integer) to authenticated, service_role;

create or replace function public.set_map_support_incident_status(
  p_incident_id uuid,
  p_status text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  actor uuid := auth.uid();
  v_incident public.map_support_incidents;
begin
  if not private.is_map_developer(actor) then
    raise exception 'permission denied: MAP developer access is required' using errcode = '42501';
  end if;
  if p_status not in ('open', 'acknowledged', 'resolved') then
    raise exception 'Unsupported incident status' using errcode = '22023';
  end if;

  begin
    update public.map_support_incidents
    set
      status = p_status,
      resolved_at = case when p_status = 'resolved' then now() else null end,
      resolved_by = case when p_status = 'resolved' then actor else null end
    where id = p_incident_id
    returning * into v_incident;
  exception when unique_violation then
    -- Reopening an old incident while the same error already has a newer
    -- open one would duplicate it; the newer one is the one to work on.
    raise exception 'This error already has a newer open incident' using errcode = '23505';
  end;

  if v_incident.id is null then
    raise exception 'Incident not found' using errcode = 'P0002';
  end if;

  return jsonb_build_object('id', v_incident.id, 'status', v_incident.status);
end;
$$;

revoke all on function public.set_map_support_incident_status(uuid, text) from public, anon;
grant execute on function public.set_map_support_incident_status(uuid, text) to authenticated, service_role;
