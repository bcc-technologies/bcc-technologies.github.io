(() => {
  /**
   * Commercial catalog for MAP-Nano.
   *
   * This file is intentionally independent from license authorization. The
   * platform license service remains the authority for issued licenses and
   * effective technical capabilities; this catalog only describes what BCC
   * offers commercially and feeds public and customer-facing UI.
   *
   * @typedef {"year" | "project" | "custom"} MAPNanoBillingPeriod
   * @typedef {"request_access" | "request_quote" | "contact_sales"} MAPNanoCtaAction
   * @typedef {"basic_analysis" | "advanced_analysis" | "batch_processing" | "reusable_pipelines" | "shared_pipelines" | "sample_comparison" | "automatic_reports" | "audit_logs" | "institutional_reports" | "api_access" | "priority_support"} MAPNanoEntitlement
   * @typedef {{ namedUsers?: number, concurrentUsers?: number, installations?: number }} MAPNanoLimits
   * @typedef {{ label: string, action: MAPNanoCtaAction }} MAPNanoCta
   * @typedef {{ id: string, name: string, description: string, monthlyPrice?: number, annualPrice: number | null, startingPrice?: number, currency: "USD", billingPeriod: MAPNanoBillingPeriod, highlighted?: boolean, badge?: string, targetCustomer: readonly string[], features: readonly string[], exclusions?: readonly string[], entitlements: readonly MAPNanoEntitlement[], limits: MAPNanoLimits, cta: MAPNanoCta }} MAPNanoPlan
   */

  const USD_FORMATTER = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    currencyDisplay: "narrowSymbol",
    maximumFractionDigits: 0
  });

  const ENTITLEMENTS = Object.freeze({
    basic_analysis: "Análisis cuantitativo esencial",
    advanced_analysis: "Módulos profesionales de análisis",
    batch_processing: "Procesamiento por lotes",
    reusable_pipelines: "Pipelines reutilizables",
    shared_pipelines: "Biblioteca compartida de pipelines",
    sample_comparison: "Comparación entre muestras",
    automatic_reports: "Informes automáticos",
    audit_logs: "Registros de auditoría",
    institutional_reports: "Plantillas institucionales de reportes",
    api_access: "Acceso a API e integraciones",
    priority_support: "Soporte prioritario"
  });

  const COMPARISON_FEATURES = Object.freeze([
    Object.freeze({ id: "basic_analysis", label: "Análisis cuantitativo esencial", description: "Tamaño, distribución, porosidad, forma, geometría y calibración de escala." }),
    Object.freeze({ id: "advanced_analysis", label: "Módulos profesionales", description: "Módulos profesionales disponibles de MAP-Nano." }),
    Object.freeze({ id: "batch_processing", label: "Procesamiento por lotes", description: "Ejecuta análisis sobre conjuntos de imágenes con una configuración definida." }),
    Object.freeze({ id: "reusable_pipelines", label: "Pipelines reutilizables", description: "Guarda configuraciones para repetir procedimientos." }),
    Object.freeze({ id: "shared_pipelines", label: "Biblioteca compartida", description: "Comparte pipelines entre operadores autorizados." }),
    Object.freeze({ id: "sample_comparison", label: "Comparación entre muestras", description: "Revisa resultados entre muestras desde un flujo común." }),
    Object.freeze({ id: "automatic_reports", label: "Informes automáticos", description: "Genera informes y exportaciones profesionales." }),
    Object.freeze({ id: "audit_logs", label: "Trazabilidad y auditoría", description: "Conserva historial de análisis y registros de auditoría." }),
    Object.freeze({ id: "institutional_reports", label: "Reportes institucionales", description: "Aplica plantillas institucionales de reporte." }),
    Object.freeze({ id: "api_access", label: "API e integraciones", description: "Disponible según alcance institucional contratado." }),
    Object.freeze({ id: "priority_support", label: "Soporte prioritario", description: "Atención prioritaria para equipos que la requieren." })
  ]);

  /** @type {readonly MAPNanoPlan[]} */
  const PLANS_ES = Object.freeze([
    Object.freeze({
      id: "essential",
      name: "MAP-Nano Essential",
      description: "Para investigación individual y laboratorios pequeños con uso moderado.",
      monthlyPrice: 120,
      annualPrice: 1200,
      currency: "USD",
      billingPeriod: "year",
      targetCustomer: Object.freeze(["Investigadores individuales", "Laboratorios pequeños", "Equipos con uso moderado"]),
      features: Object.freeze([
        "Una licencia individual",
        "Análisis cuantitativo esencial",
        "Tamaño y distribución de partículas",
        "Porosidad, forma y medidas geométricas",
        "Calibración de escala y exportación de resultados",
        "Actualizaciones ordinarias y soporte básico"
      ]),
      exclusions: Object.freeze(["Procesamiento por lotes avanzado", "Pipelines compartidos", "Funciones institucionales", "Soporte prioritario e integraciones personalizadas"]),
      entitlements: Object.freeze(["basic_analysis"]),
      limits: Object.freeze({ namedUsers: 1 }),
      cta: Object.freeze({ label: "Solicitar licencia", action: "request_access" })
    }),
    Object.freeze({
      id: "professional",
      name: "MAP-Nano Professional",
      description: "Para laboratorios activos que procesan imágenes de forma regular.",
      monthlyPrice: 300,
      annualPrice: 3000,
      currency: "USD",
      billingPeriod: "year",
      highlighted: true,
      badge: "Recomendado",
      targetCustomer: Object.freeze(["Laboratorios activos", "Equipos de investigación", "Flujos regulares de imágenes"]),
      features: Object.freeze([
        "Todo lo incluido en Essential",
        "Módulos profesionales disponibles de MAP-Nano",
        "Procesamiento por lotes",
        "Pipelines y configuraciones reutilizables",
        "Comparación entre muestras e informes automáticos",
        "Historial de análisis, exportaciones profesionales y sesión inicial",
        "Soporte técnico estándar y hasta dos instalaciones asociadas"
      ]),
      entitlements: Object.freeze(["basic_analysis", "advanced_analysis", "batch_processing", "reusable_pipelines", "sample_comparison", "automatic_reports"]),
      limits: Object.freeze({ namedUsers: 1, installations: 2 }),
      cta: Object.freeze({ label: "Solicitar Professional", action: "request_access" })
    }),
    Object.freeze({
      id: "facility",
      name: "MAP-Nano Facility",
      description: "Para core facilities, laboratorios comerciales y equipos con varios operadores.",
      annualPrice: 6000,
      currency: "USD",
      billingPeriod: "year",
      targetCustomer: Object.freeze(["Core facilities", "Laboratorios comerciales", "Empresas", "Equipos con varios operadores"]),
      features: Object.freeze([
        "Todo lo incluido en Professional",
        "Hasta cinco usuarios nominativos o tres usuarios concurrentes",
        "Biblioteca compartida de pipelines y perfiles con permisos",
        "Estandarización de procedimientos y registros de auditoría",
        "Procesamiento por lotes a mayor escala",
        "Plantillas institucionales, capacitación inicial y soporte prioritario",
        "Migración de configuraciones y revisión periódica de uso"
      ]),
      entitlements: Object.freeze(["basic_analysis", "advanced_analysis", "batch_processing", "reusable_pipelines", "shared_pipelines", "sample_comparison", "automatic_reports", "audit_logs", "institutional_reports", "priority_support"]),
      limits: Object.freeze({ namedUsers: 5, concurrentUsers: 3 }),
      cta: Object.freeze({ label: "Solicitar Facility", action: "request_quote" })
    }),
    Object.freeze({
      id: "institutional",
      name: "MAP-Nano Institutional",
      description: "Para universidades, redes de laboratorios e implementaciones multisede.",
      annualPrice: null,
      startingPrice: 10000,
      currency: "USD",
      billingPeriod: "custom",
      targetCustomer: Object.freeze(["Universidades", "Redes de laboratorios", "Instituciones públicas", "Grandes empresas", "Implementaciones multisede"]),
      features: Object.freeze([
        "Licencias flotantes y varios departamentos o sedes",
        "Despliegue local y autenticación institucional, según alcance",
        "API e integración con LIMS, según alcance",
        "SLA, capacitación recurrente y soporte especializado",
        "Módulos personalizados y desarrollo prioritario, según contrato"
      ]),
      entitlements: Object.freeze(["basic_analysis", "advanced_analysis", "batch_processing", "reusable_pipelines", "shared_pipelines", "sample_comparison", "automatic_reports", "audit_logs", "institutional_reports", "api_access", "priority_support"]),
      limits: Object.freeze({}),
      cta: Object.freeze({ label: "Contactar ventas", action: "contact_sales" })
    })
  ]);

  const PROJECT_ACCESS_ES = Object.freeze({
    id: "project",
    name: "MAP-Nano Project",
    description: "¿Solo necesitas MAP-Nano para un proyecto específico? Solicita acceso temporal o análisis asistido.",
    startingPrice: 300,
    priceRange: Object.freeze({ min: 300, max: 500 }),
    currency: "USD",
    billingPeriod: "project",
    cta: Object.freeze({ label: "Consultar acceso por proyecto", action: "request_quote" })
  });

  const API_MCP_PORTAL_URL = "https://map-nano.onrender.com/api-access";

  const API_MCP_CREDIT_RATES_ES = Object.freeze([
    Object.freeze({ id: "detect_scale", label: "Auto-escala y recorte", credits: "0.2 créditos" }),
    Object.freeze({ id: "fast", label: "Partículas (fast) o Contornos (BCC/LAC)", credits: "1 crédito" }),
    Object.freeze({ id: "quality", label: "Partículas (quality · topología)", credits: "2 créditos" }),
    Object.freeze({ id: "metrics", label: "Cada métrica material (porosidad, rugosidad, forma, defectos)", credits: "0.5 créditos" })
  ]);

  const API_MCP_PLANS_ES = Object.freeze([
    Object.freeze({
      id: "api_sandbox",
      name: "API & MCP Sandbox",
      priceLabel: "US$0/mes",
      subLabel: "25 créditos/mes · 20 RPM",
      description: "Prueba el servidor MCP con Claude, Cursor o Antigravity y el SDK Python sin licencia de escritorio.",
      features: Object.freeze([
        "25 Créditos Nano incluidos cada mes",
        "API REST /v1/nano + MCP Streamable HTTP",
        "SDK Python ligero (map-nano-client)",
        "Sin tarjeta ni compromiso comercial"
      ]),
      ctaLabel: "Abrir portal API & MCP",
      ctaHref: API_MCP_PORTAL_URL,
      external: true
    }),
    Object.freeze({
      id: "api_starter",
      name: "API & MCP Starter",
      badge: "Popular",
      highlighted: true,
      priceLabel: "US$29/mes",
      subLabel: "500 créditos/mes · 60 RPM",
      description: "Para investigadores, notebooks Jupyter y automatización regular asistida por agentes IA.",
      features: Object.freeze([
        "500 Créditos Nano mensuales (~US$0.058/crédito)",
        "Webhooks firmados y jobs asíncronos",
        "Exportación CSV, JSON y overlays bajo demanda",
        "Compatible con packs prepago (1k / 5k créditos)"
      ]),
      ctaLabel: "Solicitar Starter",
      ctaPlanId: "api_starter"
    }),
    Object.freeze({
      id: "api_growth",
      name: "API & MCP Growth",
      priceLabel: "US$149/mes",
      subLabel: "3,500 créditos/mes · 180 RPM",
      description: "Para laboratorios activos, control de calidad automatizado y lotes frecuentes en la nube.",
      features: Object.freeze([
        "3,500 Créditos Nano mensuales (~US$0.042/crédito)",
        "Mayor concurrencia (180 RPM) y webhooks con reintentos",
        "Estimador de costos previo (/v1/nano/estimate)",
        "Soporte técnico prioritario para integraciones"
      ]),
      ctaLabel: "Solicitar Growth",
      ctaPlanId: "api_growth"
    }),
    Object.freeze({
      id: "onprem_server",
      name: "On-Premise API & MCP Server",
      priceLabel: "Desde US$4,000/año",
      subLabel: "Licencia por workers (2 / 4 / 8 / 16)",
      description: "Despliegue Docker local con licencia Ed25519 offline para datos confidenciales e integración LIMS.",
      features: Object.freeze([
        "Cero subida de micrografías a servidores externos",
        "API REST + MCP HTTP en red interna + carpetas locales",
        "Licencia offline Ed25519 escalable por workers",
        "Ideal para industria, farma y redes universitarias"
      ]),
      ctaLabel: "Cotizar On-Premise",
      ctaPlanId: "onprem_server"
    })
  ]);

  const STATUS_ES = Object.freeze({
    active: Object.freeze({ label: "Activa", tone: "success" }),
    trial: Object.freeze({ label: "Prueba", tone: "neutral" }),
    pending: Object.freeze({ label: "Pendiente", tone: "warning" }),
    expired: Object.freeze({ label: "Vencida", tone: "danger" }),
    cancelled: Object.freeze({ label: "Cancelada", tone: "danger" }),
    none: Object.freeze({ label: "Sin licencia", tone: "neutral" }),
    unknown: Object.freeze({ label: "Estado no reconocido", tone: "neutral" })
  });

  const isEnglish = () => globalThis.document?.documentElement?.lang?.toLowerCase().startsWith("en");
  const EN_PLAN_COPY = Object.freeze({
    essential: Object.freeze({
      description: "For individual research and small laboratories with moderate use.",
      targetCustomer: Object.freeze(["Individual researchers", "Small laboratories", "Teams with moderate use"]),
      features: Object.freeze(["One named-user license", "Essential quantitative analysis", "Particle size and distribution", "Porosity, shape, and geometric measurements", "Scale calibration and results export", "Standard updates and basic support"]),
      exclusions: Object.freeze(["Advanced batch processing", "Shared pipelines", "Institutional features", "Priority support and custom integrations"]),
      cta: Object.freeze({ label: "Request license", action: "request_access" })
    }),
    professional: Object.freeze({
      description: "For active laboratories processing images on a regular basis.",
      badge: "Recommended",
      targetCustomer: Object.freeze(["Active laboratories", "Research teams", "Regular imaging workflows"]),
      features: Object.freeze(["Everything in Essential", "Available MAP-Nano professional modules", "Batch processing", "Reusable pipelines and configurations", "Sample comparison and automatic reports", "Analysis history, professional exports, and an onboarding session", "Standard technical support and up to two associated installations"]),
      cta: Object.freeze({ label: "Request Professional", action: "request_access" })
    }),
    facility: Object.freeze({
      description: "For core facilities, commercial laboratories, and teams with multiple operators.",
      targetCustomer: Object.freeze(["Core facilities", "Commercial laboratories", "Companies", "Teams with multiple operators"]),
      features: Object.freeze(["Everything in Professional", "Up to five named users or three concurrent users", "Shared pipeline library and permission profiles", "Procedure standardization and audit logs", "Larger-scale batch processing", "Institutional templates, onboarding, and priority support", "Configuration migration and periodic usage review"]),
      cta: Object.freeze({ label: "Request Facility", action: "request_quote" })
    }),
    institutional: Object.freeze({
      description: "For universities, laboratory networks, and multi-site deployments.",
      targetCustomer: Object.freeze(["Universities", "Laboratory networks", "Public institutions", "Large companies", "Multi-site deployments"]),
      features: Object.freeze(["Floating licenses across departments or sites", "Local deployment and institutional authentication, as scoped", "API and LIMS integration, as scoped", "SLA, recurring training, and specialized support", "Custom modules and priority development, as contracted"]),
      cta: Object.freeze({ label: "Contact sales", action: "contact_sales" })
    })
  });
  const EN_PROJECT_ACCESS = Object.freeze({
    description: "Need MAP-Nano only for a specific project? Request temporary access or assisted analysis.",
    cta: Object.freeze({ label: "Discuss project access", action: "request_quote" })
  });
  const EN_STATUS = Object.freeze({
    active: Object.freeze({ label: "Active", tone: "success" }),
    trial: Object.freeze({ label: "Evaluation", tone: "neutral" }),
    pending: Object.freeze({ label: "Pending", tone: "warning" }),
    expired: Object.freeze({ label: "Expired", tone: "danger" }),
    cancelled: Object.freeze({ label: "Cancelled", tone: "danger" }),
    none: Object.freeze({ label: "No license", tone: "neutral" }),
    unknown: Object.freeze({ label: "Unrecognized status", tone: "neutral" })
  });

  const PLANS = Object.freeze(PLANS_ES.map(plan => Object.freeze({ ...plan, ...(isEnglish() ? EN_PLAN_COPY[plan.id] : {}) })));
  const PROJECT_ACCESS = Object.freeze({ ...PROJECT_ACCESS_ES, ...(isEnglish() ? EN_PROJECT_ACCESS : {}) });
  const API_MCP_CREDIT_RATES = API_MCP_CREDIT_RATES_ES;
  const API_MCP_PLANS = API_MCP_PLANS_ES;
  const STATUS = isEnglish() ? EN_STATUS : STATUS_ES;

  function formatUsd(value) {
    const amount = Number(value);
    return Number.isFinite(amount) ? `US${USD_FORMATTER.format(amount)}` : isEnglish() ? "Custom pricing" : "Precio personalizado";
  }

  function monthlyEquivalent(plan) {
    return Number.isFinite(plan?.annualPrice) ? plan.annualPrice / 12 : null;
  }

  function priceForInterval(plan, interval) {
    if (interval === "month" && Number.isFinite(plan?.monthlyPrice)) return plan.monthlyPrice;
    if (interval === "year" && Number.isFinite(plan?.annualPrice)) return plan.annualPrice;
    return null;
  }

  function intervalPriceLabel(plan, interval) {
    const price = priceForInterval(plan, interval);
    if (price === null) return priceLabel(plan);
    const suffix = interval === "month"
      ? (isEnglish() ? "/month" : "/mes")
      : (isEnglish() ? "/year" : "/año");
    return `${formatUsd(price)}${suffix}`;
  }

  function priceLabel(plan) {
    if (Number.isFinite(plan?.annualPrice)) return isEnglish() ? `${formatUsd(plan.annualPrice)}/year` : `${formatUsd(plan.annualPrice)}/año`;
    if (Number.isFinite(plan?.startingPrice)) return isEnglish() ? `From ${formatUsd(plan.startingPrice)}/year` : `Desde ${formatUsd(plan.startingPrice)}/año`;
    return isEnglish() ? "Custom pricing" : "Precio personalizado";
  }

  function monthlyLabel(plan) {
    const monthly = monthlyEquivalent(plan);
    return monthly === null ? "" : isEnglish() ? `${formatUsd(monthly)}/month · billed annually` : `${formatUsd(monthly)}/mes · facturado anualmente`;
  }

  function projectPriceLabel(project = PROJECT_ACCESS) {
    if (Number.isFinite(project?.priceRange?.min) && Number.isFinite(project?.priceRange?.max)) {
      return isEnglish() ? `${formatUsd(project.priceRange.min)}–${formatUsd(project.priceRange.max)} per project` : `${formatUsd(project.priceRange.min)}–${formatUsd(project.priceRange.max)} por proyecto`;
    }
    return Number.isFinite(project?.startingPrice) ? (isEnglish() ? `From ${formatUsd(project.startingPrice)}` : `Desde ${formatUsd(project.startingPrice)}`) : (isEnglish() ? "Pricing based on scope" : "Precio según alcance");
  }

  function planById(id) {
    return PLANS.find(plan => plan.id === id) || null;
  }

  function apiPlanById(id) {
    return API_MCP_PLANS.find(plan => plan.id === id) || null;
  }

  function normalizePlanId(value) {
    return String(value || "").trim().toLowerCase().replace(/^map[-\s]?nano\s*/i, "").replace(/[^a-z]+/g, "");
  }

  function planIdForLicense(license) {
    const explicit = String(license?.commercial_plan_key || license?.plan_key || "").trim().toLowerCase();
    if (planById(explicit)) return explicit;
    const normalized = normalizePlanId(license?.plan_name);
    return planById(normalized) ? normalized : null;
  }

  function hasEntitlement(plan, entitlement) {
    return Boolean(plan?.entitlements?.includes(entitlement));
  }

  function requestTypeForPlan(planId, options = {}) {
    if (planId === "api_starter" || planId === "api_growth") return "api_credits";
    if (planId === "onprem_server") return "api_onprem_quote";
    if (planId === "institutional") return "institutional_quote";
    if (planId === "project") return "project_access";
    if (options.upgrade) return "upgrade";
    return "new_license";
  }

  function requestUrl(planId, options = {}) {
    const params = new URLSearchParams({
      product: "map-nano",
      intent: requestTypeForPlan(planId, options),
      plan: planId || ""
    });
    const isEnglish = globalThis.document?.documentElement?.lang?.toLowerCase().startsWith("en");
    const contactPath = isEnglish ? "/en/contactUs.html" : "/contactUs.html";
    return `${contactPath}?${params.toString()}`;
  }

  function statusForLicense(license) {
    const source = String(license?.license_status || license?.status || "").toLowerCase();
    if (license?.is_evaluation) return STATUS.trial;
    if (["active", "expiring"].includes(source)) return STATUS.active;
    if (["scheduled", "draft"].includes(source)) return STATUS.pending;
    if (source === "expired") return STATUS.expired;
    if (["revoked", "cancelled", "canceled"].includes(source)) return STATUS.cancelled;
    if (!source) return STATUS.none;
    return STATUS.unknown;
  }

  window.BCCMapNanoPlans = Object.freeze({
    ENTITLEMENTS,
    COMPARISON_FEATURES,
    PLANS,
    PROJECT_ACCESS,
    API_MCP_PORTAL_URL,
    API_MCP_CREDIT_RATES,
    API_MCP_PLANS,
    STATUS,
    formatUsd,
    monthlyEquivalent,
    priceForInterval,
    intervalPriceLabel,
    priceLabel,
    monthlyLabel,
    projectPriceLabel,
    planById,
    apiPlanById,
    planIdForLicense,
    hasEntitlement,
    requestTypeForPlan,
    requestUrl,
    statusForLicense
  });
})();
