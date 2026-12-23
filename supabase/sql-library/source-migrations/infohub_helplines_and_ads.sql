-- ============================================================================
-- Query Name in Supabase SQL Editor: 07_infohub_helplines_and_ads
-- Migration: Official Bangladesh RMG worker helplines & welfare notices (ads)
-- ============================================================================

-- 1. Verified Bangladesh RMG worker helplines
create table if not exists public.helplines (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  title_bn text not null default '',
  number text not null,
  category text not null default 'labor_rights',
  created_at timestamptz not null default now()
);

-- 2. Welfare / partner notices & banner placements
create table if not exists public.ads (
  id uuid primary key default gen_random_uuid(),
  title text not null default '',
  description text not null default '',
  image_url text not null default '',
  target_url text not null,
  placement text not null default 'dashboard',
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

-- 3. RLS Policies
alter table public.helplines enable row level security;
alter table public.ads enable row level security;

drop policy if exists "Authenticated users read helplines" on public.helplines;
drop policy if exists "Public read helplines" on public.helplines;
create policy "Public read helplines"
  on public.helplines for select
  using (true);

drop policy if exists "Admins insert helplines" on public.helplines;
create policy "Admins insert helplines"
  on public.helplines for insert
  with check (public.is_admin());

drop policy if exists "Admins update helplines" on public.helplines;
create policy "Admins update helplines"
  on public.helplines for update
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "Admins delete helplines" on public.helplines;
create policy "Admins delete helplines"
  on public.helplines for delete
  using (public.is_admin());

drop policy if exists "Public read active ads" on public.ads;
create policy "Public read active ads"
  on public.ads for select
  using (is_active = true or public.is_admin());

drop policy if exists "Admins insert ads" on public.ads;
create policy "Admins insert ads"
  on public.ads for insert
  with check (public.is_admin());

drop policy if exists "Admins update ads" on public.ads;
create policy "Admins update ads"
  on public.ads for update
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "Admins delete ads" on public.ads;
create policy "Admins delete ads"
  on public.ads for delete
  using (public.is_admin());

-- 4. Seed Data: Verified Helplines & Starter Welfare Notice
insert into public.helplines (title, title_bn, number, category)
select v.title, v.title_bn, v.number, v.category
from (
  values
    ('DIFE Labor Inspection & Wage Helpline', 'কলকারখানা ও প্রতিষ্ঠান পরিদর্শন অধিদপ্তর (মজুরি হেল্পলাইন)', '16357', 'wage_dispute'),
    ('Industrial Police Control Room', 'শিল্পাঞ্চল পুলিশ (Industrial Police)', '01320182000', 'safety'),
    ('Women & Children Repression Prevention', 'নারী ও শিশু নির্যাতন প্রতিরোধ হেল্পলাইন', '109', 'safety'),
    ('Bangladesh National Emergency Service', 'জাতীয় জরুরি সেবা', '999', 'emergency'),
    ('National Legal Aid Helpline', 'জাতীয় আইনগত সহায়তা হেল্পলাইন', '16430', 'legal_aid'),
    ('BLAST Worker Legal Aid Cell', 'ব্লাস্ট শ্রমিক আইনি সহায়তা সেল', '01715220220', 'legal_aid')
) as v(title, title_bn, number, category)
where not exists (
  select 1 from public.helplines h where h.number = v.number
);

insert into public.ads (title, description, image_url, target_url, placement, is_active)
select v.title, v.description, v.image_url, v.target_url, v.placement, v.is_active
from (
  values
    (
      'bKash Worker Salary Protection & Savings',
      'Zero-fee cash-out tips and monthly DPS savings guide for RMG workers.',
      '',
      '/info',
      'dashboard',
      true
    )
) as v(title, description, image_url, target_url, placement, is_active)
where not exists (
  select 1 from public.ads a where a.title = v.title
);

-- 5. Public Storage Bucket for welfare / notice banner images
insert into storage.buckets (id, name, public)
values ('ads', 'ads', true)
on conflict (id) do nothing;

drop policy if exists "Public read ads images" on storage.objects;
create policy "Public read ads images"
  on storage.objects for select
  using (bucket_id = 'ads');

drop policy if exists "Admins upload or delete ads images" on storage.objects;
create policy "Admins upload or delete ads images"
  on storage.objects for all
  using (bucket_id = 'ads' and public.is_admin())
  with check (bucket_id = 'ads' and public.is_admin());
