(() => {
  const LICENSE_TYPES = {
    named_user: "usuario individual",
    organization: "equipo u organización",
    evaluation: "evaluación guiada"
  };

  const PRODUCTS = {
    "map.nano": "MAP Nano",
    "map-nano": "MAP Nano",
    "map.bio": "MAP Bio",
    "map-bio": "MAP Bio",
    "map.ing": "MAP-Ing",
    "map-ing": "MAP-Ing",
    "map.med": "MAP Med",
    "map-med": "MAP Med",
    "aquaspecter": "AquaSpecter",
    "aquaspecter-inline": "AquaSpecter de tubería"
  };

  // Instruments are quoted, not licensed.
  const HARDWARE = new Set(["aquaspecter", "aquaspecter-inline"]);

  const DEFAULT_CONTACT_ENDPOINT = "https://bglkyqiqzrcwegpjrucc.supabase.co/functions/v1/submit-contact-form";

  function init() {
    const form = document.querySelector('form[data-contact-endpoint], form[action*="formspree.io"]');
    if (!form) return;

    const isEnglish = window.location.pathname.startsWith("/en/");
    bindContactSubmission(form, isEnglish);

    const params = new URLSearchParams(window.location.search);
    const productKey = params.get("product") || "";
    const intent = params.get("intent") || "";
    const licenseType = params.get("license_type") || "";
    const planId = params.get("plan") || "";
    if (!productKey && !intent && !licenseType && !planId) return;
    const product = PRODUCTS[productKey] || productKey.replace(/[._-]+/g, " ").trim();
    const licenseTypeLabel = LICENSE_TYPES[licenseType] || licenseType.replace(/[_-]+/g, " ").trim();
    const mapNanoPlan = productKey === "map-nano" ? window.BCCMapNanoPlans?.planById?.(planId) : null;
    const apiMcpPlan = productKey === "map-nano" ? window.BCCMapNanoPlans?.apiPlanById?.(planId) : null;
    const subject = form.querySelector('select[name="subject"]');
    const message = form.querySelector('textarea[name="message"]');

    addHiddenField(form, "intent", intent || "contact");
    if (product) addHiddenField(form, "product", product);
    if (licenseType) addHiddenField(form, "license_type", licenseType);
    if (planId) addHiddenField(form, "commercial_plan", planId);

    if (HARDWARE.has(productKey)) {
      addHardwareRequest(form, subject, message, product, intent, isEnglish);
      return;
    }

    if (apiMcpPlan) {
      addMapNanoApiMcpFields(form, subject, message, apiMcpPlan, intent, isEnglish);
      return;
    }

    if (subject && product) {
      const option = document.createElement("option");
      option.value = `License request: ${product}${licenseTypeLabel ? ` · ${licenseTypeLabel}` : ""}`;
      option.textContent = isEnglish
        ? `License for ${product}${licenseTypeLabel ? ` · ${licenseTypeLabel}` : ""}`
        : `Licencia para ${product}${licenseTypeLabel ? ` · ${licenseTypeLabel}` : ""}`;
      option.selected = true;
      subject.append(option);
    }

    if (message && product && !message.value.trim()) {
      message.value = isEnglish
        ? `I would like information about licensing ${product}${licenseTypeLabel ? ` (${licenseTypeLabel})` : ""}.`
        : `Me gustaría recibir información sobre una licencia de ${product}${licenseTypeLabel ? ` (${licenseTypeLabel})` : ""}.`;
    }

    if (mapNanoPlan) addMapNanoCommercialFields(form, message, mapNanoPlan, intent, isEnglish);
    if (productKey === "map-nano") addMapNanoSavingsEstimateFields(form, params);
  }

  function addHardwareRequest(form, subject, message, product, intent, isEnglish) {
    const labels = isEnglish
      ? { quote: "Quote", pilot: "Pilot request", project: "Custom project" }
      : { quote: "Cotización", pilot: "Solicitud de piloto", project: "Proyecto a medida" };
    const label = labels[intent] || labels.quote;
    const name = isEnglish && product === "AquaSpecter de tubería" ? "Inline AquaSpecter" : product;
    if (subject) {
      const option = document.createElement("option");
      option.value = `${labels[intent] ? intent : "quote"}: ${name}`;
      option.textContent = `${label} · ${name}`;
      option.selected = true;
      subject.append(option);
    }
    if (message && !message.value.trim()) {
      message.value = isEnglish
        ? `I would like information about ${name}. Sample type / what we want to measure: `
        : `Me gustaría recibir información sobre ${name}. Tipo de muestra / qué queremos medir: `;
    }
  }

  function addMapNanoSavingsEstimateFields(form, params) {
    const fields = {
      savings_estimate_source: "MAP-Nano savings calculator (user-provided estimate)",
      savings_estimate_images_per_month: params.get("calc_images"),
      savings_estimate_operating_months: params.get("calc_months"),
      savings_estimate_current_minutes: params.get("calc_current_minutes"),
      savings_estimate_maps_minutes: params.get("calc_maps_minutes"),
      savings_estimate_hourly_cost_usd: params.get("calc_hourly_cost"),
      savings_estimate_gross_usd: params.get("calc_gross"),
      savings_estimate_net_usd: params.get("calc_net"),
      savings_estimate_roi_percent: params.get("calc_roi"),
      savings_estimate_payback_months: params.get("calc_payback"),
      savings_estimate_break_even_images_per_month: params.get("calc_break_even"),
      savings_estimate_advanced_assumptions: params.get("calc_advanced")
    };
    Object.entries(fields).forEach(([name, value]) => {
      if (value !== null && value !== "") addHiddenField(form, name, value);
    });
  }

  function addMapNanoApiMcpFields(form, subject, message, plan, intent, isEnglish) {
    if (form.dataset.mapNanoApiMcpFields === "true") return;
    form.dataset.mapNanoApiMcpFields = "true";
    const isOnPrem = plan.id === "onprem_server" || intent === "api_onprem_quote";
    const planLabel = plan.name || (isOnPrem ? "On-Premise API & MCP Server" : "MAP-Nano API & MCP");
    const pricePart = plan.priceLabel ? ` (${plan.priceLabel})` : "";

    addHiddenField(form, "product_line", "map_nano_api_mcp");
    addHiddenField(form, "plan_name", planLabel);
    addHiddenField(form, "billing_model", isOnPrem ? "onprem_workers" : "nano_credits_v1");

    const nameField = form.elements.namedItem("user_name");
    const emailField = form.elements.namedItem("user_email");
    if (nameField) nameField.required = true;
    if (emailField) emailField.required = true;

    if (subject) {
      const option = document.createElement("option");
      option.value = `API & MCP: ${planLabel}`;
      option.textContent = `MAP-Nano API & MCP · ${planLabel}${pricePart}`;
      option.selected = true;
      subject.append(option);
    }

    if (message && !message.value.trim()) {
      if (isOnPrem) {
        message.value = isEnglish
          ? `I would like a quote for ${planLabel} (Docker + offline Ed25519 license). Target environment / estimated concurrent workers: `
          : `Me gustaría cotizar ${planLabel} (Docker + licencia offline Ed25519). Entorno objetivo / workers concurrentes estimados: `;
      } else {
        message.value = isEnglish
          ? `I would like to activate ${planLabel}${pricePart} with Nano Credits for our MAP-Nano account. Expected monthly micrograph volume / integration (Python SDK, LIMS, or MCP): `
          : `Me gustaría activar ${planLabel}${pricePart} con Créditos Nano para nuestra cuenta MAP-Nano. Volumen mensual aproximado / integración (SDK Python, LIMS o MCP): `;
      }
    }

    const labels = isEnglish
      ? {
          organization: "Institution, laboratory, or company",
          country: "Country",
          accountEmail: "MAP-Nano / BCC account email to credit",
          workers: "Estimated Docker workers (2 / 4 / 8 / 16)",
          integration: "Primary integration",
          intMcp: "AI agents via MCP (Claude, Cursor, Antigravity)",
          intPython: "Python SDK / Jupyter notebooks",
          intLims: "REST API / LIMS pipeline",
          intBoth: "API + MCP combined"
        }
      : {
          organization: "Institución, laboratorio o empresa",
          country: "País",
          accountEmail: "Correo de la cuenta MAP-Nano / BCC a acreditar",
          workers: "Workers Docker estimados (2 / 4 / 8 / 16)",
          integration: "Integración principal",
          intMcp: "Agentes IA vía MCP (Claude, Cursor, Antigravity)",
          intPython: "SDK Python / notebooks Jupyter",
          intLims: "API REST / pipeline LIMS",
          intBoth: "API + MCP combinados"
        };

    const extraField = isOnPrem
      ? `<select class="input select" name="estimated_workers" required aria-label="${escapeHtml(labels.workers)}"><option value="2">2 workers</option><option value="4" selected>4 workers</option><option value="8">8 workers</option><option value="16">16 workers</option></select>`
      : `<input class="input" type="email" name="bcc_account_email" autocomplete="email" placeholder="${escapeHtml(labels.accountEmail)}" required>`;

    const fields = document.createElement("div");
    fields.className = "map-nano-contact-fields";
    fields.innerHTML = `
      <input class="input" type="text" name="organization" autocomplete="organization" placeholder="${escapeHtml(labels.organization)}" required>
      <input class="input" type="text" name="country" autocomplete="country-name" placeholder="${escapeHtml(labels.country)}" required>
      ${extraField}
      <select class="input select" name="integration_channel" required aria-label="${escapeHtml(labels.integration)}"><option value="both">${escapeHtml(labels.intBoth)}</option><option value="mcp">${escapeHtml(labels.intMcp)}</option><option value="python_sdk">${escapeHtml(labels.intPython)}</option><option value="rest_lims">${escapeHtml(labels.intLims)}</option></select>`;
    message?.before(fields);
    if (message) message.required = true;
  }

  function addMapNanoCommercialFields(form, message, plan, intent, isEnglish) {
    if (form.dataset.mapNanoCommercialFields === "true") return;
    form.dataset.mapNanoCommercialFields = "true";
    const labels = isEnglish
      ? { organization: "Institution or organization", country: "Country", users: "Estimated users", volume: "Approximate image or sample volume", newLicense: "New license", upgrade: "Upgrade", institutional: "Institutional quote", project: "Project access", demo: "Demonstration", select: "Select an option", under: "Under 100 images or samples", middle: "100 to 1,000 images or samples", over: "Over 1,000 images or samples", unknown: "Not defined yet" }
      : { organization: "Institución u organización", country: "País", users: "Usuarios estimados", volume: "Volumen aproximado de imágenes o muestras", newLicense: "Nueva licencia", upgrade: "Actualización", institutional: "Cotización institucional", project: "Acceso por proyecto", demo: "Demostración", select: "Selecciona una opción", under: "Menos de 100 imágenes o muestras", middle: "100 a 1,000 imágenes o muestras", over: "Más de 1,000 imágenes o muestras", unknown: "Aún no definido" };
    const requestType = intent === "institutional_quote" ? "institutional_quote" : intent === "project_access" ? "project_access" : intent === "upgrade" ? "upgrade" : "new_license";
    const nameField = form.elements.namedItem("user_name");
    const emailField = form.elements.namedItem("user_email");
    if (nameField) nameField.required = true;
    if (emailField) emailField.required = true;
    addHiddenField(form, "plan_name", plan.name);
    const fields = document.createElement("div");
    fields.className = "map-nano-contact-fields";
    fields.innerHTML = `
      <input class="input" type="text" name="organization" autocomplete="organization" placeholder="${escapeHtml(labels.organization)}" required>
      <input class="input" type="text" name="country" autocomplete="country-name" placeholder="${escapeHtml(labels.country)}" required>
      <input class="input" type="number" name="estimated_users" min="1" max="100000" value="${Number(plan.limits?.namedUsers) || 1}" required aria-label="${escapeHtml(labels.users)}">
      <select class="input select" name="request_type" required aria-label="Request type"><option value="new_license" ${requestType === "new_license" ? "selected" : ""}>${escapeHtml(labels.newLicense)}</option><option value="upgrade" ${requestType === "upgrade" ? "selected" : ""}>${escapeHtml(labels.upgrade)}</option><option value="institutional_quote" ${requestType === "institutional_quote" ? "selected" : ""}>${escapeHtml(labels.institutional)}</option><option value="project_access" ${requestType === "project_access" ? "selected" : ""}>${escapeHtml(labels.project)}</option><option value="demo">${escapeHtml(labels.demo)}</option></select>
      <select class="input select" name="analysis_volume" required aria-label="${escapeHtml(labels.volume)}"><option value="">${escapeHtml(labels.select)}</option><option value="under_100">${escapeHtml(labels.under)}</option><option value="100_to_1000">${escapeHtml(labels.middle)}</option><option value="over_1000">${escapeHtml(labels.over)}</option><option value="unknown">${escapeHtml(labels.unknown)}</option></select>`;
    message?.before(fields);
    if (message) message.required = true;
  }

  function escapeHtml(value) {
    return String(value || "").replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[character]));
  }

  function bindContactSubmission(form, isEnglish) {
    if (form.dataset.bccContactBound === "true") return;
    form.dataset.bccContactBound = "true";

    const endpoint = (form.dataset.contactEndpoint || DEFAULT_CONTACT_ENDPOINT).trim();
    const formLoadedAt = Date.now();
    const submitBtn = form.querySelector('input[type="submit"], button[type="submit"]');
    let statusEl = form.querySelector(".contact-status");
    if (!statusEl) {
      statusEl = document.createElement("div");
      statusEl.className = "contact-status";
      statusEl.setAttribute("role", "status");
      statusEl.setAttribute("aria-live", "polite");
      statusEl.hidden = true;
      submitBtn?.before(statusEl);
    }

    const defaultSubmitLabel = submitBtn
      ? (submitBtn.tagName === "INPUT" ? submitBtn.value : submitBtn.textContent)
      : (isEnglish ? "Send message" : "Enviar mensaje");

    function setSubmitBusy(busy) {
      if (!submitBtn) return;
      submitBtn.disabled = busy;
      const label = busy
        ? (isEnglish ? "Sending..." : "Enviando...")
        : defaultSubmitLabel;
      if (submitBtn.tagName === "INPUT") submitBtn.value = label;
      else submitBtn.textContent = label;
    }

    function showStatus(kind, messageHtml) {
      statusEl.hidden = false;
      statusEl.className = `contact-status is-${kind}`;
      statusEl.innerHTML = messageHtml;
    }

    form.addEventListener("submit", async event => {
      if (!endpoint || typeof window.fetch !== "function") return;
      event.preventDefault();

      if (typeof form.reportValidity === "function" && !form.reportValidity()) {
        return;
      }

      const formData = new FormData(form);
      const payload = {
        locale: isEnglish ? "en" : "es",
        form_loaded_at: formLoadedAt
      };
      formData.forEach((value, key) => {
        if (typeof value === "string") payload[key] = value.trim();
      });

      setSubmitBusy(true);
      showStatus("loading", escapeHtml(isEnglish ? "Sending your message..." : "Enviando tu mensaje..."));

      try {
        const response = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify(payload)
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok || !data.ok) {
          const errText = data.error || (
            isEnglish
              ? "We could not send your message right now. Please try again or email bcctechrd@gmail.com."
              : "No pudimos enviar tu mensaje ahora mismo. Intenta de nuevo o escríbenos a bcctechrd@gmail.com."
          );
          showStatus(
            "error",
            `${escapeHtml(errText)} <a href="mailto:bcctechrd@gmail.com">bcctechrd@gmail.com</a>`
          );
          return;
        }

        const successMsg = data.message || (
          isEnglish
            ? "Message sent. We sent a confirmation to your email and will reply shortly."
            : "Mensaje enviado. Te enviamos una confirmación a tu correo y te responderemos pronto."
        );
        showStatus("success", escapeHtml(successMsg));
        form.reset();
      } catch {
        showStatus(
          "error",
          `${escapeHtml(
            isEnglish
              ? "Connection issue while sending your message. Please try again or write directly to"
              : "Hubo un problema de conexión al enviar tu mensaje. Intenta de nuevo o escríbenos a"
          )} <a href="mailto:bcctechrd@gmail.com">bcctechrd@gmail.com</a>.`
        );
      } finally {
        setSubmitBusy(false);
      }
    });
  }

  function addHiddenField(form, name, value) {
    if (!value || form.elements.namedItem(name)) return;
    const input = document.createElement("input");
    input.type = "hidden";
    input.name = name;
    input.value = value;
    form.append(input);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }
})();
