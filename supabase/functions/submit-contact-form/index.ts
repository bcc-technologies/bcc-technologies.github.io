import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

// Public website contact form handler for bcctechnologies.com.do (ES & EN).
// Deployed with verify_jwt = false because website visitors are unauthenticated.
// Protected with origin check, honeypot trap, minimum fill time, and per-IP/email
// hourly rate limiting backed by public.contact_submissions.

const ALLOWED_ORIGINS = new Set([
  "https://bcctechnologies.com.do",
  "https://www.bcctechnologies.com.do",
  "https://bcc-technologies.github.io"
]);

function corsHeadersFor(request: Request) {
  const origin = request.headers.get("Origin") || "";
  const isLocal = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin);
  const allowOrigin = ALLOWED_ORIGINS.has(origin) || isLocal
    ? origin
    : "https://bcctechnologies.com.do";
  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Headers": "content-type, apikey",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin"
  };
}

function json(request: Request, body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeadersFor(request),
      "Content-Type": "application/json; charset=utf-8"
    }
  });
}

function escapeHtml(value: string) {
  return String(value || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function clip(value: unknown, max: number) {
  return String(value ?? "").trim().slice(0, max);
}

function formatFromHeader(name: string, email: string) {
  const cleanEmail = String(email || "").trim();
  if (cleanEmail.includes("<")) return cleanEmail;
  const cleanName = String(name || "BCC Technologies").trim();
  return cleanName ? `${cleanName} <${cleanEmail}>` : cleanEmail;
}

async function sha256Hex(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest))
    .map(byte => byte.toString(16).padStart(2, "0"))
    .join("");
}

function clientIpFrom(request: Request) {
  const forwarded = request.headers.get("x-forwarded-for") || "";
  const first = forwarded.split(",")[0]?.trim();
  return first || request.headers.get("cf-connecting-ip")?.trim() || request.headers.get("x-real-ip")?.trim() || "";
}

const EXTRA_FIELD_LABELS: Record<string, string> = {
  intent: "Intención",
  product: "Producto",
  product_line: "Línea de producto",
  commercial_plan: "Plan",
  plan_name: "Nombre del plan",
  billing_model: "Modelo de facturación",
  license_type: "Tipo de licencia",
  organization: "Institución / Empresa",
  country: "País",
  bcc_account_email: "Cuenta MAP-Nano / BCC",
  estimated_workers: "Workers Docker estimados",
  integration_channel: "Integración principal",
  estimated_users: "Usuarios estimados",
  request_type: "Tipo de solicitud",
  analysis_volume: "Volumen aproximado",
  savings_estimate_images_per_month: "Calculadora · Imágenes/mes",
  savings_estimate_roi_percent: "Calculadora · ROI (%)",
  savings_estimate_net_usd: "Calculadora · Ahorro neto (USD)"
};

function buildTeamEmail(params: {
  referenceId: string;
  locale: string;
  name: string;
  email: string;
  subject: string;
  message: string;
  extra: Record<string, string>;
}) {
  const rows: Array<[string, string]> = [
    ["Referencia", params.referenceId],
    ["Nombre", params.name],
    ["Correo", params.email],
    ["Idioma", params.locale.toUpperCase()],
    ["Asunto", params.subject]
  ];
  for (const [key, value] of Object.entries(params.extra)) {
    if (!value) continue;
    rows.push([EXTRA_FIELD_LABELS[key] || key, value]);
  }

  const textLines = [
    "Nuevo mensaje desde el formulario de contacto de bcctechnologies.com.do",
    "=".repeat(64),
    ...rows.map(([label, value]) => `${label}: ${value}`),
    "",
    "Mensaje:",
    params.message
  ];

  const tableRowsHtml = rows
    .map(
      ([label, value]) =>
        `<tr><td style="padding:6px 10px;border-bottom:1px solid #e5e7eb;font-weight:600;color:#374151;width:36%;">${escapeHtml(label)}</td><td style="padding:6px 10px;border-bottom:1px solid #e5e7eb;color:#111827;">${escapeHtml(value)}</td></tr>`
    )
    .join("");

  const html = `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:640px;margin:0 auto;color:#111827;">
  <div style="background:#0f172a;color:#f8fafc;padding:18px 22px;border-radius:10px 10px 0 0;">
    <p style="margin:0;font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#38bdf8;">BCC Technologies · Contacto Web</p>
    <h2 style="margin:6px 0 0;font-size:19px;">${escapeHtml(params.subject)}</h2>
  </div>
  <div style="border:1px solid #e5e7eb;border-top:none;padding:20px 22px;border-radius:0 0 10px 10px;background:#ffffff;">
    <table style="border-collapse:collapse;width:100%;font-size:14px;margin-bottom:18px;">${tableRowsHtml}</table>
    <div style="background:#f8fafc;border-left:3px solid #0284c7;padding:14px 16px;border-radius:4px;">
      <p style="margin:0 0 6px;font-size:12px;font-weight:700;text-transform:uppercase;color:#475569;">Mensaje</p>
      <p style="margin:0;font-size:15px;line-height:1.6;white-space:pre-wrap;">${escapeHtml(params.message)}</p>
    </div>
    <p style="margin:18px 0 0;font-size:12px;color:#6b7280;">Responde directamente a este correo para contestar a ${escapeHtml(params.name)} (${escapeHtml(params.email)}).</p>
  </div>
</div>`;

  return { text: textLines.join("\n"), html };
}

