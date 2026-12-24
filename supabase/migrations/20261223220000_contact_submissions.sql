-- Public website contact form submissions (delivered via Resend in
-- `submit-contact-form` Edge Function). Stores sanitized lead records and
-- hashed IP identifiers for per-hour anti-spam rate limiting.

create table if not exists public.contact_submissions (
  id uuid primary key default gen_random_uuid(),
  locale text not null default 'es' check (locale in ('es', 'en')),
  name text not null check (char_length(btrim(name)) between 1 and 140),
  email text not null check (char_length(btrim(email)) between 3 and 254),
  subject text not null check (char_length(btrim(subject)) between 1 and 200),
  message text not null check (char_length(btrim(message)) between 1 and 5000),
  intent text,
  product text,
  commercial_plan text,
  organization text,
  country text,
  extra_fields jsonb not null default '{}'::jsonb,
  ip_hash text,
  team_message_id text,
  auto_reply_message_id text,
  status text not null default 'received' check (status in ('received', 'sent', 'failed')),
  created_at timestamptz not null default now()
);

create index if not exists idx_contact_submissions_ip_created
  on public.contact_submissions (ip_hash, created_at desc)
  where ip_hash is not null;

create index if not exists idx_contact_submissions_email_created
  on public.contact_submissions (lower(email), created_at desc);

create index if not exists idx_contact_submissions_created
  on public.contact_submissions (created_at desc);

alter table public.contact_submissions enable row level security;
revoke all on public.contact_submissions from public, anon, authenticated;
grant select, insert, update on public.contact_submissions to service_role;
