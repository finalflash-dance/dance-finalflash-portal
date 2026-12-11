-- v1.65 (SPEC.md §6.3): ナンバーの本番の日。主催が設定する。未定なら null
-- 更新は既存の RLS mod_numbers (主催のみ) の範囲で行う。新しいポリシーは要らない
alter table public.numbers add column if not exists performance_date date;