function buildAutoReplyEmail(params: {
  referenceId: string;
  locale: string;
  name: string;
  subject: string;
  message: string;
}) {
  const isEn = params.locale === "en";
  const subject = isEn
    ? `We received your message — BCC Technologies (${params.referenceId})`
    : `Recibimos tu mensaje — BCC Technologies (${params.referenceId})`;

  const greeting = isEn ? `Hello ${params.name},` : `Hola ${params.name},`;
  const intro = isEn
    ? "Thank you for contacting BCC Technologies. Our team has received your inquiry and will reply shortly."
    : "Gracias por contactar a BCC Technologies. Nuestro equipo recibió tu solicitud y te responderemos a la brevedad.";
  const summaryTitle = isEn ? "Summary of your request" : "Resumen de tu solicitud";
  const refLabel = isEn ? "Reference" : "Referencia";
  const subjectLabel = isEn ? "Subject" : "Asunto";
  const footerNote = isEn
    ? "If you need to add more details, simply reply to this email."
    : "Si necesitas añadir algún detalle adicional, solo responde a este mismo correo.";

  const text = [
    greeting,
    "",
    intro,
    "",
    `${refLabel}: ${params.referenceId}`,
    `${subjectLabel}: ${params.subject}`,
    "",
    params.message,
    "",
    footerNote,
    "",
    "BCC Technologies · https://bcctechnologies.com.do"
  ].join("\n");

  const html = `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:600px;margin:0 auto;color:#111827;">
  <div style="background:#0f172a;color:#f8fafc;padding:18px 22px;border-radius:10px 10px 0 0;">
    <strong style="font-size:16px;letter-spacing:0.04em;">BCC Technologies</strong>
  </div>
  <div style="border:1px solid #e5e7eb;border-top:none;padding:22px;border-radius:0 0 10px 10px;background:#ffffff;">
    <p style="margin:0 0 12px;font-size:15px;">${escapeHtml(greeting)}</p>
    <p style="margin:0 0 18px;font-size:15px;line-height:1.6;color:#374151;">${escapeHtml(intro)}</p>
    <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:14px 16px;margin-bottom:18px;">
      <p style="margin:0 0 8px;font-size:12px;font-weight:700;text-transform:uppercase;color:#475569;">${escapeHtml(summaryTitle)}</p>
      <p style="margin:0 0 4px;font-size:14px;"><strong>${escapeHtml(refLabel)}:</strong> ${escapeHtml(params.referenceId)}</p>
      <p style="margin:0 0 10px;font-size:14px;"><strong>${escapeHtml(subjectLabel)}:</strong> ${escapeHtml(params.subject)}</p>
      <p style="margin:0;font-size:14px;line-height:1.55;color:#334155;white-space:pre-wrap;">${escapeHtml(params.message.slice(0, 1200))}</p>
    </div>
    <p style="margin:0 0 16px;font-size:14px;color:#4b5563;">${escapeHtml(footerNote)}</p>
    <hr style="border:none;border-top:1px solid #e5e7eb;margin:18px 0 12px;">
    <p style="margin:0;font-size:12px;color:#6b7280;">BCC Technologies · Santo Domingo, DR · <a href="https://bcctechnologies.com.do" style="color:#0284c7;text-decoration:none;">bcctechnologies.com.do</a></p>
  </div>
</div>`;

  return { subject, text, html };
}

