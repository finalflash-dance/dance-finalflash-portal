-- =========================================================
-- 0034_claims_genre_and_number.sql
-- SPEC.md v1.57 の差分。
-- ① 空き申請の用途をジャンル練(1・2・3ジャン)とナンバー練(参加ナンバー)に限定
-- ② claims / slots に (date, room_id, timerange) の GiST 排他制約を追加
-- ③ claim_number_snapshots (3役のみ閲覧可) を新設しナンバー名を退避
-- ④ attendances.claim_id と対応 RLS (sel_att / mod_att) を追加
--
-- 0001〜0019 のみ適用済みの環境でも、0001〜0033 適用済みの環境でも
-- 何度流しても安全に適用できるように設計している。
-- =========================================================

create extension if not exists btree_gist;

-- ---------- 1. ジャンル判定ヘルパー ----------
-- 0024 未適用の環境でも動作するよう has_genre_now を再定義する。
create or replace function public.has_genre_now(p_genre smallint)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_genre = public.app_main_genre()
      or exists (
        select 1 from public.user_subgenres
        where user_id = auth.uid() and genre_id = p_genre
      )
$$;

-- 0022 (user_subgenre_periods) の有無を問わず日付時点/現在のジャンル所属を判定する。
create or replace function public.has_genre_on_or_now(
  p_user uuid,
  p_genre smallint,
  p_date date
)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_main smallint;
begin
  select main_genre_id into v_main
    from public.profiles
   where user_id = p_user;
  if v_main = p_genre then
    return true;
  end if;

  if to_regclass('public.user_subgenre_periods') is not null then
    return exists (
      select 1 from public.user_subgenre_periods
      where user_id = p_user
        and genre_id = p_genre
        and from_date <= p_date
        and (to_date is null or to_date >= p_date)
    );
  end if;

  return exists (
    select 1 from public.user_subgenres
    where user_id = p_user and genre_id = p_genre
  );
end
$$;

-- ---------- 2. claims に日付・部屋・用途・ジャンル/ナンバー列を追加 ----------
alter table public.claims
  add column if not exists date date,
  add column if not exists room_id smallint references public.rooms(id),
  add column if not exists usage_type text,
  add column if not exists genre_id smallint references public.genres(id),
  add column if not exists number_id uuid references public.numbers(id) on delete set null;

-- 既存データ(個人占有を含む)を backfill。
-- すでに genre / number が入っている再実行行はそのまま保つ。
update public.claims c
   set date = s.date,
       room_id = s.room_id,
       usage_type = coalesce(c.usage_type, 'legacy'),
       genre_id = case when c.usage_type = 'genre' then c.genre_id else null end,
       number_id = case when c.usage_type = 'number' then c.number_id else null end
  from public.slots s
 where c.slot_id = s.id
   and (
     c.date is distinct from s.date
     or c.room_id is distinct from s.room_id
     or c.usage_type is null
   );

alter table public.claims
  alter column date set not null,
  alter column room_id set not null,
  alter column usage_type set not null;

alter table public.claims
  drop constraint if exists claims_usage_type_check,
  drop constraint if exists claims_usage_target;

-- ナンバー削除時は ON DELETE SET NULL で claims.number_id が null になるため、
-- number_id NOT NULL の強制は INSERT 時のトリガと ins_claims RLS で行う。
alter table public.claims
  add constraint claims_usage_type_check
    check (usage_type in ('genre', 'number', 'legacy')),
  add constraint claims_usage_target check (
    (usage_type = 'genre' and genre_id is not null and number_id is null)
    or (usage_type = 'number' and genre_id is null)
    or (usage_type = 'legacy' and genre_id is null and number_id is null)
  );

create index if not exists claims_usage_date_idx
  on public.claims (usage_type, date);
create index if not exists claims_genre_date_idx
  on public.claims (genre_id, date)
  where genre_id is not null;
create index if not exists claims_number_date_idx
  on public.claims (number_id, date)
  where number_id is not null;

-- slot_id から date / room_id を常に同期し、新規申請の用途必須を強制する
create or replace function public.sync_claim_from_slot()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_slot public.slots%rowtype;
begin
  if tg_op = 'INSERT' then
    if new.usage_type not in ('genre', 'number') then
      raise exception 'new claims must specify usage_type genre or number';
    end if;
    if new.usage_type = 'number' and new.number_id is null then
      raise exception 'number claim requires number_id';
    end if;
  end if;

  select * into v_slot
    from public.slots
   where id = new.slot_id;
  if not found then
    raise exception 'slot % not found', new.slot_id;
  end if;

  new.date := v_slot.date;
  new.room_id := v_slot.room_id;
  return new;
