import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const MIGRATION = new URL("../supabase/migrations/20261217120000_map_support_incidents.sql", import.meta.url);
const REPORTER = "00000000-0000-4000-8000-000000000001";
const DEVELOPER = "00000000-0000-4000-8000-000000000002";
const ADMIN = "00000000-0000-4000-8000-000000000003";
const FORMER_DEVELOPER = "00000000-0000-4000-8000-000000000004";

// Minimal stand-ins for the Supabase auth schema and the platform-access and
// workspace-notification objects this migration builds on.
const BASE_SCHEMA = `
  create role anon; create role authenticated; create role service_role;
  create schema auth; create schema private;
  grant usage on schema auth, private to authenticated;
  create table auth.users (id uuid primary key, email text);
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
  $$;
  insert into auth.users values
    ('${REPORTER}', 'cliente@example.com'),
    ('${DEVELOPER}', 'dev@bcc.example'),
    ('${ADMIN}', 'admin@bcc.example'),
    ('${FORMER_DEVELOPER}', 'former@bcc.example');
  create table public.platform_role_permissions (role_key text, permission_key text);
  create table public.platform_user_roles (user_id uuid, role_key text, revoked_at timestamptz);
  insert into public.platform_role_permissions values
    ('internal.maps.developer', 'map.dev.access'),
    ('internal.admin', 'map.dev.access'),
    ('internal.staff', 'map.workspace.access');
  insert into public.platform_user_roles values
    ('${DEVELOPER}', 'internal.maps.developer', null),
    ('${ADMIN}', 'internal.admin', null),
    ('${ADMIN}', 'internal.staff', null),
    ('${FORMER_DEVELOPER}', 'internal.maps.developer', now()),
    ('${REPORTER}', 'internal.staff', null);
  create table public.workspace_notification_queue (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null,
    notification_type text not null,
    title text not null,
    body text not null default '',
    target_url text not null,
    tag text not null default '',
    constraint workspace_notification_queue_type_check check (notification_type in ('task_assigned'))
  );
  create function private.queue_workspace_notification(
    target_user_id uuid, notification_type text, title text, body text, target_url text, tag text,
    related_task_id uuid default null, related_event_id uuid default null,
    notify_at timestamptz default now(), related_prospect_id uuid default null
  ) returns void language sql security definer as $$
    insert into public.workspace_notification_queue (user_id, notification_type, title, body, target_url, tag)
    values (target_user_id, notification_type, left(title, 160), left(body, 300), target_url, tag)
  $$;
`;

async function setup() {
  const db = new PGlite();
  await db.exec(BASE_SCHEMA);
  await db.exec(await fs.readFile(MIGRATION, "utf8"));
  return db;
}

async function as(db, userId) {
  await db.exec("reset role");
  if (userId === "anon") {
    await db.exec("set role anon; set request.jwt.claim.sub = ''");
    return;
  }
  await db.exec(`set role authenticated; set request.jwt.claim.sub = '${userId}'`);
}

async function report(db, body) {
  const { rows } = await db.query("select public.report_map_support_incident($1::jsonb) as result", [JSON.stringify(body)]);
  return rows[0].result;
}

async function notifications(db) {
  await db.exec("reset role");
  return (await db.query("select user_id, notification_type, title, body, target_url, tag from public.workspace_notification_queue order by user_id")).rows;
}

const crash = {
  source: "client",
  product_key: "map-nano",
  message: "[workspace] Cannot read properties of undefined (reading 'width') at image 1234",
  stack: "TypeError: Cannot read properties of undefined\n    at CropPanel (UserWorkspacePage-CX_US16_.js:1:2345)",
  component_stack: "\n    at CropPanel\n    at Workspace",
  location: "https://map.example/workspace",
  user_agent: "Mozilla/5.0",
  app_version: "1.4.0",
  trace_id: "trace-1",
  local_incident_id: "20261217-120000-abc"
};

