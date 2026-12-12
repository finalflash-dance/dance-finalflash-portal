-- =========================================================
-- 0040_reservation_sheets.sql
-- SPEC.md v1.70 の差分。施設の予約表の画像 (§6.11 / §5.3)。
--
-- 施設を開け閉めするときに職員へ見せる予約表 (施設の予約一覧のスクショ) を
-- 月ごとに置き、コマの窓から全画面で出す。画像は Storage の非公開の入れ物、
-- 表には「どの月の・どの所在の画像か」だけを持つ。
--
-- 0001〜0039 適用済みの環境に対して追加で流す。
-- =========================================================

create table if not exists public.reservation_sheets (
  id uuid primary key default gen_random_uuid(),
  -- 月の1日
  month date not null check (extract(day from month) = 1),
  -- 写っている所在 (rooms.section)。学内の一覧は1枚に複数の所在が写るので配列
  sections text[] not null check (cardinality(sections) >= 1),
  -- Storage の reservation-sheets の中のパス ({月の1日}/{uuid}.jpg)
  path text not null unique check (char_length(path) between 1 and 200),
  caption text not null default '' check (char_length(caption) <= 60),
  sort_order integer not null default 0,
  width integer check (width is null or width > 0),
  height integer check (height is null or height > 0),
  uploaded_by uuid references public.profiles(user_id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists reservation_sheets_month
  on public.reservation_sheets (month, sort_order, created_at);

alter table public.reservation_sheets enable row level security;

-- 見るのはプロフィールのある人なら誰でも (鍵を開けた人が職員に見せる)
drop policy if exists sel_reservation_sheets on public.reservation_sheets;
create policy sel_reservation_sheets on public.reservation_sheets
  for select using (public.app_role() is not null);

-- 置く・並べ替える・消すのは折衝・3役
drop policy if exists mod_reservation_sheets on public.reservation_sheets;
create policy mod_reservation_sheets on public.reservation_sheets
  for all using (public.is_coordinator_or_above())
  with check (public.is_coordinator_or_above());

-- ---------- Storage (§5.3) ----------
-- 非公開。1枚5MBまで (画面で長辺1600pxの JPEG に縮めてから送るので、ふだんは300KB前後)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'reservation-sheets', 'reservation-sheets', false, 5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists reservation_sheets_read on storage.objects;
create policy reservation_sheets_read on storage.objects
  for select to authenticated
  using (bucket_id = 'reservation-sheets' and public.app_role() is not null);

drop policy if exists reservation_sheets_insert on storage.objects;
create policy reservation_sheets_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'reservation-sheets' and public.is_coordinator_or_above());

drop policy if exists reservation_sheets_delete on storage.objects;
create policy reservation_sheets_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'reservation-sheets' and public.is_coordinator_or_above());
