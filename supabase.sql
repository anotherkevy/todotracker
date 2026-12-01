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

-- ── Shared Household list (v1.14) ─────────────────────────────────────────
create table if not exists public.households (
  id uuid primary key default gen_random_uuid(),
  created_by uuid not null default auth.uid() references auth.users on delete cascade,
  created_at timestamptz not null default now());
create table if not exists public.household_members (
  household_id uuid not null references public.households on delete cascade,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text, email text, joined_at timestamptz not null default now(),
  primary key (household_id, user_id));
create unique index if not exists household_members_one_per_user on public.household_members(user_id);
create table if not exists public.household_invites (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households on delete cascade,
  email text not null check (email = lower(email)),
  invited_by uuid not null default auth.uid() references auth.users on delete cascade,
  inviter_name text, created_at timestamptz not null default now(), accepted_at timestamptz,
  unique (household_id, email));
create table if not exists public.shared_items (
  household_id uuid not null references public.households on delete cascade,
  id text not null, data jsonb not null,
  updated_at timestamptz not null default now(), updated_by uuid default auth.uid(),
  primary key (household_id, id));
create schema if not exists private;
grant usage on schema private to authenticated;
create or replace function private.is_household_member(hid uuid) returns boolean
  language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.household_members m where m.household_id = hid and m.user_id = (select auth.uid())); $$;
create or replace function public.my_email() returns text
  language sql stable set search_path = '' as $$ select lower(coalesce((select auth.jwt()) ->> 'email', '')); $$;
revoke all on function private.is_household_member(uuid) from public, anon;
grant execute on function private.is_household_member(uuid) to authenticated;
alter table public.households enable row level security;
alter table public.household_members enable row level security;
alter table public.household_invites enable row level security;
alter table public.shared_items enable row level security;
create policy "hh read" on public.households for select to authenticated using (private.is_household_member(id) or created_by = (select auth.uid()));
create policy "hh create" on public.households for insert to authenticated with check (created_by = (select auth.uid()));
create policy "hh delete" on public.households for delete to authenticated using (created_by = (select auth.uid()));
create policy "mem read" on public.household_members for select to authenticated using (private.is_household_member(household_id));
create policy "mem join" on public.household_members for insert to authenticated with check (user_id = (select auth.uid()) and (
  exists (select 1 from public.households h where h.id = household_id and h.created_by = (select auth.uid()))
  or exists (select 1 from public.household_invites i where i.household_id = household_members.household_id and i.email = public.my_email())));
create policy "mem edit self" on public.household_members for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "mem leave" on public.household_members for delete to authenticated using (user_id = (select auth.uid())
  or exists (select 1 from public.households h where h.id = household_id and h.created_by = (select auth.uid())));
create policy "inv read" on public.household_invites for select to authenticated using (private.is_household_member(household_id) or email = public.my_email());
create policy "inv create" on public.household_invites for insert to authenticated with check (private.is_household_member(household_id) and invited_by = (select auth.uid()));
create policy "inv accept" on public.household_invites for update to authenticated using (email = public.my_email() or private.is_household_member(household_id)) with check (email = public.my_email() or private.is_household_member(household_id));
create policy "inv delete" on public.household_invites for delete to authenticated using (private.is_household_member(household_id) or email = public.my_email());
create policy "shared rw" on public.shared_items for all to authenticated using (private.is_household_member(household_id)) with check (private.is_household_member(household_id));
alter publication supabase_realtime add table public.shared_items;