test("a new incident is stored, tied to the reporter and notifies every active MAP developer once", async () => {
  const db = await setup();
  try {
    await as(db, "anon");
    await assert.rejects(report(db, crash), /permission denied/);

    await as(db, REPORTER);
    const first = await report(db, crash);
    assert.equal(first.accepted, true);
    assert.equal(first.is_new, true);
    assert.equal(first.occurrence_count, 1);
    assert.equal(first.notified, 2, "developer and admin; the revoked developer is skipped");

    const queued = await notifications(db);
    assert.deepEqual(queued.map(row => row.user_id).sort(), [DEVELOPER, ADMIN].sort());
    for (const row of queued) {
      assert.equal(row.notification_type, "map_support_incident");
      assert.equal(row.title, "Error en MAP");
      assert.equal(row.target_url, "/staff-dashboard.html#incidencias-map");
      assert.equal(row.tag, `map-incident-${first.incident_id}`);
      assert.match(row.body, /Cannot read properties/);
    }

    // The same error again (only numbers differ) is a repeat, not a new incident.
    await as(db, REPORTER);
    const repeat = await report(db, { ...crash, message: crash.message.replace("1234", "98"), stack: crash.stack.replace("2345", "77") });
    assert.equal(repeat.incident_id, first.incident_id);
    assert.equal(repeat.is_new, false);
    assert.equal(repeat.occurrence_count, 2);
    assert.equal(repeat.notified, 0);
    assert.equal((await notifications(db)).length, 2, "repeats must not notify again");

    await as(db, REPORTER);
    const server = await report(db, { source: "server", message: "RuntimeError: analysis exploded", location: "POST /api/analyze_all" });
    assert.equal(server.is_new, true);
    assert.notEqual(server.incident_id, first.incident_id);
    const serverRows = (await notifications(db)).filter(row => row.tag === `map-incident-${server.incident_id}`);
    assert.equal(serverRows.length, 2);
    assert.equal(serverRows[0].title, "Error del servidor en MAP");
  } finally {
    await db.close();
  }
});

test("only MAP developers can read and triage incidents; a resolved error that returns reopens as a new incident", async () => {
  const db = await setup();
  try {
    await as(db, REPORTER);
    const first = await report(db, crash);

    await assert.rejects(db.query("select * from public.map_support_incidents"), /permission denied/);
    await assert.rejects(db.query("select * from public.list_map_support_incidents()"), /MAP developer access/);
    await assert.rejects(db.query("select public.set_map_support_incident_status($1, 'resolved')", [first.incident_id]), /MAP developer access/);

    await as(db, FORMER_DEVELOPER);
    await assert.rejects(db.query("select * from public.list_map_support_incidents()"), /MAP developer access/);

    await as(db, DEVELOPER);
    const listed = (await db.query("select * from public.list_map_support_incidents()")).rows;
    assert.equal(listed.length, 1);
    assert.equal(listed[0].reporter_email, "cliente@example.com");
    assert.equal(listed[0].app_version, "1.4.0");
    assert.equal(listed[0].status, "open");

    const resolved = (await db.query("select public.set_map_support_incident_status($1, 'resolved') as result", [first.incident_id])).rows[0].result;
    assert.equal(resolved.status, "resolved");
    const afterResolve = (await db.query("select * from public.list_map_support_incidents('resolved')")).rows[0];
    assert.equal(afterResolve.resolved_by_email, "dev@bcc.example");
    await assert.rejects(db.query("select public.set_map_support_incident_status($1, 'closed')", [first.incident_id]), /Unsupported incident status/);
    await assert.rejects(db.query("select public.set_map_support_incident_status(gen_random_uuid(), 'open')"), /not found/);

    await as(db, REPORTER);
    const regression = await report(db, crash);
    assert.equal(regression.is_new, true);
    assert.notEqual(regression.incident_id, first.incident_id);
    assert.equal(regression.notified, 2);

    await as(db, DEVELOPER);
    await assert.rejects(
      db.query("select public.set_map_support_incident_status($1, 'open')", [first.incident_id]),
      /newer open incident/
    );
    const open = (await db.query("select * from public.list_map_support_incidents('open')")).rows;
    assert.deepEqual(open.map(row => row.id), [regression.incident_id]);
  } finally {
    await db.close();
  }
});

test("reports are validated, trimmed and rate limited per reporter", async () => {
  const db = await setup();
  try {
    await as(db, REPORTER);
    await assert.rejects(report(db, { source: "client", message: "   " }), /message is required/);
    await assert.rejects(report(db, { source: "browser", message: "x" }), /Unsupported incident source/);
    await assert.rejects(report(db, { product_key: "MAP Nano!", message: "x" }), /Unsupported product key/);

    const long = await report(db, { message: "y".repeat(5000), stack: "z".repeat(20000) });
    assert.equal(long.accepted, true);
    await as(db, DEVELOPER);
    const stored = (await db.query("select message, stack from public.list_map_support_incidents()")).rows[0];
    assert.equal(stored.message.length, 2000);
    assert.equal(stored.stack.length, 8000);

    await as(db, REPORTER);
    for (let index = 1; index < 30; index += 1) {
      const accepted = await report(db, { message: `distinct error kind ${"x".repeat(index)}` });
      assert.equal(accepted.accepted, true, `report ${index + 1} should be accepted`);
    }
    const limited = await report(db, { message: "one too many" });
    assert.deepEqual(limited, { accepted: false, reason: "rate_limited" });

    await as(db, DEVELOPER);
    const developerReport = await report(db, { message: "developers have their own budget" });
    assert.equal(developerReport.accepted, true);
  } finally {
    await db.close();
  }
});
