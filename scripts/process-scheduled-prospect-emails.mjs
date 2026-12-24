import { createSupabaseRestClient } from "./lib/supabase-rest.mjs";

const SUPABASE_URL = process.env.SUPABASE_URL || "";
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
const RESEND_API_KEY = process.env.RESEND_API_KEY || "";
const RESEND_FROM_EMAIL = process.env.RESEND_FROM_EMAIL || "";
const RESEND_FROM_NAME = process.env.RESEND_FROM_NAME || "BCC Technologies";
const RESEND_REPLY_TO_EMAIL = process.env.RESEND_REPLY_TO_EMAIL || "";

const supabaseRest = createSupabaseRestClient({
  baseUrl: SUPABASE_URL,
  serviceKey: SUPABASE_SERVICE_ROLE_KEY
});

const EMAIL_COLUMNS = [
  "id",
  "prospect_id",
  "template_id",
  "recipient_email",
  "subject",
  "body",
  "attachments",
  "status",
  "scheduled_for",
  "sent_at",
  "provider_message_id",
  "created_at",
  "updated_at"
].join(",");

function assertEnv() {
  const missing = [
    ["SUPABASE_URL", SUPABASE_URL],
    ["SUPABASE_SERVICE_ROLE_KEY", SUPABASE_SERVICE_ROLE_KEY],
    ["RESEND_API_KEY", RESEND_API_KEY],
    ["RESEND_FROM_EMAIL", RESEND_FROM_EMAIL]
  ].filter(([, value]) => !value).map(([name]) => name);
  if (missing.length) throw new Error(`Missing required env vars: ${missing.join(", ")}`);
}

function restFetch(pathname, options = {}) {
  return supabaseRest.fetch(pathname, options);
}

