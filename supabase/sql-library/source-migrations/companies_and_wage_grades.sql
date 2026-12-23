-- ============================================================================
-- Query Name in Supabase SQL Editor: 02_companies_and_wage_grades
-- Migration: Garment factories (companies) & 2026/2023 RMG Wage Board grades
-- ============================================================================

-- 1. Garment factories / companies
create table if not exists public.companies (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  branches text[] not null default '{}',
  min_wage_grade text not null default 'Grade 4',
  created_by uuid references public.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);

alter table public.companies
  add column if not exists created_by uuid references public.users(id) on delete set null default auth.uid();

-- 2. RMG Minimum Wage Grades (2026 Wage Board + 2023 SRO Gazette)
-- Standard 208-hour OT rule: default_ot_rate = ROUND((basic_wage / 208.0) * 2.0, 2)
create table if not exists public.grades (
  id uuid primary key default gen_random_uuid(),
  schedule_id text not null default 'rmg-2026' check (schedule_id in ('rmg-2026', 'rmg-2023')),
  grade_code text not null default 'grade-4',
  grade_name text not null,
  grade_name_bn text not null default '',
  basic_wage numeric(10, 2) not null check (basic_wage > 0),
  house_rent numeric(10, 2) not null default 0 check (house_rent >= 0),
  medical numeric(10, 2) not null default 750 check (medical >= 0),
  conveyance numeric(10, 2) not null default 450 check (conveyance >= 0),
  food numeric(10, 2) not null default 1250 check (food >= 0),
  default_ot_rate numeric(10, 2) generated always as (round((basic_wage / 208.0) * 2.0, 2)) stored,
  created_at timestamptz not null default now(),
  unique (schedule_id, grade_code)
);

-- 3. RLS Policies
alter table public.companies enable row level security;
alter table public.grades enable row level security;

drop policy if exists "Authenticated users read companies" on public.companies;
drop policy if exists "Anyone reads public or own companies" on public.companies;
create policy "Anyone reads public or own companies"
  on public.companies for select
  using (created_by is null or auth.uid() = created_by or public.is_admin());

drop policy if exists "Admins insert companies" on public.companies;
drop policy if exists "Authenticated workers or admins insert companies" on public.companies;
create policy "Authenticated workers or admins insert companies"
  on public.companies for insert
  to authenticated
  with check (public.is_admin() or auth.uid() = created_by);

drop policy if exists "Admins update companies" on public.companies;
drop policy if exists "Creators or admins update companies" on public.companies;
create policy "Creators or admins update companies"
  on public.companies for update
  using (public.is_admin() or auth.uid() = created_by)
  with check (public.is_admin() or auth.uid() = created_by);

drop policy if exists "Admins delete companies" on public.companies;
drop policy if exists "Creators or admins delete companies" on public.companies;
create policy "Creators or admins delete companies"
  on public.companies for delete
  using (public.is_admin() or auth.uid() = created_by);

drop policy if exists "Authenticated users read grades" on public.grades;
drop policy if exists "Public and authenticated read grades" on public.grades;
create policy "Public and authenticated read grades"
  on public.grades for select
  using (true);

drop policy if exists "Admins insert grades" on public.grades;
create policy "Admins insert grades"
  on public.grades for insert
  with check (public.is_admin());

drop policy if exists "Admins update grades" on public.grades;
create policy "Admins update grades"
  on public.grades for update
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "Admins delete grades" on public.grades;
create policy "Admins delete grades"
  on public.grades for delete
  using (public.is_admin());

-- 4. Seed Data: 2026 RMG Wage Board + 2023 SRO Gazette + Starter Factories
insert into public.grades (
  schedule_id, grade_code, grade_name, grade_name_bn, basic_wage, house_rent, medical, conveyance, food
)
values
  ('rmg-2026', 'grade-1', 'Grade 1 — Senior Operator / Master', 'গ্রেড ১ — সিনিয়র অপারেটর / মাস্টার', 11900, 5950, 950, 700, 2000),
  ('rmg-2026', 'grade-2', 'Grade 2 — Sewing / Knitting Operator', 'গ্রেড ২ — সুইং / নিটিং অপারেটর', 11000, 5500, 950, 650, 1900),
  ('rmg-2026', 'grade-3', 'Grade 3 — Junior Operator / Ironman', 'গ্রেড ৩ — জুনিয়র অপারেটর / আয়রনম্যান', 10500, 5250, 950, 650, 1850),
  ('rmg-2026', 'grade-4', 'Grade 4 — General Helper (2026 Minimum Floor)', 'গ্রেড ৪ — সাধারণ হেল্পার (২০২৬ ন্যূনতম মজুরি)', 9180, 4590, 900, 600, 1730),
  ('rmg-2023', 'grade-1', 'Grade 1 — Senior Master / Quality Inspector', 'গ্রেড ১ — সিনিয়র মাস্টার / কোয়ালিটি ইন্সপেক্টর', 8200, 4100, 750, 450, 1250),
  ('rmg-2023', 'grade-2', 'Grade 2 — Senior Sewing / Knitting Operator', 'গ্রেড ২ — সিনিয়র সুইং / নিটিং অপারেটর', 7750, 3875, 750, 450, 1250),
  ('rmg-2023', 'grade-3', 'Grade 3 — Junior Operator / Ironman', 'গ্রেড ৩ — জুনিয়র অপারেটর / আয়রনম্যান', 7250, 3625, 750, 450, 1250),
  ('rmg-2023', 'grade-4', 'Grade 4 — General Helper (2023 Minimum Wage)', 'গ্রেড ৪ — সাধারণ হেল্পার (২০২৩ ন্যূনতম মজুরি)', 6700, 3350, 750, 450, 1250)
on conflict (schedule_id, grade_code) do nothing;

insert into public.companies (name, branches, min_wage_grade)
select v.name, v.branches, v.min_wage_grade
from (
  values
    ('Desh Knitwear & Apparels Ltd.', array['Gazipur Unit-1', 'Ashulia Unit-2', 'Savar EPZ'], 'Grade 4'),
    ('Padma Denim & Garments Ltd.', array['Chattogram CEPZ', 'Narayanganj BSCIC'], 'Grade 4'),
    ('Jamuna Green Textile Mills', array['Bhaluka Mymensingh', 'Tongi Industrial Area'], 'Grade 3')
) as v(name, branches, min_wage_grade)
where not exists (
  select 1 from public.companies c where c.name = v.name and c.created_by is null
);
