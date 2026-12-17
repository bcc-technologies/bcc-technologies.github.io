/* MAP support incidents: errors MAP products report for the developers.
   Reads and triages through Supabase RPCs gated by map.dev.access. Every
   value shown comes from end users' crashes, so all of it is escaped. */
(() => {
  const utils = window.BCCWorkspaceUtils;
  const ui = window.BCCWorkspaceUI;
  const escapeHtml = utils.escapeHtml;

  const STATUS = Object.freeze({
    open: { label: "Abierta", status: "danger" },
    acknowledged: { label: "En revisión", status: "warning" },
    resolved: { label: "Resuelta", status: "success" }
  });
  const FILTERS = Object.freeze([
    { value: "active", label: "Pendientes" },
    { value: "resolved", label: "Resueltas" },
    { value: "all", label: "Todas" }
  ]);
  const SOURCE_LABELS = Object.freeze({ client: "Interfaz", server: "Servidor" });

  let root = null;
  let signal = null;
  let filter = "active";
  let incidents = [];
  let message = { text: "", tone: "neutral" };

  async function rpc(name, args = {}) {
    const supabase = await window.BCCAuth.loadSupabaseClient();
    const { data, error } = await supabase.rpc(name, args);
    if (error) throw error;
    return data;
  }

  function normalize(row) {
    return {
      id: String(row?.id || ""),
      source: String(row?.source || "client"),
      productKey: String(row?.product_key || "map-nano"),
      message: String(row?.message || ""),
      stack: row?.stack ? String(row.stack) : "",
      componentStack: row?.component_stack ? String(row.component_stack) : "",
      location: row?.location ? String(row.location) : "",
      userAgent: row?.user_agent ? String(row.user_agent) : "",
      appVersion: row?.app_version ? String(row.app_version) : "",
      traceId: row?.trace_id ? String(row.trace_id) : "",
      localIncidentId: row?.local_incident_id ? String(row.local_incident_id) : "",
      reporterEmail: row?.reporter_email ? String(row.reporter_email) : "",
      status: STATUS[row?.status] ? row.status : "open",
      occurrences: Math.max(1, Number(row?.occurrence_count) || 1),
      firstSeenAt: row?.first_seen_at || null,
      lastSeenAt: row?.last_seen_at || null,
      resolvedByEmail: row?.resolved_by_email ? String(row.resolved_by_email) : ""
    };
  }

  function visible() {
    if (filter === "all") return incidents;
    if (filter === "resolved") return incidents.filter(item => item.status === "resolved");
    return incidents.filter(item => item.status !== "resolved");
  }

  function formatDate(value) {
    if (!value) return "-";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "-" : date.toLocaleString();
  }

  function detailRow(label, value) {
    if (!value) return "";
    return `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`;
  }

  function codeBlock(label, value) {
    if (!value) return "";
    return `<div class="map-incident-code"><strong>${escapeHtml(label)}</strong><pre>${escapeHtml(value)}</pre></div>`;
  }

  function actionsFor(item) {
    const actions = [];
    if (item.status === "open") {
      actions.push({ label: "Marcar en revisión", icon: "clipboard-check", data: { incidentAction: "acknowledged", incidentId: item.id }, compact: true });
    }
    if (item.status !== "resolved") {
      actions.push({ label: "Resolver", icon: "check", data: { incidentAction: "resolved", incidentId: item.id }, compact: true, className: "btn btn-primary" });
    } else {
      actions.push({ label: "Reabrir", icon: "history", data: { incidentAction: "open", incidentId: item.id }, compact: true });
    }
    return actions.map(action => ui.action({ ...action, data: { ...action.data, workspaceControl: "" } })).join("");
  }

  function incidentCard(item) {
    const status = STATUS[item.status];
    const meta = [
      SOURCE_LABELS[item.source] || item.source,
      item.appVersion ? `v${item.appVersion}` : "",
      `${item.occurrences} ${item.occurrences === 1 ? "vez" : "veces"}`,
      `última: ${formatDate(item.lastSeenAt)}`
    ].filter(Boolean).join(" · ");
    return `<article class="map-incident" data-incident-id="${escapeHtml(item.id)}">
      <header class="map-incident-head">
        ${ui.statusBadge({ label: status.label, status: status.status })}
        <strong class="map-incident-message">${escapeHtml(item.message)}</strong>
      </header>
      <p class="map-incident-meta">${escapeHtml(meta)}</p>
      <details class="map-incident-details">
        <summary>Detalle técnico</summary>
        <dl>
          ${detailRow("Producto", item.productKey)}
          ${detailRow("Ubicación", item.location)}
          ${detailRow("Reportado por", item.reporterEmail)}
          ${detailRow("Primera vez", formatDate(item.firstSeenAt))}
          ${detailRow("Trace id", item.traceId)}
          ${detailRow("Incidente local", item.localIncidentId)}
          ${detailRow("Navegador", item.userAgent)}
          ${item.status === "resolved" ? detailRow("Resuelta por", item.resolvedByEmail) : ""}
        </dl>
        ${codeBlock("Stack", item.stack)}
        ${codeBlock("Componentes", item.componentStack)}
      </details>
      <div class="map-incident-actions">${actionsFor(item)}</div>
    </article>`;
  }

  function render() {
    if (!root) return;
    const list = visible();
    const pending = incidents.filter(item => item.status !== "resolved").length;
    const filterButtons = FILTERS.map(option => `<button type="button" class="${option.value === filter ? "active" : ""}" aria-pressed="${option.value === filter}" data-incident-filter="${option.value}">${escapeHtml(option.label)}</button>`).join("");
    root.innerHTML = `
      ${ui.sectionHeader({
        title: "Incidencias MAP",
        description: "Errores que los MAP reportan automáticamente. Los repetidos se agrupan en una sola incidencia.",
        className: "workspace-page-header",
        level: 1,
        collapsibleDescription: true,
        status: { label: `${pending} pendiente${pending === 1 ? "" : "s"}`, status: pending ? "warning" : "success" },
        actions: [{ label: "Actualizar", icon: "refresh-cw", data: { incidentRefresh: "", workspaceControl: "" } }]
      })}
      <div class="map-incident-filters" role="group" aria-label="Filtrar incidencias">${filterButtons}</div>
      <p class="muted-text" data-incident-message${message.text ? "" : " hidden"}></p>
      <div class="map-incident-list">
        ${list.length ? list.map(incidentCard).join("") : ui.emptyState({
          title: filter === "resolved" ? "No hay incidencias resueltas" : "No hay incidencias pendientes",
          description: "Cuando un MAP reporte un error aparecerá aquí.",
          icon: "shield-check"
        })}
      </div>`;
    if (message.text) ui.feedback(root.querySelector("[data-incident-message]"), message.text, message.tone);
    utils.refreshIcons?.(root);
  }

  function showMessage(text, tone = "neutral") {
    message = { text, tone };
    const target = root?.querySelector("[data-incident-message]");
    if (target) {
      target.hidden = !text;
      ui.feedback(target, text, tone);
    }
  }

  async function refresh() {
    const requestSignal = signal;
    if (!root) return;
    ui.setBusy(root, true);
    try {
      const rows = await rpc("list_map_support_incidents", { p_status: null, p_limit: 200 });
      if (requestSignal?.aborted || !root) return;
      incidents = Array.isArray(rows) ? rows.map(normalize) : [];
      message = { text: "", tone: "neutral" };
      render();
    } catch (error) {
      if (requestSignal?.aborted) return;
      render();
      showMessage(errorText(error), "error");
    } finally {
      if (root) ui.setBusy(root, false);
    }
  }

  function errorText(error) {
    const text = String(error?.message || error || "");
    if (/MAP developer access|permission denied/i.test(text)) return "Necesitas acceso de desarrollo MAP para ver las incidencias.";
    if (/newer open incident/i.test(text)) return "Este error ya tiene una incidencia abierta más reciente; trabaja sobre esa.";
    if (/failed to fetch|network/i.test(text)) return "No fue posible conectar con el servicio. Inténtalo de nuevo.";
    return "No fue posible cargar las incidencias.";
  }

  async function setStatus(incidentId, status) {
    ui.setBusy(root, true);
    try {
      await rpc("set_map_support_incident_status", { p_incident_id: incidentId, p_status: status });
      await refresh();
      showMessage(status === "resolved" ? "Incidencia resuelta." : "Incidencia actualizada.", "success");
    } catch (error) {
      showMessage(errorText(error), "error");
    } finally {
      if (root) ui.setBusy(root, false);
    }
  }

  function handleClick(event) {
    const target = event.target?.closest?.("[data-incident-filter], [data-incident-action], [data-incident-refresh]");
    if (!target || !root?.contains(target)) return;
    if (target.dataset.incidentFilter) {
      filter = target.dataset.incidentFilter;
      render();
      return;
    }
    if (target.dataset.incidentRefresh !== undefined) {
      void refresh();
      return;
    }
    if (target.dataset.incidentAction && target.dataset.incidentId) {
      void setStatus(target.dataset.incidentId, target.dataset.incidentAction);
    }
  }

  async function init(user, context = {}) {
    root = context.root || document.querySelector("[data-map-incidents-workspace]");
    signal = context.signal || null;
    if (!root) return;
    root.addEventListener("click", handleClick);
    root.innerHTML = ui.loadingState({ title: "Cargando incidencias…" });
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
    incidents = [];
  }

  window.BCCWorkspaceMapIncidents = Object.freeze({ init, activate, destroy, refresh, render, normalize });
})();
