/* Financial Intelligence: Live revenue vs Render compute scaling & MAP-Nano ops health.
   Reads aggregated telemetry via Supabase RPC get_staff_finance_render_overview, gated by
   department:manage / admin. Every untrusted string is escaped before rendering. */
(() => {
  const utils = window.BCCWorkspaceUtils;
  const ui = window.BCCWorkspaceUI;
  const escapeHtml = utils.escapeHtml;

  const RANGES = Object.freeze([7, 30, 90]);

  let root = null;
  let signal = null;
  let rangeDays = 30;
  let payload = null;
  let feedback = { text: "", tone: "neutral" };

  function isEnglish() {
    if (window.BCCWorkspaceI18n?.isEnglish?.()) return true;
    return String(document?.documentElement?.lang || "").toLowerCase().startsWith("en");
  }

  function t(es, en) {
    return isEnglish() ? en : es;
  }

  async function rpc(name, args = {}) {
    const supabase = await window.BCCAuth.loadSupabaseClient();
    const { data, error } = await supabase.rpc(name, args);
    if (error) throw error;
    return data;
  }

  function formatUsd(value) {
    const amount = Number(value || 0);
    return new Intl.NumberFormat(isEnglish() ? "en-US" : "es-DO", {
      style: "currency",
      currency: "USD",
      maximumFractionDigits: amount % 1 === 0 ? 0 : 2
    }).format(amount);
  }

  function formatNumber(value, decimals = 0) {
    return new Intl.NumberFormat(isEnglish() ? "en-US" : "es-DO", {
      maximumFractionDigits: decimals
    }).format(Number(value || 0));
  }

  function formatMs(value) {
    const ms = Number(value || 0);
    if (ms <= 0) return "—";
    if (ms >= 1000) return `${(ms / 1000).toFixed(1)} s`;
    return `${Math.round(ms)} ms`;
  }

  function formatDate(value) {
    if (!value) return "—";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString(isEnglish() ? "en-US" : "es-DO");
  }

  function describeRecommendation(data) {
    const rec = data?.recommendation || {};
    const rev = data?.revenue || {};
    const ops = data?.operations || {};
    const runRate = formatUsd(rev.totalMonthlyRunRateUsd);
    const maxRam = formatNumber(ops.maxRssMb, 1);
    const orphanTotal = Number(ops.jobsOrphanedRunning || 0) + Number(ops.jobsOomOrRestart || 0);

    switch (rec.action) {
      case "upgrade_standard_funded":
        return {
          badge: t("Escalar a Standard ($25/mes)", "Upgrade to Standard ($25/mo)"),
          tone: "danger",
          title: t("Presión de RAM/OOM detectada — y el salto ya está autofinanciado", "RAM/OOM pressure detected — and the upgrade is already funded"),
          summary: t(
            `Ingresos mensuales activos (${runRate}) cubren Render Standard ($25/mes) con holgura. Se observó pico de ${maxRam} MB / 512 MB${orphanTotal > 0 ? ` y ${orphanTotal} job(s) huérfano/OOM` : ""}. Subir a 2 GB RAM elimina reinicios 502 y cold starts.`,
            `Active monthly revenue (${runRate}) comfortably covers Render Standard ($25/mo). Peak RSS reached ${maxRam} MB / 512 MB${orphanTotal > 0 ? ` with ${orphanTotal} orphaned/OOM job(s)` : ""}. Upgrading to 2 GB RAM removes 502 crashes and cold starts.`
          )
        };
      case "upgrade_standard_pressure":
        return {
          badge: t("Alerta RAM / OOM", "RAM / OOM alert"),
          tone: "warning",
          title: t("Presión de memoria en Render Free (512 MB)", "Memory pressure on Render Free (512 MB)"),
          summary: t(
            `Pico de RAM ${maxRam} MB / 512 MB${orphanTotal > 0 ? ` y ${orphanTotal} job(s) interrumpido(s)` : ""}. Mientras los ingresos (${runRate}/mes) llegan a $25/mes, considera COMPUTE_ISOLATION_ENABLED=false en Render o subir a Standard si hay clientes activos.`,
            `Peak RAM hit ${maxRam} MB / 512 MB${orphanTotal > 0 ? ` with ${orphanTotal} interrupted job(s)` : ""}. While revenue (${runRate}/mo) approaches $25/mo, consider COMPUTE_ISOLATION_ENABLED=false or upgrading to Standard for active customers.`
          )
        };
      case "standard_funded_ready":
        return {
          badge: t("Standard ($25/mes) cubierto", "Standard ($25/mo) funded"),
          tone: "success",
          title: t("Render Standard (2 GB RAM) ya se paga solo con los ingresos actuales", "Render Standard (2 GB RAM) is already covered by active revenue"),
          summary: t(
            `Ingresos activos estimados: ${runRate}/mes (${Math.round((Number(rev.totalMonthlyRunRateUsd || 0) / 25) * 100)}% del plan Standard). Subir ahora evita cold starts de 60s y protege análisis SEM multi-motor.`,
            `Estimated active revenue: ${runRate}/mo (${Math.round((Number(rev.totalMonthlyRunRateUsd || 0) / 25) * 100)}% of Standard). Upgrading now removes 60s cold starts and protects multi-engine SEM analyses.`
          )
        };
      case "starter_funded_ready":
        return {
          badge: t("Starter ($7/mes) cubierto", "Starter ($7/mo) funded"),
          tone: "success",
          title: t("Render Starter ($7/mes) ya está cubierto para eliminar cold starts", "Render Starter ($7/mo) is funded to remove cold starts"),
          summary: t(
            `Ingresos activos (${runRate}/mes) cubren Starter ($7/mes). Mantiene 512 MB RAM pero deja el servicio siempre despierto para agentes MCP y clientes API.`,
            `Active revenue (${runRate}/mo) covers Starter ($7/mo). Keeps 512 MB RAM while staying always-on for MCP agents and API clients.`
          )
        };
      default:
        return {
          badge: t("Free ($0/mes) suficiente", "Free ($0/mo) sufficient"),
          tone: "neutral",
          title: t("Mantener en Render Free mientras crece la demanda", "Stay on Render Free while demand grows"),
          summary: t(
            `Sin presión crítica de RAM (${maxRam} MB / 512 MB) ni ingresos mensuales por encima de $7/mes (${runRate}). Con el primer cliente Builder ($29/mes) o Pack ($49) se autofinancia Render Standard.`,
            `No critical RAM pressure (${maxRam} MB / 512 MB) and monthly revenue (${runRate}) is below $7/mo. The first Builder subscriber ($29/mo) or 1,000-credit pack ($49) funds Render Standard.`
          )
        };
    }
  }

  function ramLevel(pct, orphanCount) {
    if (orphanCount > 0 || pct >= 80) return "danger";
    if (pct >= 60) return "warning";
    return "success";
  }

  function renderTierCard(tier, recommendedTier) {
    const isRecommended = tier.id === recommendedTier;
    const funded = Boolean(tier.funded);
    const pct = Math.max(0, Math.min(100, Number(tier.coveragePct || 0)));
    const displayPct = Number(tier.coveragePct || 0);
    const badgeStatus = tier.monthlyCostUsd === 0 ? "neutral" : (funded ? "success" : "warning");
    const badgeLabel = tier.monthlyCostUsd === 0
      ? t("Base actual", "Baseline")
      : funded
        ? t(`Cubierto (${displayPct >= 999 ? ">999" : displayPct}%)`, `Funded (${displayPct >= 999 ? ">999" : displayPct}%)`)
        : t(`${displayPct}% cubierto`, `${displayPct}% covered`);

    return `<div class="finops-tier" data-recommended="${isRecommended}">
      <div class="finops-tier-row">
        <strong>${escapeHtml(tier.name)} · ${escapeHtml(formatUsd(tier.monthlyCostUsd))}/${t("mes", "mo")}</strong>
        ${ui.statusBadge({ label: badgeLabel, status: badgeStatus })}
      </div>
      <p class="finops-tier-specs">${escapeHtml(tier.specs || "")}</p>
      <div class="finops-bar-track" aria-hidden="true">
        <div class="finops-bar-fill" data-level="${funded ? "success" : "warning"}" style="width:${pct}%"></div>
      </div>
    </div>`;
  }

  function renderSubscriptionRows(list) {
    if (!Array.isArray(list) || !list.length) {
      return `<p class="muted-text">${escapeHtml(t("Sin suscripciones activas en Stripe live todavía.", "No active live Stripe subscriptions yet."))}</p>`;
    }
    return `<dl class="finops-stat-list">${list.map(item => `
      <div class="finops-stat-row">
        <dt>${escapeHtml(item.planName)} (${escapeHtml(item.count)} · ${escapeHtml(item.status)})</dt>
        <dd>${escapeHtml(formatUsd(item.monthlyUsd))}/${t("mes", "mo")}</dd>
      </div>
    `).join("")}</dl>`;
  }

  function renderSignals(signals) {
    const items = Array.isArray(signals?.recent) ? signals.recent : [];
    if (!items.length) {
      return ui.emptyState({
        title: t("Sin señales de capacidad recientes", "No recent capacity signals"),
        description: t("Cuando clientes o agentes alcancen límites de cuota, RPM o RAM aparecerán aquí.", "When clients or AI agents hit quota, RPM, or RAM boundaries they will appear here."),
        icon: "shield-check"
      });
    }
    return `<ul class="finops-signal-list">${items.map(item => {
      const badgeStatus = item.status === "resolved"
        ? "success"
        : (item.severity === "critical" || item.severity === "high" ? "danger" : "warning");
      const meta = [
        item.source,
        item.signalType,
        `${item.occurrences || 1}x`,
        item.estimatedMonthlyImages ? `~${formatNumber(item.estimatedMonthlyImages)} imgs/${t("mes", "mo")}` : "",
        item.typicalResolutionMp ? `${formatNumber(item.typicalResolutionMp, 1)} MP` : "",
        formatDate(item.updatedAt)
      ].filter(Boolean).join(" · ");
      return `<li class="finops-signal-item">
        <div class="finops-signal-top">
          ${ui.statusBadge({ label: item.status === "resolved" ? t("Resuelta", "Resolved") : item.severity, status: badgeStatus })}
          <span class="finops-signal-meta">${escapeHtml(meta)}</span>
        </div>
        <p class="finops-signal-summary">${escapeHtml(item.summary || item.signalType)}</p>
      </li>`;
    }).join("")}</ul>`;
  }

  function render() {
    if (!root) return;
    if (!payload) {
      root.innerHTML = `
        <div class="finops-toolbar">
          <div>
            <h2>${escapeHtml(t("Ingresos vs Escalado Render", "Revenue vs Render Scaling"))}</h2>
            <p class="muted-text" data-finops-message${feedback.text ? "" : " hidden"}></p>
          </div>
          <button class="btn btn-ghost btn-compact" type="button" data-finops-refresh>${escapeHtml(t("Reintentar", "Retry"))}</button>
        </div>`;
      if (feedback.text) {
        const msgEl = root.querySelector("[data-finops-message]");
        if (msgEl) {
          msgEl.hidden = false;
          ui.feedback(msgEl, feedback.text, feedback.tone);
        }
      }
      return;
    }

    const rev = payload.revenue || {};
    const ops = payload.operations || {};
    const signals = payload.capacitySignals || {};
    const tiers = Array.isArray(payload.renderTiers) ? payload.renderTiers : [];
    const verdict = describeRecommendation(payload);
    const orphanTotal = Number(ops.jobsOrphanedRunning || 0) + Number(ops.jobsOomOrRestart || 0);
    const ramPct = Math.max(0, Math.min(100, Number(ops.ramUtilizationPct || 0)));
    const ramTone = ramLevel(Number(ops.ramUtilizationPct || 0), orphanTotal);

    const rangeButtons = RANGES.map(days => `
      <button type="button" class="${days === rangeDays ? "active" : ""}" aria-pressed="${days === rangeDays}" data-finops-range="${days}">
        ${days}${t("d", "d")}
      </button>
    `).join("");

    root.innerHTML = `
      <div class="finops-toolbar">
        <div>
          <h2>${escapeHtml(t("Ingresos vs Escalado Render (MAP-Nano)", "Revenue vs Render Scaling (MAP-Nano)"))}</h2>
          <p class="muted-text">${escapeHtml(t(
            `Lectura en vivo de Stripe + uso API/MCP (${rangeDays} días) para decidir cuándo subir de plan en Render.`,
            `Live Stripe + API/MCP telemetry (${rangeDays} days) to decide when to upgrade Render compute.`
          ))}</p>
        </div>
        <div class="finops-toolbar-controls">
          <div class="finops-range-group" role="group" aria-label="${escapeHtml(t("Ventana de tiempo", "Time window"))}">${rangeButtons}</div>
          <button class="btn btn-ghost btn-compact" type="button" data-finops-refresh>${escapeHtml(t("Actualizar", "Refresh"))}</button>
        </div>
      </div>

      <p class="muted-text" data-finops-message${feedback.text ? "" : " hidden"}></p>

      <article class="finops-verdict" data-tone="${escapeHtml(verdict.tone)}">
        <div class="finops-verdict-head">
          <h3 class="finops-verdict-title">${escapeHtml(verdict.title)}</h3>
          ${ui.statusBadge({ label: verdict.badge, status: verdict.tone })}
        </div>
        <p class="finops-verdict-summary">${escapeHtml(verdict.summary)}</p>
      </article>

      <section class="finops-kpis" aria-label="${escapeHtml(t("Indicadores clave", "Key metrics"))}">
        <div class="finops-kpi">
          <span class="finops-kpi-label">${escapeHtml(t("Run-rate mensual activo", "Active monthly run-rate"))}</span>
          <strong class="finops-kpi-value">${escapeHtml(formatUsd(rev.totalMonthlyRunRateUsd))}</strong>
          <span class="finops-kpi-sub">${escapeHtml(t(
            `MRR ${formatUsd(rev.activePayingMrrUsd)} + API 30d ${formatUsd(rev.apiRevenue30dUsd)}`,
            `MRR ${formatUsd(rev.activePayingMrrUsd)} + API 30d ${formatUsd(rev.apiRevenue30dUsd)}`
          ))}</span>
        </div>
        <div class="finops-kpi" data-alert="${ramTone === "danger"}">
          <span class="finops-kpi-label">${escapeHtml(t("Pico de RAM (límite 512 MB)", "Peak RAM (512 MB limit)"))}</span>
          <strong class="finops-kpi-value">${escapeHtml(formatNumber(ops.maxRssMb, 1))} MB</strong>
          <span class="finops-kpi-sub">${escapeHtml(t(
            `${formatNumber(ops.ramUtilizationPct, 1)}% del Free · prom ${formatNumber(ops.avgRssMb, 1)} MB`,
            `${formatNumber(ops.ramUtilizationPct, 1)}% of Free · avg ${formatNumber(ops.avgRssMb, 1)} MB`
          ))}</span>
        </div>
        <div class="finops-kpi" data-alert="${orphanTotal > 0}">
          <span class="finops-kpi-label">${escapeHtml(t("Jobs huérfanos / OOM", "Orphaned / OOM jobs"))}</span>
          <strong class="finops-kpi-value">${escapeHtml(formatNumber(orphanTotal))}</strong>
          <span class="finops-kpi-sub">${escapeHtml(t(
            `${formatNumber(ops.jobsOrphanedRunning)} en running >10m · ${formatNumber(ops.jobsOomOrRestart)} recuperados`,
            `${formatNumber(ops.jobsOrphanedRunning)} stuck >10m · ${formatNumber(ops.jobsOomOrRestart)} recovered`
          ))}</span>
        </div>
        <div class="finops-kpi">
          <span class="finops-kpi-label">${escapeHtml(t(`Análisis API/MCP (${rangeDays}d)`, `API/MCP analyses (${rangeDays}d)`))}</span>
          <strong class="finops-kpi-value">${escapeHtml(formatNumber(ops.analysesCount))}</strong>
          <span class="finops-kpi-sub">${escapeHtml(t(
            `${formatNumber(ops.analyses7d)} últimos 7d · ${formatNumber(ops.creditsConsumed, 1)} créditos`,
            `${formatNumber(ops.analyses7d)} last 7d · ${formatNumber(ops.creditsConsumed, 1)} credits`
          ))}</span>
        </div>
        <div class="finops-kpi">
          <span class="finops-kpi-label">${escapeHtml(t("Latencia p95 análisis", "Analysis p95 latency"))}</span>
          <strong class="finops-kpi-value">${escapeHtml(formatMs(ops.analysisP95WallMs || ops.p95ComputeMs))}</strong>
          <span class="finops-kpi-sub">${escapeHtml(t(
            `Global p95 ${formatMs(ops.p95WallMs)} · ${formatNumber(ops.requestCount)} reqs`,
            `Global p95 ${formatMs(ops.p95WallMs)} · ${formatNumber(ops.requestCount)} reqs`
          ))}</span>
        </div>
        <div class="finops-kpi" data-alert="${Number(signals.highOpenCount || 0) > 0}">
          <span class="finops-kpi-label">${escapeHtml(t("Señales de capacidad abiertas", "Open capacity signals"))}</span>
          <strong class="finops-kpi-value">${escapeHtml(formatNumber(signals.openCount))}</strong>
          <span class="finops-kpi-sub">${escapeHtml(t(
            `${formatNumber(signals.highOpenCount)} alta prioridad · ${formatNumber(ops.liveApiKeysActive)} keys live`,
            `${formatNumber(signals.highOpenCount)} high priority · ${formatNumber(ops.liveApiKeysActive)} live keys`
          ))}</span>
        </div>
      </section>

      <div class="finops-grid">
        <article class="finops-card">
          <div class="finops-card-head">
            <h3>${escapeHtml(t("Autofinanciación de planes Render", "Render plan self-funding"))}</h3>
            <span class="muted-text">${escapeHtml(formatUsd(rev.totalMonthlyRunRateUsd))}/${t("mes", "mo")}</span>
          </div>
          <div class="finops-tiers">
            ${tiers.map(tier => renderTierCard(tier, payload.recommendation?.recommendedTier)).join("")}
          </div>
          <div class="finops-card-head">
            <h3>${escapeHtml(t("Fuentes de ingreso activas", "Active revenue sources"))}</h3>
          </div>
          ${renderSubscriptionRows(rev.subscriptionsBreakdown)}
        </article>

        <article class="finops-card">
          <div class="finops-card-head">
            <h3>${escapeHtml(t("Salud operativa MAP-Nano", "MAP-Nano operational health"))}</h3>
            ${ui.statusBadge({ label: `${formatNumber(ops.ramUtilizationPct, 1)}% RAM`, status: ramTone })}
          </div>
          <div class="finops-bar-track" aria-label="${escapeHtml(t("Uso máximo de RAM vs 512 MB", "Peak RAM vs 512 MB"))}">
            <div class="finops-bar-fill" data-level="${ramTone}" style="width:${ramPct}%"></div>
          </div>
          <dl class="finops-stat-list">
            <div class="finops-stat-row"><dt>${escapeHtml(t("Cuentas activas / API keys live", "Active actors / live API keys"))}</dt><dd>${escapeHtml(formatNumber(ops.activeActors))} / ${escapeHtml(formatNumber(ops.liveApiKeysActive))}</dd></div>
            <div class="finops-stat-row"><dt>${escapeHtml(t("API keys usadas últimos 7d", "API keys used last 7d"))}</dt><dd>${escapeHtml(formatNumber(ops.keysUsed7d))}</dd></div>
            <div class="finops-stat-row"><dt>${escapeHtml(t("Jobs totales / fallidos", "Total jobs / failed"))}</dt><dd>${escapeHtml(formatNumber(ops.jobsTotal))} / ${escapeHtml(formatNumber(ops.jobsFailed))}</dd></div>
            <div class="finops-stat-row"><dt>${escapeHtml(t("Errores HTTP 5xx", "HTTP 5xx errors"))}</dt><dd>${escapeHtml(formatNumber(ops.http5xxCount))}</dd></div>
            <div class="finops-stat-row"><dt>${escapeHtml(t("Bloqueos 429 (RPM) / 402 (Créditos) / 413", "429 (RPM) / 402 (Credits) / 413 blocks"))}</dt><dd>${escapeHtml(formatNumber(ops.http429Count))} / ${escapeHtml(formatNumber(ops.http402Count))} / ${escapeHtml(formatNumber(ops.http413Count))}</dd></div>
            <div class="finops-stat-row"><dt>${escapeHtml(t("Eventos billing API (30d)", "API billing events (30d)"))}</dt><dd>${escapeHtml(formatNumber(rev.apiBillingEvents30d))} (${escapeHtml(formatNumber(rev.apiCreditsGranted30d, 0))} cr)</dd></div>
          </dl>
        </article>
      </div>

      <article class="finops-card">
        <div class="finops-card-head">
          <h3>${escapeHtml(t("Señales recientes de capacidad y límites", "Recent capacity & limit signals"))}</h3>
          <a class="btn btn-ghost btn-compact" href="#incidencias-map">${escapeHtml(t("Abrir incidencias MAP", "Open MAP incidents"))}</a>
        </div>
        ${renderSignals(signals)}
      </article>

      <div class="finops-footer-links">
        <span>${escapeHtml(t("Actualizado:", "Updated:"))} ${escapeHtml(formatDate(payload.generatedAt))}</span>
        <span>${escapeHtml(t(
          "Consejo: activa también las alertas nativas de email en Render (Instance Crash / OOM).",
          "Tip: also enable native email notifications in Render (Instance Crash / OOM)."
        ))}</span>
      </div>
    `;
    if (feedback.text) {
      const msgEl = root.querySelector("[data-finops-message]");
      if (msgEl) {
        msgEl.hidden = false;
        ui.feedback(msgEl, feedback.text, feedback.tone);
      }
    }
    utils.refreshIcons?.(root);
  }

  function errorText(error) {
    const text = String(error?.message || error || "");
    if (/Permiso insuficiente|permission denied|42501/i.test(text)) {
      return t("Necesitas permisos de dirección o administración para consultar Financial Intelligence.", "Management or admin permissions are required to view Financial Intelligence.");
    }
    if (/failed to fetch|network/i.test(text)) {
      return t("No fue posible conectar con Supabase. Inténtalo de nuevo.", "Could not connect to Supabase. Please try again.");
    }
    return t("No fue posible cargar las métricas financieras y operativas.", "Could not load financial and operational metrics.");
  }

  async function refresh() {
    const requestSignal = signal;
    if (!root) return;
    ui.setBusy(root, true);
    try {
      const data = await rpc("get_staff_finance_render_overview", { range_days: rangeDays });
      if (requestSignal?.aborted || !root) return;
      payload = data && typeof data === "object" ? data : null;
      feedback = { text: "", tone: "neutral" };
      render();
    } catch (error) {
      if (requestSignal?.aborted) return;
      feedback = { text: errorText(error), tone: "error" };
      render();
    } finally {
      if (root) ui.setBusy(root, false);
    }
  }

  function handleClick(event) {
    const target = event.target?.closest?.("[data-finops-range], [data-finops-refresh]");
    if (!target || !root?.contains(target)) return;
    if (target.dataset.finopsRange) {
      const next = Number(target.dataset.finopsRange);
      if (RANGES.includes(next) && next !== rangeDays) {
        rangeDays = next;
        void refresh();
      }
      return;
    }
    if (target.dataset.finopsRefresh !== undefined) {
      void refresh();
    }
  }

  async function init(_user, context = {}) {
    root = context.root || document.querySelector("[data-financial-intelligence-workspace]");
    signal = context.signal || null;
    if (!root) return;
    root.addEventListener("click", handleClick);
    root.innerHTML = ui.loadingState({ title: t("Cargando tablero financiero y salud de Render…", "Loading financial & Render health overview…") });
    await refresh();
  }

  function activate(context = {}) {
    signal = context.signal || signal;
    void refresh();
  }

  function destroy() {
    root?.removeEventListener("click", handleClick);
    root = null;
    signal = null;
    payload = null;
  }

  window.BCCWorkspaceFinancialIntelligence = Object.freeze({
    init,
    activate,
    destroy,
    refresh,
    render,
    describeRecommendation
  });
})();
