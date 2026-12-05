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

-- ── Independent shared shopping lists (v1.20) ─────────────────────────────
create table if not exists public.lists (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null, stores jsonb not null default '[]',
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());
-- v1.25: a list belongs to Shopping or General
alter table public.lists add column if not exists kind text not null default 'shopping';
create table if not exists public.list_members (
  list_id uuid not null references public.lists on delete cascade,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text, email text, joined_at timestamptz not null default now(),
  primary key (list_id, user_id));
create table if not exists public.list_invites (
  id uuid primary key default gen_random_uuid(),
  list_id uuid not null references public.lists on delete cascade,
  email text not null check (email = lower(email)),
  invited_by uuid not null default auth.uid() references auth.users on delete cascade,
  inviter_name text, list_name text,
  created_at timestamptz not null default now(), accepted_at timestamptz,
  unique (list_id, email));
create table if not exists public.list_items (
  list_id uuid not null references public.lists on delete cascade,
  id text not null, data jsonb not null,
  updated_at timestamptz not null default now(), updated_by uuid default auth.uid(),
  primary key (list_id, id));
create or replace function private.is_list_member(lid uuid) returns boolean
  language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.list_members m where m.list_id = lid and m.user_id = (select auth.uid())); $$;
-- Known collaborator = someone you already share a household or list with (lets owners add them directly).
create or replace function private.shares_space(target uuid) returns boolean
  language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.household_members a join public.household_members b on a.household_id = b.household_id where a.user_id = (select auth.uid()) and b.user_id = target)
      or exists (select 1 from public.list_members a join public.list_members b on a.list_id = b.list_id where a.user_id = (select auth.uid()) and b.user_id = target); $$;
revoke all on function private.is_list_member(uuid), private.shares_space(uuid) from public, anon;
grant execute on function private.is_list_member(uuid), private.shares_space(uuid) to authenticated;
alter table public.lists enable row level security;
alter table public.list_members enable row level security;
alter table public.list_invites enable row level security;
alter table public.list_items enable row level security;
create policy "list read" on public.lists for select to authenticated using (private.is_list_member(id) or owner_id = (select auth.uid()));
create policy "list create" on public.lists for insert to authenticated with check (owner_id = (select auth.uid()));
create policy "list edit" on public.lists for update to authenticated using (private.is_list_member(id)) with check (private.is_list_member(id));
create policy "list delete" on public.lists for delete to authenticated using (owner_id = (select auth.uid()));
create policy "lm read" on public.list_members for select to authenticated using (private.is_list_member(list_id));
create policy "lm join" on public.list_members for insert to authenticated with check (
  (user_id = (select auth.uid()) and (exists (select 1 from public.lists l where l.id = list_id and l.owner_id = (select auth.uid()))
     or exists (select 1 from public.list_invites i where i.list_id = list_members.list_id and i.email = public.my_email())))
  or (exists (select 1 from public.lists l where l.id = list_id and l.owner_id = (select auth.uid())) and private.shares_space(user_id)));
create policy "lm edit" on public.list_members for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "lm leave" on public.list_members for delete to authenticated using (user_id = (select auth.uid()) or exists (select 1 from public.lists l where l.id = list_id and l.owner_id = (select auth.uid())));
create policy "li read" on public.list_invites for select to authenticated using (private.is_list_member(list_id) or email = public.my_email());
create policy "li create" on public.list_invites for insert to authenticated with check (private.is_list_member(list_id) and invited_by = (select auth.uid()));
create policy "li accept" on public.list_invites for update to authenticated using (email = public.my_email() or private.is_list_member(list_id)) with check (email = public.my_email() or private.is_list_member(list_id));
create policy "li delete" on public.list_invites for delete to authenticated using (private.is_list_member(list_id) or email = public.my_email());
create policy "litems rw" on public.list_items for all to authenticated using (private.is_list_member(list_id)) with check (private.is_list_member(list_id));
alter publication supabase_realtime add table public.list_items;

-- ── Avatars (v1.26) ───────────────────────────────────────────────────────
-- Chosen avatar { initials, color, pattern, photo } copied onto member rows so collaborators see it.
alter table public.household_members add column if not exists avatar jsonb;
alter table public.list_members add column if not exists avatar jsonb;
-- Profile photos: public read; each signed-in user can only write inside avatars/<their user id>/
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('avatars', 'avatars', true, 1048576, array['image/jpeg','image/png','image/webp'])
  on conflict (id) do nothing;