end
$$;

drop trigger if exists trg_claims_sync_slot on public.claims;
create trigger trg_claims_sync_slot
  before insert or update on public.claims
  for each row execute function public.sync_claim_from_slot();

create or replace function public.sync_claims_on_slot_move()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.date is distinct from old.date
     or new.room_id is distinct from old.room_id then
    update public.claims
       set date = new.date,
           room_id = new.room_id
     where slot_id = new.id;
  end if;
  return new;
end
$$;

drop trigger if exists trg_slots_sync_claims on public.slots;
create trigger trg_slots_sync_claims
  after update of date, room_id on public.slots
  for each row execute function public.sync_claims_on_slot_move();

-- ---------- 3. 部屋×日×時間帯の GiST 排他制約 ----------
-- 旧来の slot_id 単位の排他制約を落とし、(date, room_id, timerange) 単位に張り替える。
do $$
declare
  c text;
begin
  for c in
    select conname
      from pg_constraint
     where conrelid = 'public.claims'::regclass
       and contype = 'x'
  loop
    execute format('alter table public.claims drop constraint %I', c);
  end loop;
end $$;

alter table public.claims
  add constraint claims_room_time_no_overlap
  exclude using gist (
    date with =,
    room_id with =,
    public.timerange(start_time, end_time) with &&
  );

-- slots にも同部屋・同日の時間重複排他制約を安全に追加する。
-- 既存の下書き等に重複データがある環境でもマイグレーション全体を止めない。
do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.slots'::regclass
       and conname = 'slots_room_time_no_overlap'
  ) then
    begin
      alter table public.slots
        add constraint slots_room_time_no_overlap
        exclude using gist (
          date with =,
          room_id with =,
          public.timerange(start_time, end_time) with &&
        );
    exception when exclusion_violation then
      raise notice 'slots_room_time_no_overlap skipped due to existing overlapping slots';
    end;
  end if;
end $$;

-- ---------- 4. ナンバー申請スナップショット (3役のみ閲覧可) ----------
create table if not exists public.claim_number_snapshots (
  claim_id uuid primary key references public.claims(id) on delete cascade,
  number_id uuid not null,
  number_name text not null,
  captured_at timestamptz not null default now()
);

alter table public.claim_number_snapshots enable row level security;
revoke all on public.claim_number_snapshots from public, anon;
grant select on public.claim_number_snapshots to authenticated;
grant all privileges on public.claim_number_snapshots to service_role;

drop policy if exists sel_claim_number_snapshots on public.claim_number_snapshots;
create policy sel_claim_number_snapshots on public.claim_number_snapshots
  for select to authenticated
  using (public.app_role() = 'admin');

create or replace function public.capture_claim_number_snapshot()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text;
begin
  if new.usage_type = 'number' and new.number_id is not null then
    select name into v_name
      from public.numbers
     where id = new.number_id;
    if v_name is not null then
      insert into public.claim_number_snapshots (claim_id, number_id, number_name)
      values (new.id, new.number_id, v_name)
      on conflict (claim_id) do update
        set number_id = excluded.number_id,
            number_name = excluded.number_name;
    end if;
  end if;
  return new;
end
$$;

drop trigger if exists trg_claims_capture_snapshot on public.claims;
create trigger trg_claims_capture_snapshot
  after insert on public.claims
  for each row execute function public.capture_claim_number_snapshot();

create or replace function public.sync_claim_snapshot_number_name()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.name is distinct from old.name then
    update public.claim_number_snapshots
       set number_name = new.name
     where number_id = new.id;
  end if;
  return new;
end
$$;

drop trigger if exists trg_numbers_sync_claim_snapshot on public.numbers;
create trigger trg_numbers_sync_claim_snapshot
  after update of name on public.numbers
  for each row execute function public.sync_claim_snapshot_number_name();

insert into public.claim_number_snapshots (claim_id, number_id, number_name)
select c.id, c.number_id, n.name
  from public.claims c
  join public.numbers n on n.id = c.number_id
 where c.usage_type = 'number'
   and c.number_id is not null