Deno.serve(async request => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeadersFor(request) });
  }

  if (request.method !== "POST") {
    return json(request, { ok: false, error: "Method not allowed." }, 405);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const supabaseServiceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const resendApiKey = Deno.env.get("RESEND_API_KEY") || "";
  const resendFromEmail = Deno.env.get("RESEND_FROM_EMAIL") || "";
  const resendFromName = Deno.env.get("RESEND_FROM_NAME") || "BCC Technologies";
  const contactToEmail = (
    Deno.env.get("CONTACT_TO_EMAIL") ||
    Deno.env.get("RESEND_REPLY_TO_EMAIL") ||
    "bcctechrd@gmail.com"
  ).trim();

  if (!supabaseUrl || !supabaseServiceRoleKey || !resendApiKey || !resendFromEmail) {
    return json(request, { ok: false, error: "Contact email service is not fully configured." }, 500);
  }

  let raw: Record<string, unknown> = {};
  try {
    raw = await request.json();
  } catch {
    return json(request, { ok: false, error: "Invalid JSON payload." }, 400);
  }

  const locale = String(raw.locale || "es").toLowerCase() === "en" ? "en" : "es";
  const isEn = locale === "en";

  // Silent honeypot trap for automated spam bots.
  if (clip(raw.website_url || raw._gotcha, 200)) {
    return json(request, { ok: true, referenceId: "BCC-OK" }, 200);
  }

  // Minimum human fill duration check (soft bot guard).
  const loadedAtMs = Number(raw.form_loaded_at || 0);
  if (Number.isFinite(loadedAtMs) && loadedAtMs > 0 && Date.now() - loadedAtMs < 1200) {
    return json(request, {
      ok: false,
      error: isEn
        ? "Please wait a moment before submitting the form."
        : "Por favor espera un instante antes de enviar el formulario."
    }, 429);
  }

  const name = clip(raw.user_name ?? raw.name, 140);
  const email = clip(raw.user_email ?? raw.email, 254).toLowerCase();
  const subject = clip(raw.subject, 200) || (isEn ? "Website inquiry" : "Consulta desde el sitio web");
  const message = clip(raw.message, 5000);

  if (name.length < 2) {
    return json(request, {
      ok: false,
      error: isEn ? "Please enter your name." : "Por favor ingresa tu nombre."
    }, 400);
  }
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return json(request, {
      ok: false,
      error: isEn ? "Please enter a valid email address." : "Por favor ingresa un correo electrónico válido."
    }, 400);
  }
  if (message.length < 5) {
    return json(request, {
      ok: false,
      error: isEn ? "Please enter a brief message." : "Por favor escribe un breve mensaje."
    }, 400);
  }

  const reservedKeys = new Set([
    "user_name", "name", "user_email", "email", "subject", "message",
    "locale", "website_url", "_gotcha", "form_loaded_at"
  ]);
  const extra: Record<string, string> = {};
  for (const [key, val] of Object.entries(raw)) {
    if (reservedKeys.has(key)) continue;
    const cleaned = clip(val, 400);
    if (cleaned) extra[clip(key, 64)] = cleaned;
  }

  const supabase = createClient(supabaseUrl, supabaseServiceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });

  const ip = clientIpFrom(request);
  const ipHash = ip ? await sha256Hex(`bcc-contact:${ip}`) : null;
  const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();

  // Rate limit: max 3 submissions per hour per IP hash or email.
  if (ipHash) {
    const { count: ipCount } = await supabase
      .from("contact_submissions")
      .select("id", { count: "exact", head: true })
      .eq("ip_hash", ipHash)
      .gte("created_at", oneHourAgo);
    if ((ipCount ?? 0) >= 3) {
      return json(request, {
        ok: false,
        error: isEn
          ? "Too many messages sent recently. Please try again in an hour or write to bcctechrd@gmail.com."
          : "Has enviado varios mensajes recientemente. Intenta de nuevo en una hora o escríbenos a bcctechrd@gmail.com."
      }, 429);
    }
  }
  const { count: emailCount } = await supabase
    .from("contact_submissions")
    .select("id", { count: "exact", head: true })
    .ilike("email", email)
    .gte("created_at", oneHourAgo);
  if ((emailCount ?? 0) >= 3) {
    return json(request, {
      ok: false,
      error: isEn
        ? "We already received recent messages from this email. Please wait a bit before sending another."
        : "Ya recibimos mensajes recientes desde este correo. Por favor espera un momento antes de enviar otro."
    }, 429);
  }

  const { data: inserted, error: insertError } = await supabase
    .from("contact_submissions")
    .insert({
      locale,
      name,
      email,
      subject,
      message,
      intent: extra.intent || null,
      product: extra.product || null,
      commercial_plan: extra.commercial_plan || extra.plan_name || null,
      organization: extra.organization || null,
      country: extra.country || null,
      extra_fields: extra,
      ip_hash: ipHash,
      status: "received"
    })
    .select("id")
    .single();

  if (insertError || !inserted) {
    return json(request, {
      ok: false,
      error: isEn ? "Could not record your request. Please try again." : "No pudimos registrar tu solicitud. Intenta de nuevo."
    }, 500);
  }

  const referenceId = `BCC-${String(inserted.id).slice(0, 8).toUpperCase()}`;
  const teamMail = buildTeamEmail({ referenceId, locale, name, email, subject, message, extra });
  const recipients = contactToEmail.split(",").map(s => s.trim()).filter(Boolean);

  const teamResp = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${resendApiKey}`,
      "Content-Type": "application/json",
      Accept: "application/json",
      "Idempotency-Key": `contact-team-${inserted.id}`
    },
    body: JSON.stringify({
      from: formatFromHeader(`${resendFromName} Web`, resendFromEmail),
      to: recipients,
      reply_to: email,
      subject: `[BCC Web] ${subject} — ${name}`.slice(0, 180),
      html: teamMail.html,
      text: teamMail.text
    })
  });

  if (!teamResp.ok) {
    await supabase
      .from("contact_submissions")
      .update({ status: "failed" })
      .eq("id", inserted.id);
    return json(request, {
      ok: false,
      error: isEn
        ? "We could not deliver your message right now. Please email bcctechrd@gmail.com directly."
        : "No pudimos entregar tu mensaje en este momento. Puedes escribirnos directamente a bcctechrd@gmail.com."
    }, 502);
  }

  const teamData = await teamResp.json().catch(() => ({}));
  const teamMessageId = String(teamData?.id || "").trim().slice(0, 200);

  // Best-effort branded confirmation auto-reply to the visitor.
  let autoReplyMessageId = "";
  try {
    const autoMail = buildAutoReplyEmail({ referenceId, locale, name, subject, message });
    const autoResp = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        "Content-Type": "application/json",
        Accept: "application/json",
        "Idempotency-Key": `contact-ack-${inserted.id}`
      },
      body: JSON.stringify({
        from: formatFromHeader(resendFromName, resendFromEmail),
        to: [email],
        reply_to: recipients[0] || "bcctechrd@gmail.com",
        subject: autoMail.subject,
        html: autoMail.html,
        text: autoMail.text
      })
    });
    if (autoResp.ok) {
      const autoData = await autoResp.json().catch(() => ({}));
      autoReplyMessageId = String(autoData?.id || "").trim().slice(0, 200);
    }
  } catch {
    // Non-fatal: the team already received the inquiry.
  }

  await supabase
    .from("contact_submissions")
    .update({
      status: "sent",
      team_message_id: teamMessageId || null,
      auto_reply_message_id: autoReplyMessageId || null
    })
    .eq("id", inserted.id);

  return json(request, {
    ok: true,
    referenceId,
    autoReplySent: Boolean(autoReplyMessageId),
    message: isEn
      ? `Message sent (${referenceId}). We sent a confirmation to ${email} and will reply shortly.`
      : `Mensaje enviado (${referenceId}). Te enviamos una confirmación a ${email} y te responderemos pronto.`
  }, 200);
});
