-- ============================================================================
-- Query Name in Supabase SQL Editor: 01_core_auth_and_users
-- Migration: Core extensions, enums, users table, signup trigger, and RLS
-- ============================================================================

create extension if not exists "pgcrypto";

-- 1. Enumerations (idempotent)
do $$
begin
  create type public.user_role as enum ('worker', 'admin');
exception when duplicate_object then null;
end $$;

do $$
begin
  create type public.language_code as enum ('bn', 'en');
exception when duplicate_object then null;
end $$;

do $$
begin
  create type public.attendance_status as enum ('present', 'absent', 'friday_duty', 'holiday_duty');
exception when duplicate_object then null;
end $$;

do $$
begin
  create type public.leave_category as enum ('casual', 'sick', 'annual', 'maternity');
exception when duplicate_object then null;
end $$;

do $$
begin
  create type public.leave_approval_status as enum ('pending', 'approved', 'rejected');
exception when duplicate_object then null;
end $$;

-- 2. Application users table (linked to Supabase auth.users)
create table if not exists public.users (
  id uuid primary key references auth.users(id) on delete cascade,
  email text unique not null,
  role public.user_role not null default 'worker',
  language_pref public.language_code not null default 'bn',
  is_banned boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 3. Shared updated_at trigger helper
create or replace function public.handle_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists set_users_updated_at on public.users;
create trigger set_users_updated_at
  before update on public.users
  for each row execute function public.handle_updated_at();

-- 4. Admin role check helper for RLS policies
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.users
    where id = auth.uid() and role = 'admin'
  );
$$;

-- 5. Auto-provision public.users row when a new auth user signs up
create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.users (id, email, role, language_pref, is_banned)
  values (
    new.id,
    coalesce(new.email, ''),
    'worker',
    'bn',
    false
  )
  on conflict (id) do update
    set email = excluded.email;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_auth_user();

-- 6. RLS Policies for public.users
alter table public.users enable row level security;

drop policy if exists "Users view own record or admins view all" on public.users;
create policy "Users view own record or admins view all"
  on public.users for select
  using (auth.uid() = id or public.is_admin());

drop policy if exists "Users insert own record" on public.users;
create policy "Users insert own record"
  on public.users for insert
  with check (auth.uid() = id and role = 'worker' and is_banned = false);

drop policy if exists "Users update own language preference" on public.users;
create policy "Users update own language preference"
  on public.users for update
  using (auth.uid() = id or public.is_admin())
  with check (
    public.is_admin()
    or (auth.uid() = id and role = 'worker' and is_banned = false)
  );

drop policy if exists "Admins delete users" on public.users;
create policy "Admins delete users"
  on public.users for delete
  using (public.is_admin());