function escapeHtml(value) {
  return String(value || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function formatFromHeader(name, email) {
  const cleanEmail = String(email || "").trim();
  if (cleanEmail.includes("<")) return cleanEmail;
  const cleanName = String(name || "BCC Technologies").trim();
  return cleanName ? `${cleanName} <${cleanEmail}>` : cleanEmail;
}

function bodyToHtml(body) {
  const paragraphs = String(body || "")
    .split(/\n{2,}/)
    .map(block => `<p style="margin:0 0 14px;line-height:1.6;">${escapeHtml(block).replaceAll("\n", "<br>")}</p>`)
    .join("");
  return `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;font-size:15px;color:#111827;max-width:620px;margin:0 auto;padding:8px 0;">
${paragraphs}
<hr style="border:none;border-top:1px solid #e5e7eb;margin:24px 0 12px;">
<p style="margin:0;font-size:12px;color:#6b7280;">BCC Technologies · <a href="https://bcctechnologies.com.do" style="color:#0284c7;text-decoration:none;">bcctechnologies.com.do</a></p>
</div>`;
}

function normalizeAttachments(value) {
  if (!Array.isArray(value)) return [];
  return value
    .map(item => item && typeof item === "object" ? item : {})
    .map(item => ({
      filename: String(item.filename || "").trim(),
      path: String(item.path || "").trim()
    }))
    .filter(item => item.filename && /^https?:\/\//i.test(item.path))
    .slice(0, 10);
}

async function fetchDueEmails(limit = 50) {
  const rows = await restFetch("workspace_prospect_emails", {
    params: {
      select: EMAIL_COLUMNS,
      status: "eq.scheduled",
      scheduled_for: `lte.${new Date().toISOString()}`,
      order: "scheduled_for.asc.nullslast,created_at.asc",
      limit
    }
  });
  return Array.isArray(rows) ? rows : [];
}

class ResendEmailError extends Error {
  constructor(message, { status = 0, permanent = false } = {}) {
    super(message);
    this.name = "ResendEmailError";
    this.status = status;
    this.permanent = permanent;
  }
}

async function sendEmail(email) {
  const recipient = String(email.recipient_email || "").trim();
  if (!recipient || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
    throw new ResendEmailError(`Invalid recipient email: "${recipient}"`, { status: 400, permanent: true });
  }
  const attachments = normalizeAttachments(email.attachments);
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${RESEND_API_KEY}`,
      "Content-Type": "application/json",
      Accept: "application/json",
      "Idempotency-Key": `prospect-email-${email.id}`
    },
    body: JSON.stringify({
      from: formatFromHeader(RESEND_FROM_NAME, RESEND_FROM_EMAIL),
      to: [recipient],
      ...(RESEND_REPLY_TO_EMAIL ? { reply_to: RESEND_REPLY_TO_EMAIL } : {}),
      subject: String(email.subject || "").trim(),
      html: bodyToHtml(String(email.body || "")),
      text: String(email.body || ""),
      ...(attachments.length ? { attachments } : {})
    })
  });
  if (!response.ok) {
    const bodyText = await response.text();
    const isPermanent = response.status >= 400 && response.status < 500 && response.status !== 429;
    throw new ResendEmailError(`Resend returned ${response.status}: ${bodyText}`, {
      status: response.status,
      permanent: isPermanent
    });
  }
  const data = await response.json().catch(() => ({}));
  return { providerMessageId: String(data?.id || "").trim(), attachments };
}

async function markEmailPermanentlyFailed(email, errorMessage) {
  const now = new Date().toISOString();
  const detail = String(errorMessage || "Permanent send failure").trim().slice(0, 500);
  await restFetch("workspace_prospect_emails", {
    method: "PATCH",
    params: { id: `eq.${email.id}` },
    prefer: "return=minimal",
    body: {
      status: "draft",
      scheduled_for: null,
      delivery_status: "failed",
      delivery_status_at: now,
      delivery_detail: detail,
      updated_at: now
    }
  });
  try {
    await restFetch("workspace_prospect_activities", {
      method: "POST",
      prefer: "return=minimal",
      body: {
        prospect_id: String(email.prospect_id || ""),
        actor_id: null,
        activity_type: "note",
        title: `Error al enviar correo programado: ${String(email.subject || "").trim().slice(0, 100) || "Sin asunto"}`,
        details: detail,
        occurred_at: now,
        meta: {
          email_id: email.id,
          recipient_email: String(email.recipient_email || "").trim(),
          provider: "resend",
          automated: true,
          permanent_failure: true
        }
      }
    });
  } catch (err) {
    console.warn(`[warn] failed-email activity log failed for ${email.id}: ${err.message}`);
  }
}

async function markEmailSent(email, providerMessageId) {
  const now = new Date().toISOString();
  const rows = await restFetch("workspace_prospect_emails", {
    method: "PATCH",
    params: {
      id: `eq.${email.id}`
    },
    prefer: "return=representation",
    body: {
      status: "sent",
      scheduled_for: null,
      sent_at: now,
      provider_message_id: providerMessageId.slice(0, 200),
      updated_at: now
    }
  });
  const updated = Array.isArray(rows) ? rows[0] : rows;
  await restFetch("workspace_prospects", {
    method: "PATCH",
    params: {
      id: `eq.${email.prospect_id}`
    },
    body: {
      last_contact_at: now,
      updated_at: now
    }
  });
  return { updated, now };
}

async function insertActivity(email, now, providerMessageId, attachments) {
  await restFetch("workspace_prospect_activities", {
    method: "POST",
    prefer: "return=minimal",
    body: {
      prospect_id: String(email.prospect_id || ""),
      actor_id: null,
      activity_type: "email",
      title: `Correo programado enviado: ${String(email.subject || "").trim().slice(0, 120) || "Sin asunto"}`,
      details: `Enviado automaticamente a ${String(email.recipient_email || "").trim()}`,
      occurred_at: now,
      meta: {
        email_id: email.id,
        recipient_email: String(email.recipient_email || "").trim(),
        provider: "resend",
        provider_message_id: providerMessageId,
        automated: true,
        attachments
      }
    }
  });
}

async function processOne(email) {
  const { providerMessageId, attachments } = await sendEmail(email);
  const { now } = await markEmailSent(email, providerMessageId);
  try {
    await insertActivity(email, now, providerMessageId, attachments);
  } catch (error) {
    console.warn(`[warn] activity log failed for ${email.id}: ${error.message}`);
  }
  return { id: email.id, recipient: email.recipient_email, providerMessageId };
}

async function main() {
  assertEnv();
  const dueEmails = await fetchDueEmails();
  if (!dueEmails.length) {
    console.log("No scheduled prospect emails due.");
    return;
  }

  console.log(`Processing ${dueEmails.length} scheduled prospect emails...`);
  let sent = 0;
  let failed = 0;

  for (const email of dueEmails) {
    try {
      const result = await processOne(email);
      sent += 1;
      console.log(`[sent] ${result.id} -> ${result.recipient} (${result.providerMessageId || "no-provider-id"})`);
    } catch (error) {
      failed += 1;
      console.error(`[error] ${email.id}: ${error.message}`);
      if (error instanceof ResendEmailError && error.permanent) {
        try {
          await markEmailPermanentlyFailed(email, error.message);
          console.warn(`[unscheduled] ${email.id} moved back to draft with delivery_status=failed to prevent infinite retries.`);
        } catch (markError) {
          console.error(`[error] could not mark ${email.id} failed: ${markError.message}`);
        }
      }
    }
  }

  console.log(`Scheduled prospect emails complete. Sent: ${sent}. Failed: ${failed}.`);
  if (failed > 0) process.exitCode = 1;
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
