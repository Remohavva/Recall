-- Run once in your own Supabase project SQL Editor.
-- Single-owner, optimistic-concurrency document store. No public access.
create table if not exists public.recall_state (
  id text primary key check (id = 'personal'),
  revision bigint not null default 0,
  payload jsonb not null default '{"reminders":[],"alerts":[],"checks":[],"subscriptions":[],"usage":{},"worker":{}}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.recall_state enable row level security;
revoke all on public.recall_state from anon, authenticated;
grant select, update, insert on public.recall_state to service_role;
insert into public.recall_state (id) values ('personal') on conflict do nothing;
