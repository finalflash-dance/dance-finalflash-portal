-- =========================================================
-- 0041_reservation_sheet_dates.sql
-- SPEC.md v1.72 の差分。施設の予約表を予定の日に紐づける (§6.11)。
--
-- 学内の予約一覧は1か月が何枚にも分かれるので、1枚ごとに
-- 「写っている日 (から・まで)」を持たせ、コマの窓ではその日が入る画像だけを出す。
-- どちらも空なら、これまでどおりその月のどの日にも出す。
--
-- 0040 適用済みの環境に対して追加で流す。
-- =========================================================

alter table public.reservation_sheets
  add column if not exists date_from date,
  add column if not exists date_to date;

alter table public.reservation_sheets
  drop constraint if exists reservation_sheets_dates_check;

alter table public.reservation_sheets
  add constraint reservation_sheets_dates_check check (
    (date_from is null or date_trunc('month', date_from)::date = month)
    and (date_to is null or date_trunc('month', date_to)::date = month)
    and (date_from is null or date_to is null or date_from <= date_to)
  );
