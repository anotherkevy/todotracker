-- Run once in Supabase → SQL Editor → New query → Run.
-- One row per task; the task itself is stored as JSON so new app features
-- (new fields) never need a database migration.
create table if not exists public.items (
  user_id    uuid not null default auth.uid() references auth.users on delete cascade,
  id         text not null,
  data       jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

alter table public.items enable row level security;

drop policy if exists "own rows" on public.items;
create policy "own rows" on public.items
  for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- ── Reminders (v1.5) ───────────────────────────────────────────────────────
create table if not exists public.push_subscriptions (
  endpoint     text primary key,
  user_id      uuid not null default auth.uid() references auth.users on delete cascade,
  subscription jsonb not null,
  tz           text not null default 'America/Los_Angeles',
  hours        int[] not null default '{9,18}',
  created_at   timestamptz not null default now()
);
alter table public.push_subscriptions enable row level security;
create policy "own subscriptions" on public.push_subscriptions
  for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- Server-only config; VAPID keys are filled in by the send-reminders edge function.
create table if not exists public.push_config (
  id int primary key default 1 check (id = 1),
  vapid_public text, vapid_private text,
  cron_secret text not null default encode(gen_random_bytes(24), 'hex')
);
alter table public.push_config enable row level security;  -- no policies on purpose
insert into public.push_config (id) values (1) on conflict do nothing;

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;
-- Hourly: the function sends to devices whose chosen local hour matches.
select cron.schedule('lifetodo-reminders', '0 * * * *', $$
  select net.http_post(
    url := '<SUPABASE_URL>/functions/v1/send-reminders?action=cron',
    headers := jsonb_build_object('Content-Type','application/json','x-cron-secret',(select cron_secret from public.push_config where id = 1)),
    body := '{}'::jsonb)
$$);
