-- ============================================================================
-- Query Name in Supabase SQL Editor: 05_leaves_and_notifications
-- Migration: Leave tracking (Casual, Sick, Annual, Maternity) & notifications
-- ============================================================================

-- 1. Leave applications & self-tracked approval log
create table if not exists public.leaves (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  leave_type public.leave_category not null,
  start_date date not null,
  end_date date not null,
  status public.leave_approval_status not null default 'pending',
  reason text not null default '',
  created_at timestamptz not null default now(),
  check (end_date >= start_date)
);

-- 2. Worker reminders & global broadcast notifications
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.users(id) on delete cascade,
  title text not null,
  title_bn text,
  message text not null,
  message_bn text,
  type text not null default 'general' check (type in ('general', 'ot', 'salary', 'attendance', 'holiday')),
  is_read boolean not null default false,
  is_global boolean not null default false,
  created_at timestamptz not null default now()
);

-- 3. Indexes
create index if not exists idx_leaves_user_status on public.leaves(user_id, status);
create index if not exists idx_notifications_user_created on public.notifications(user_id, created_at desc);

-- 4. RLS Policies
alter table public.leaves enable row level security;
alter table public.notifications enable row level security;

drop policy if exists "Workers read own leaves or admins read all" on public.leaves;
create policy "Workers read own leaves or admins read all"
  on public.leaves for select
  using (auth.uid() = user_id or public.is_admin());

drop policy if exists "Workers submit own leave requests" on public.leaves;
create policy "Workers submit own leave requests"
  on public.leaves for insert
  with check ((auth.uid() = user_id and status = 'pending') or public.is_admin());

drop policy if exists "Workers update own pending leaves or admins review" on public.leaves;
drop policy if exists "Workers update own leaves or admins review" on public.leaves;
create policy "Workers update own leaves or admins review"
  on public.leaves for update
  using (auth.uid() = user_id or public.is_admin())
  with check (auth.uid() = user_id or public.is_admin());

drop policy if exists "Workers delete own leaves or admins delete" on public.leaves;
create policy "Workers delete own leaves or admins delete"
  on public.leaves for delete
  using (auth.uid() = user_id or public.is_admin());

drop policy if exists "Workers read own and global notifications" on public.notifications;
create policy "Workers read own and global notifications"
  on public.notifications for select
  using (auth.uid() = user_id or is_global = true or public.is_admin());

drop policy if exists "Workers insert own or admins broadcast global" on public.notifications;
create policy "Workers insert own or admins broadcast global"
  on public.notifications for insert
  with check ((auth.uid() = user_id and is_global = false) or public.is_admin());

drop policy if exists "Workers update own or admins update all notifications" on public.notifications;
create policy "Workers update own or admins update all notifications"
  on public.notifications for update
  using (auth.uid() = user_id or public.is_admin())
  with check (auth.uid() = user_id or public.is_admin());

drop policy if exists "Workers delete own or admins delete notifications" on public.notifications;
create policy "Workers delete own or admins delete notifications"
  on public.notifications for delete
  using (auth.uid() = user_id or public.is_admin());