drop policy if exists "avatar upload own" on storage.objects;
create policy "avatar upload own" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "avatar update own" on storage.objects;
create policy "avatar update own" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "avatar delete own" on storage.objects;
create policy "avatar delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- ── v1.27 (2026-12-02) ─────────────────────────────────────────────────────
-- Whole-Household sharing retired: sharing only happens through lists (lists.kind = any category id).
-- One-time, re-runnable conversion of each shared Household into a shared list "Our home"
-- (households / household_members / shared_items are kept untouched as a backup).
insert into public.lists (id, owner_id, name, stores, kind, created_at, updated_at)
select md5('ourhome-' || h.id::text)::uuid, h.created_by, 'Our home', '[]'::jsonb, 'household', now(), now()
from public.households h
on conflict (id) do nothing;
insert into public.list_members (list_id, user_id, name, email, avatar, joined_at)
select md5('ourhome-' || m.household_id::text)::uuid, m.user_id, m.name, m.email, m.avatar, m.joined_at
from public.household_members m
where not exists (select 1 from public.list_members lm where lm.list_id = md5('ourhome-' || m.household_id::text)::uuid and lm.user_id = m.user_id);
insert into public.list_items (list_id, id, data, updated_at, updated_by)
select md5('ourhome-' || s.household_id::text)::uuid, s.id, s.data, s.updated_at, (select created_by from public.households where id = s.household_id)
from public.shared_items s
on conflict (list_id, id) do update set data = excluded.data, updated_at = excluded.updated_at
  where public.list_items.updated_at < excluded.updated_at;
-- Category settings (hidden, order, custom categories) live in each person's synced prefs record
-- (items.data.catPrefs); the send-reminders function reads it to skip hidden categories.
-- ── Notifications (v1.34, 2026-12-02) ─────────────────────────────────────────────────
-- Who last changed a shared list item: set on every write (before, only the first insert set it).
create or replace function private.li_stamp() returns trigger
  language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null then new.updated_by := auth.uid(); end if;
  return new;
end $$;
drop trigger if exists li_stamp on public.list_items;
create trigger li_stamp before insert or update on public.list_items
  for each row execute function private.li_stamp();

-- One row per person per event. Written only by the triggers below; people read and mark their own.
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  kind text not null,            -- added | assigned | priority | due | done | removed | list_done | left | rejoin (v1.41)
  list_id uuid, item_id text, actor uuid,
  data jsonb not null default '{}',
  created_at timestamptz not null default now(),
  read_at timestamptz);
create index if not exists notifications_user_time on public.notifications (user_id, created_at desc);
alter table public.notifications enable row level security;
drop policy if exists "notif read own" on public.notifications;
create policy "notif read own" on public.notifications for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "notif mark own" on public.notifications;
create policy "notif mark own" on public.notifications for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "notif delete own" on public.notifications;
create policy "notif delete own" on public.notifications for delete to authenticated using (user_id = (select auth.uid()));
do $$ begin
  alter publication supabase_realtime add table public.notifications;
exception when duplicate_object then null; end $$;

-- Compare the old and new task and tell every other list member what changed.
-- Not notified: notes, renames, unchecking, stores, quantities.
create or replace function private.li_notify() returns trigger
  language plpgsql security definer set search_path = '' as $$
declare
  o jsonb := case when tg_op = 'UPDATE' then old.data else null end;
  n jsonb := new.data;
  actor uuid := coalesce(auth.uid(), new.updated_by);
  kinds text[] := '{}';
  odel boolean; ndel boolean; info jsonb;
begin
  if actor is null then return new; end if;
  ndel := coalesce((n->>'deleted')::boolean, false);
  odel := coalesce((o->>'deleted')::boolean, false);
  if o is null then
    if not ndel then kinds := kinds || 'added'::text; end if;
  elsif ndel and not odel then
    kinds := kinds || 'removed'::text;
  elsif not ndel and odel then
    kinds := kinds || 'added'::text;
  elsif not ndel then
    if coalesce(n->>'assignee', '') <> coalesce(o->>'assignee', '') and coalesce(n->>'assignee', '') <> '' then kinds := kinds || 'assigned'::text; end if;
    if coalesce(n->>'priority', '') <> coalesce(o->>'priority', '') then kinds := kinds || 'priority'::text; end if;
    if (coalesce((n->>'done')::boolean, false) and not coalesce((o->>'done')::boolean, false))
       or jsonb_array_length(coalesce(n->'history', '[]')) > jsonb_array_length(coalesce(o->'history', '[]')) then
      kinds := kinds || 'done'::text;          -- a repeating task moves its due date when checked off: not a "due" change
    elsif coalesce(n->>'due', '') <> coalesce(o->>'due', '') then
      kinds := kinds || 'due'::text;
    end if;
  end if;
  if cardinality(kinds) = 0 then return new; end if;
  info := jsonb_build_object('title', n->>'title', 'cat', n->>'cat', 'assignee', n->>'assignee', 'priority', n->>'priority', 'due', n->>'due',
    'list', (select l.name from public.lists l where l.id = new.list_id),
    'kind', (select l.kind from public.lists l where l.id = new.list_id),
    'actorName', (select coalesce(nullif(m.name, ''), split_part(m.email, '@', 1)) from public.list_members m where m.list_id = new.list_id and m.user_id = actor limit 1));
  insert into public.notifications (user_id, kind, list_id, item_id, actor, data)
  select m.user_id, k, new.list_id, new.id, actor, info
  from public.list_members m cross join unnest(kinds) as k
  where m.list_id = new.list_id and m.user_id <> actor;
  return new;
