-- 0032: 練習コマのメモを現役の誰でも書けるようにし、最後に書いた人と時刻を残す (SPEC.md §6.4.2 / v1.52)
--
-- 0001〜0031 と独立。何度流しても同じ結果になる (if not exists / or replace)。
-- slots への直接の update は今までどおり折衝以上だけ (mod_slots)。
-- 部員はこの関数を通して note だけを書き換える。

alter table public.slots
  add column if not exists note_updated_by uuid references public.profiles(user_id) on delete set null,
  add column if not exists note_updated_at timestamptz;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'slots_note_length_check'
  ) then
    alter table public.slots
      add constraint slots_note_length_check
      check (note is null or char_length(note) <= 1000) not valid;
  end if;
end $$;

-- 折衝・3役が slots を直接書き換えて note が変わったときも、書いた人と時刻を残す
create or replace function public.slots_note_meta()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'INSERT' then
    if new.note is not null and new.note_updated_at is null then
      new.note_updated_by := coalesce(new.note_updated_by, auth.uid());
      new.note_updated_at := now();
    end if;
  elsif new.note is distinct from old.note then
    new.note_updated_by := auth.uid();
    new.note_updated_at := now();
  end if;
  return new;
end;
$$;

drop trigger if exists trg_slots_note_meta on public.slots;
create trigger trg_slots_note_meta
  before insert or update of note on public.slots
  for each row execute function public.slots_note_meta();

-- メモを書く。現役 (部員・折衝・3役) は公開済みのコマ、折衝・3役は下書きも書ける。
-- OB/OG と閲覧ロールは書けない。同じ練習でまとめた部屋のコマに同じメモを入れる
create or replace function public.update_slot_note(p_slot_ids uuid[], p_note text)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text := public.app_role();
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_count integer;
begin
  if auth.uid() is null or v_role is null or v_role not in ('member', 'coordinator', 'admin') then
    raise exception 'メモを書く権限がありません' using errcode = '42501';
  end if;
  if v_note is not null and char_length(v_note) > 1000 then
    raise exception 'メモは1000文字までです' using errcode = '22001';
  end if;
  if p_slot_ids is null or cardinality(p_slot_ids) = 0 then
    return 0;
  end if;

  update public.slots
     set note = v_note
   where id = any(p_slot_ids)
     and (published = true or v_role in ('coordinator', 'admin'));
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.update_slot_note(uuid[], text) from public;
grant execute on function public.update_slot_note(uuid[], text) to authenticated;
