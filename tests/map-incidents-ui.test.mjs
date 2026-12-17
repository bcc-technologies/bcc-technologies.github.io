import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const read = file => fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
const uiSources = ["ui/registry.js", "ui/foundation.js", "ui/content.js", "ui/states.js", "ui/interactions.js", "ui.js"]
  .map(file => [file, read(`js/workspace/${file}`)]);
const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, character => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
})[character]);

const hostileRow = {
  id: "11111111-1111-4111-8111-111111111111",
  source: "client",
  product_key: "map-nano",
  message: "<img src=x onerror=alert(1)> crashed",
  stack: "TypeError: <script>steal()</script>\n    at Panel (chunk.js:1:2)",
  component_stack: "\n    at <Panel>",
  location: "https://map.example/workspace",
  user_agent: "Mozilla/5.0",
  app_version: "1.4.0",
  trace_id: "trace-1",
  local_incident_id: "local-1",
  reporter_email: "cliente@example.com",
  status: "open",
  occurrence_count: 3,
  first_seen_at: "2026-12-17T10:00:00Z",
  last_seen_at: "2026-12-17T11:00:00Z"
};

function createRoot() {
  const listeners = {};
  const messageTarget = { hidden: true, attributes: {}, setAttribute(name, value) { this.attributes[name] = value; } };
  return {
    messageTarget,
    innerHTML: "",
    dataset: {},
    attributes: {},
    setAttribute(name, value) { this.attributes[name] = value; },
    querySelector: selector => (selector === "[data-incident-message]" ? messageTarget : null),
    querySelectorAll: () => [],
    addEventListener(name, callback) { listeners[name] = callback; },
    removeEventListener(name) { delete listeners[name]; },
    contains: () => true,
    click(target) { listeners.click?.({ target }); }
  };
}

function load({ rows = [hostileRow], rpcError = null } = {}) {
  const calls = [];
  const messages = [];
  const window = {
    BCCWorkspaceUtils: { escapeHtml, setMessage(target, text, tone) { messages.push({ text, tone }); }, refreshIcons() {} },
    BCCAuth: {
      async loadSupabaseClient() {
        return {
          async rpc(name, args) {
            calls.push({ name, args });
            if (rpcError) return { data: null, error: rpcError };
            if (name === "list_map_support_incidents") return { data: rows, error: null };
            return { data: { id: args.p_incident_id, status: args.p_status }, error: null };
          }
        };
      }
    }
  };
  const context = vm.createContext({ window, document: { querySelector: () => null }, Number, String, Map, Set, Object, Array, Date, Math, TypeError, Error });
  uiSources.forEach(([file, source]) => vm.runInContext(source, context, { filename: file }));
  vm.runInContext(read("js/workspace/map-incidents.js"), context, { filename: "map-incidents.js" });
  return { module: window.BCCWorkspaceMapIncidents, calls, messages };
}

test("incident list escapes everything that came from a crash report", async () => {
  const { module, calls } = load();
  const root = createRoot();
  await module.init({ permissions: ["map.dev.access"] }, { root });

  assert.equal(JSON.stringify(calls[0]), JSON.stringify({ name: "list_map_support_incidents", args: { p_status: null, p_limit: 200 } }));
  assert.doesNotMatch(root.innerHTML, /<img src=x/);
  assert.doesNotMatch(root.innerHTML, /<script>steal/);
  assert.match(root.innerHTML, /&lt;img src=x onerror=alert\(1\)&gt; crashed/);
  assert.match(root.innerHTML, /&lt;script&gt;steal\(\)&lt;\/script&gt;/);
  assert.match(root.innerHTML, /3 veces/);
  assert.match(root.innerHTML, /cliente@example\.com/);
  assert.match(root.innerHTML, /1 pendiente\s*<\/span>/);
  assert.match(root.innerHTML, /data-incident-action="resolved"/);
  module.destroy();
});

test("triage actions call the status RPC and resolved incidents move to their filter", async () => {
  const { module, calls } = load();
  const root = createRoot();
  await module.init({}, { root });

  root.click({ closest: () => ({ dataset: { incidentAction: "resolved", incidentId: hostileRow.id } }) });
  await new Promise(resolve => setTimeout(resolve, 0));
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.ok(calls.some(call => call.name === "set_map_support_incident_status"
    && call.args.p_incident_id === hostileRow.id && call.args.p_status === "resolved"));

  root.click({ closest: () => ({ dataset: { incidentFilter: "resolved" } }) });
  assert.match(root.innerHTML, /No hay incidencias resueltas/, "the stubbed list still reports it open");
  module.destroy();
});

test("a user without developer access sees an explanation instead of a crash", async () => {
  const { module, messages } = load({ rpcError: { message: "permission denied: MAP developer access is required" } });
  const root = createRoot();
  await module.init({}, { root });
  assert.deepEqual(messages.at(-1), { text: "Necesitas acceso de desarrollo MAP para ver las incidencias.", tone: "error" });
  assert.equal(root.messageTarget.hidden, false);
  module.destroy();
});

test("the staff dashboard wires the incidents view only for MAP developers", () => {
  const registry = read("js/workspace/feature-registry.js");
  const navigation = read("js/workspace/navigation.js");
  const html = read("staff-dashboard.html");
  assert.match(registry, /id: "map-incidents",\s+views: \["incidencias-map"\],[\s\S]+?permission: "map\.dev\.access"/);
  assert.match(registry, /features\/map-incidents\.css/);
  assert.match(navigation, /href: "#incidencias-map"[^}]+permission: "map\.dev\.access"/);
  assert.match(html, /id="incidencias-map" data-permission-required="map\.dev\.access" data-workspace-view/);
  assert.match(html, /data-map-incidents-workspace/);
  const migration = read("supabase/migrations/20261217120000_map_support_incidents.sql");
  assert.match(migration, /'\/staff-dashboard\.html#incidencias-map'/, "notifications must open this view");
});