end $$;
drop trigger if exists li_notify on public.list_items;
create trigger li_notify after insert or update on public.list_items
  for each row execute function private.li_notify();

-- Push to the phone only for a newly shared task, or a task assigned to you.
create or replace function private.notif_push() returns trigger
  language plpgsql security definer set search_path = '' as $$
begin
  if new.kind = 'added' or (new.kind = 'assigned' and new.data->>'assignee' = new.user_id::text) then
    perform net.http_post(
      url := 'https://ngpooibvjyhxjxeqvefv.supabase.co/functions/v1/send-reminders?action=notify',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (select cron_secret from public.push_config where id = 1)),
      body := jsonb_build_object('id', new.id));
  end if;
  return new;
end $$;
drop trigger if exists notif_push on public.notifications;
create trigger notif_push after insert on public.notifications
  for each row execute function private.notif_push();
revoke all on function private.li_stamp(), private.li_notify(), private.notif_push() from public, anon, authenticated;

-- Keep 60 days of notifications.
select cron.schedule('lifetodo-notif-cleanup', '17 3 * * *', $$ delete from public.notifications where created_at < now() - interval '60 days' $$);

-- ── v1.41: finished lists, leaving a list (archive) and asking to rejoin ─────────────────────────
-- People who left a list themselves. Lets them ask to rejoin, and lets the creator add them back.
create table if not exists public.list_left (
  list_id uuid not null references public.lists on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  left_at timestamptz not null default now(),
  primary key (list_id, user_id));
alter table public.list_left enable row level security;
drop policy if exists "left read own" on public.list_left;
create policy "left read own" on public.list_left for select to authenticated
  using (user_id = (select auth.uid()) or exists (select 1 from public.lists l where l.id = list_id and l.owner_id = (select auth.uid())));

-- The creator can add back someone who left (even if they no longer share any other space).
drop policy if exists "lm join" on public.list_members;
create policy "lm join" on public.list_members for insert to authenticated with check (
  (user_id = (select auth.uid()) and (exists (select 1 from public.lists l where l.id = list_id and l.owner_id = (select auth.uid()))
     or exists (select 1 from public.list_invites i where i.list_id = list_members.list_id and i.email = public.my_email())))
  or (exists (select 1 from public.lists l where l.id = list_id and l.owner_id = (select auth.uid()))
      and (private.shares_space(user_id) or exists (select 1 from public.list_left x where x.list_id = list_members.list_id and x.user_id = list_members.user_id))));

-- Someone leaves → remember it and tell the creator (in the app only). Someone (re)joins → forget it.
create or replace function private.lm_left() returns trigger
  language plpgsql security definer set search_path = '' as $$
declare l record;
begin
  if auth.uid() is null or auth.uid() <> old.user_id then return old; end if;   -- removed by the creator: no record, no note
  select id, name, kind, owner_id into l from public.lists where id = old.list_id;
  if l.id is null then return old; end if;
  insert into public.list_left (list_id, user_id) values (old.list_id, old.user_id)
    on conflict (list_id, user_id) do update set left_at = now();
  if l.owner_id is not null and l.owner_id <> old.user_id then
    insert into public.notifications (user_id, kind, list_id, actor, data)
    values (l.owner_id, 'left', l.id, old.user_id, jsonb_build_object('list', l.name, 'kind', l.kind, 'title', l.name,
      'actorName', coalesce(nullif(old.name, ''), split_part(old.email, '@', 1))));
  end if;
  return old;