on conflict (claim_id) do nothing;

-- ---------- 5. claims の INSERT RLS を更新 ----------
drop policy if exists ins_claims on public.claims;
create policy ins_claims on public.claims for insert to authenticated
  with check (
    user_id = auth.uid()
    and public.app_role() <> 'ob'
    and public.app_role() is distinct from 'viewer'
    and usage_type in ('genre', 'number')
    and (
      (usage_type = 'genre'
       and number_id is null
       and genre_id is not null
       and public.has_genre_now(genre_id))
      or
      (usage_type = 'number'
       and genre_id is null
       and number_id is not null
       and public.is_number_member(number_id, auth.uid()))
    )
    and exists (
      select 1 from public.slots s
      where s.id = slot_id
        and s.published
        and s.status = 'open'
        and s.start_time <= claims.start_time
        and claims.end_time <= s.end_time
    )
  );

-- ---------- 6. attendances.claim_id と RLS (sel_att / mod_att) ----------
alter table public.attendances
  add column if not exists claim_id uuid
    references public.claims(id) on delete cascade;

do $$
declare
  c text;
begin
  for c in
    select conname
      from pg_constraint
     where conrelid = 'public.attendances'::regclass
       and contype = 'c'
       and pg_get_constraintdef(oid) ilike '%num_nonnulls%'
  loop
    execute format('alter table public.attendances drop constraint %I', c);
  end loop;
end $$;

alter table public.attendances
  drop constraint if exists attendances_target_exactly_one,
  drop constraint if exists attendances_check;

alter table public.attendances
  add constraint attendances_target_exactly_one
  check (num_nonnulls(slot_id, number_event_id, genre_practice_id, claim_id) = 1);

alter table public.attendances
  drop constraint if exists attendances_user_claim_unique;
alter table public.attendances
  add constraint attendances_user_claim_unique
  unique (user_id, claim_id);

drop policy if exists sel_att on public.attendances;
create policy sel_att on public.attendances for select to authenticated
  using (
    slot_id is not null
    or exists (
      select 1 from public.number_events e
      where e.id = number_event_id
        and (public.is_number_member(e.number_id, auth.uid())
             or public.app_role() = 'admin')
    )
    or exists (
      select 1 from public.genre_practices g
      where g.id = genre_practice_id
        and public.app_role() <> 'ob'
        and public.has_genre_on_or_now(auth.uid(), g.genre_id, g.date)
    )
    or exists (
      select 1 from public.claims c
      where c.id = claim_id
        and (
          (c.usage_type = 'genre'
           and public.app_role() <> 'ob'
           and public.has_genre_on_or_now(auth.uid(), c.genre_id, c.date))
          or
          (c.usage_type = 'number'
           and c.number_id is not null
           and (public.is_number_member(c.number_id, auth.uid())
                or public.app_role() = 'admin'))
        )
    )
  );

drop policy if exists mod_att on public.attendances;
create policy mod_att on public.attendances for all to authenticated
  using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and (
      (slot_id is not null and public.app_role() <> 'ob' and exists (
        select 1 from public.slots s
        where s.id = slot_id
          and s.published
          and s.status = 'genre'
          and public.has_genre_on_or_now(auth.uid(), s.genre_id, s.date)
          and (s.target_generations is null
               or (select generation from public.profiles p where p.user_id = auth.uid())
                  = any(s.target_generations))
      ))
      or
      (number_event_id is not null and exists (
        select 1 from public.number_events e
        where e.id = number_event_id
          and public.is_number_member(e.number_id, auth.uid())
      ))
      or
      (genre_practice_id is not null and public.app_role() <> 'ob' and exists (
        select 1 from public.genre_practices g
        where g.id = genre_practice_id
          and public.has_genre_on_or_now(auth.uid(), g.genre_id, g.date)
          and (g.target_generations is null
               or (select generation from public.profiles p where p.user_id = auth.uid())
                  = any(g.target_generations))
      ))
      or
      (claim_id is not null and exists (
        select 1 from public.claims c
        where c.id = claim_id
          and (
            (c.usage_type = 'genre'
             and public.app_role() <> 'ob'
             and public.has_genre_on_or_now(auth.uid(), c.genre_id, c.date))
            or
            (c.usage_type = 'number'
             and c.number_id is not null
             and public.is_number_member(c.number_id, auth.uid()))
          )
      ))
    )
  );
