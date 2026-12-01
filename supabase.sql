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
