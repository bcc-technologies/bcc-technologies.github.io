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

const sampleOverview = {
  generatedAt: "2026-12-27T02:55:00Z",
  rangeDays: 30,
  revenue: {
    activePayingMrrUsd: 120,
    trialingMrrUsd: 0,
    activePayingSubscriptions: 1,
    trialingSubscriptions: 0,
    apiBillingEvents30d: 2,
    apiCreditsGranted30d: 1000,
    apiRevenue30dUsd: 49,
    totalMonthlyRunRateUsd: 169,
    subscriptionsBreakdown: [
      { productKey: "map.nano", planName: "MAP-Nano <script>alert(1)</script>", status: "active", interval: "month", count: 1, monthlyUsd: 120 }
    ]
  },
  renderTiers: [
    { id: "free", name: "Render Free", monthlyCostUsd: 0, specs: "0.1 vCPU · 512 MB RAM", funded: true, coveragePct: 100 },
    { id: "starter", name: "Render Starter", monthlyCostUsd: 7, specs: "0.5 vCPU · 512 MB RAM", funded: true, coveragePct: 999 },
    { id: "standard", name: "Render Standard", monthlyCostUsd: 25, specs: "1 vCPU · 2 GB RAM", funded: true, coveragePct: 676 }
  ],
  operations: {
    analysesCount: 18,
    analyses7d: 9,
    activeActors: 3,
    avgComputeMs: 2800,
    p95ComputeMs: 4400,
    jobsTotal: 20,
    jobs7d: 10,
    jobsFailed: 1,
    jobsOomOrRestart: 1,
    jobsOrphanedRunning: 1,
    liveApiKeysActive: 2,
    testApiKeysActive: 1,
    keysUsed7d: 2,
    creditsConsumed: 32.5,
    activeQuotaAccounts: 3,
    requestCount: 320,
    http5xxCount: 1,
    http429Count: 4,
    http402Count: 1,
    http413Count: 0,
    p95WallMs: 1250,
    analysisP95WallMs: 17515,
    maxRssMb: 448.2,
    avgRssMb: 210.4,
    freeRamLimitMb: 512,
    ramUtilizationPct: 87.5
  },
  capacitySignals: {
    openCount: 2,
    highOpenCount: 1,
    oomOrComputeSignalsInWindow: 1,
    explicitRequestsInWindow: 1,
    recent: [
      {
        signalId: "csig_1",
        source: "auto",
        signalType: "server_restart_or_oom",
        severity: "critical",
        summary: "OOM <img src=x onerror=alert(1)> detected",
        status: "open",
        occurrences: 2,
        estimatedMonthlyImages: 1500,
        typicalResolutionMp: 4.2,
        updatedAt: "2026-12-27T02:50:00Z"
      }
    ]
  },
  recommendation: {
    action: "upgrade_standard_funded",
    recommendedTier: "standard",
    tone: "danger",
    ramPressureHigh: true,
    starterFunded: true,
    standardFunded: true
  }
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
    querySelector: selector => (selector === "[data-finops-message]" ? messageTarget : null),
    querySelectorAll: () => [],
    addEventListener(name, callback) { listeners[name] = callback; },
    removeEventListener(name) { delete listeners[name]; },
    contains: () => true,
    click(target) { listeners.click?.({ target }); }
  };
}

function load({ overview = sampleOverview, rpcError = null, lang = "es" } = {}) {
  const calls = [];
  const messages = [];
  const window = {
    BCCWorkspaceUtils: { escapeHtml, setMessage(target, text, tone) { messages.push({ text, tone }); }, refreshIcons() {} },
    BCCWorkspaceI18n: { isEnglish: () => lang === "en" },
    BCCAuth: {
      async loadSupabaseClient() {
        return {
          async rpc(name, args) {
            calls.push({ name, args });
            if (rpcError) return { data: null, error: rpcError };
            return { data: overview, error: null };
          }
        };
      }
    }
  };
  const context = vm.createContext({
    window,
    document: { documentElement: { lang }, querySelector: () => null },
    Intl, Number, String, Map, Set, Object, Array, Date, Math, TypeError, Error
  });
  uiSources.forEach(([file, source]) => vm.runInContext(source, context, { filename: file }));
  vm.runInContext(read("js/workspace/financial-intelligence.js"), context, { filename: "financial-intelligence.js" });
  return { module: window.BCCWorkspaceFinancialIntelligence, calls, messages };
}

test("financial intelligence renders funded Render scaling verdict and escapes untrusted fields", async () => {
  const { module, calls } = load();
  const root = createRoot();
  await module.init({}, { root });

  assert.equal(JSON.stringify(calls[0]), JSON.stringify({ name: "get_staff_finance_render_overview", args: { range_days: 30 } }));
  assert.doesNotMatch(root.innerHTML, /<script>alert\(1\)<\/script>/);
  assert.doesNotMatch(root.innerHTML, /<img src=x/);
  assert.match(root.innerHTML, /MAP-Nano &lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(root.innerHTML, /OOM &lt;img src=x onerror=alert\(1\)&gt; detected/);
  assert.match(root.innerHTML, /Render Standard/);
  assert.match(root.innerHTML, /676%/);
  assert.match(root.innerHTML, /448\.2 MB|448,2 MB/);
  assert.match(root.innerHTML, /href="#incidencias-map"/);
  module.destroy();
});

test("range buttons trigger fresh RPC calls for 7d and 90d windows", async () => {
  const { module, calls } = load();
  const root = createRoot();
  await module.init({}, { root });

  root.click({ closest: () => ({ dataset: { finopsRange: "7" } }) });
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(JSON.stringify(calls.at(-1)), JSON.stringify({ name: "get_staff_finance_render_overview", args: { range_days: 7 } }));
  module.destroy();
});

test("unauthorized users see a clear explanation without crashing", async () => {
  const { module, messages } = load({ rpcError: { message: "ERROR: 42501: Permiso insuficiente." } });
  const root = createRoot();
  await module.init({}, { root });

  assert.equal(messages.at(-1)?.tone, "error");
  assert.match(messages.at(-1)?.text || "", /permisos/i);
  assert.equal(root.messageTarget.hidden, false);
  module.destroy();
});

test("staff dashboard, feature registry, and migration wire financial-intelligence consistently", () => {
  const registry = read("js/workspace/feature-registry.js");
  const html = read("staff-dashboard.html");
  const migration = read("supabase/migrations/20261226225500_staff_finance_render_overview.sql");

  assert.match(registry, /id: "financial-intelligence",\s+views: \["financial-intelligence"\],[\s\S]+?permission: "department:manage"/);
  assert.match(registry, /features\/financial-intelligence\.css/);
  assert.match(html, /id="financial-intelligence" data-permission-required="department:manage"/);
  assert.match(html, /data-financial-intelligence-workspace/);
  assert.match(migration, /create or replace function public\.get_staff_finance_render_overview/);
  assert.match(migration, /private\.can_manage_signals\(\)/);
});