end $$;
drop trigger if exists lm_left on public.list_members;
create trigger lm_left after delete on public.list_members for each row execute function private.lm_left();
create or replace function private.lm_joined() returns trigger
  language plpgsql security definer set search_path = '' as $$
begin
  delete from public.list_left where list_id = new.list_id and user_id = new.user_id;
  return new;
end $$;
drop trigger if exists lm_joined on public.list_members;
create trigger lm_joined after insert on public.list_members for each row execute function private.lm_joined();

-- Ask the creator to be added back: only for a list you left yourself, at most once a day.
create or replace function public.request_rejoin(p_list uuid) returns text
  language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); l record; nm text;
begin
  if me is null then return 'signed out'; end if;
  if not exists (select 1 from public.list_left where list_id = p_list and user_id = me) then return 'not allowed'; end if;
  if exists (select 1 from public.list_members where list_id = p_list and user_id = me) then return 'already a member'; end if;
  select id, name, kind, owner_id into l from public.lists where id = p_list;
  if l.id is null or l.owner_id is null then return 'gone'; end if;
  if exists (select 1 from public.notifications where user_id = l.owner_id and kind = 'rejoin' and list_id = p_list and actor = me
             and created_at > now() - interval '1 day') then return 'already asked'; end if;
  select coalesce(nullif(u.raw_user_meta_data->>'name', ''), split_part(u.email, '@', 1)) into nm from auth.users u where u.id = me;
  insert into public.notifications (user_id, kind, list_id, actor, data)
  values (l.owner_id, 'rejoin', l.id, me, jsonb_build_object('list', l.name, 'kind', l.kind, 'title', l.name, 'actorName', coalesce(nm, 'Someone'),
    'email', (select email from auth.users where id = me)));
  return 'sent';
end $$;
revoke all on function public.request_rejoin(uuid) from public, anon;
grant execute on function public.request_rejoin(uuid) to authenticated;

-- Finished list: when the last open task in a shared list is checked off, tell everyone else on it.
create or replace function private.li_list_done() returns trigger
  language plpgsql security definer set search_path = '' as $$
declare actor uuid := coalesce(auth.uid(), new.updated_by); l record;
begin
  if actor is null or tg_op <> 'UPDATE' then return new; end if;
  if not (coalesce((new.data->>'done')::boolean, false) and not coalesce((old.data->>'done')::boolean, false)) then return new; end if;
  if exists (select 1 from public.list_items i where i.list_id = new.list_id and not coalesce((i.data->>'deleted')::boolean, false)
             and not coalesce((i.data->>'done')::boolean, false) and coalesce(i.data->'recur', 'null'::jsonb) = 'null'::jsonb) then return new; end if;
  select id, name, kind into l from public.lists where id = new.list_id;
  insert into public.notifications (user_id, kind, list_id, item_id, actor, data)
  select m.user_id, 'list_done', l.id, new.id, actor, jsonb_build_object('list', l.name, 'kind', l.kind, 'title', l.name,
    'actorName', (select coalesce(nullif(a.name, ''), split_part(a.email, '@', 1)) from public.list_members a where a.list_id = l.id and a.user_id = actor limit 1))
  from public.list_members m where m.list_id = new.list_id and m.user_id <> actor;
  return new;
end $$;
drop trigger if exists li_list_done on public.list_items;
create trigger li_list_done after update on public.list_items for each row execute function private.li_list_done();

-- Push also for a finished list and a rejoin request (not for "left").
create or replace function private.notif_push() returns trigger
  language plpgsql security definer set search_path = '' as $$
begin
  if new.kind in ('added', 'list_done', 'rejoin') or (new.kind = 'assigned' and new.data->>'assignee' = new.user_id::text) then
    perform net.http_post(
      url := 'https://ngpooibvjyhxjxeqvefv.supabase.co/functions/v1/send-reminders?action=notify',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (select cron_secret from public.push_config where id = 1)),
      body := jsonb_build_object('id', new.id));
  end if;
  return new;
end $$;
revoke all on function private.lm_left(), private.lm_joined(), private.li_list_done(), private.notif_push() from public, anon, authenticated;

-- ── v1.49 (migration v149_list_category_label) ─────────────────────────────
-- The owner's category name and icon on a shared list, so people who don't have that category
-- see it on the list's card in Shared (and can add it). The owner's app fills and refreshes them.
alter table public.lists add column if not exists cat_label text;
alter table public.lists add column if not exists cat_icon text;

-- ── v1.55 (migration v155_list_due) ─────────────────────────────────────────
-- A shared list's deadline. The app gives it to every open task in the list without a date.
alter table public.lists add column if not exists due date;
