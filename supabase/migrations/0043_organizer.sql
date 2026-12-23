-- =========================================================
-- 0043_organizer.sql
-- SPEC.md §3.9 / §6.1 / §6.7.1 の差分。
-- ① オーガナイザーの権限 (profiles.is_organizer)
-- ② イベントと締切を、オーガナイザーも登録・編集・削除できるようにする
-- ③ 空き申請の用途に「バトル」「セッション会」を足す
-- ④ イベントごとの出席 (circle_event_answers)
--
-- 0042 まで適用済みの環境に対して追加で流す。何度流してもよい。
-- 今あるデータは変えない (全員オーガナイザーではない状態から始まる)。
-- =========================================================

-- ---------- 1. オーガナイザーの印 ----------
-- role を増やさず別の印にする。role は1人に1つなので、折衝とオーガナイザーを
-- 兼ねる人を表せず、既にある「折衝以上」の判定にも穴が空くため。
--
-- profiles の update は display_name だけ本人に許してある (0001) ので、
-- 自分でこの印を付けることはできない。付け外しは 3役の API (service role) だけ。
alter table public.profiles
  add column if not exists is_organizer boolean not null default false;

-- OB と閲覧のみは持てない (折衝・3役と同じ。§3.1)
alter table public.profiles
  drop constraint if exists profiles_organizer_active;
alter table public.profiles
  add constraint profiles_organizer_active
  check (not is_organizer or role in ('member', 'coordinator', 'admin'));

-- 折衝・3役・オーガナイザーか。RLS から使う
create or replace function public.can_organize()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(
    (select role in ('coordinator', 'admin') or (role = 'member' and is_organizer)
       from public.profiles where user_id = auth.uid()),
    false)
$$;

-- ---------- 2. イベントと締切の登録・編集・削除 ----------
drop policy if exists ins_cevents on public.circle_events;
create policy ins_cevents on public.circle_events for insert to authenticated
  with check (public.can_organize() and created_by = auth.uid());
drop policy if exists upd_cevents on public.circle_events;
create policy upd_cevents on public.circle_events for update to authenticated
  using (public.can_organize())
  with check (public.can_organize());
drop policy if exists del_cevents on public.circle_events;
create policy del_cevents on public.circle_events for delete to authenticated
  using (public.can_organize());

drop policy if exists ins_deadlines on public.deadlines;
create policy ins_deadlines on public.deadlines for insert to authenticated
  with check (public.can_organize() and created_by = auth.uid());
drop policy if exists upd_deadlines on public.deadlines;
create policy upd_deadlines on public.deadlines for update to authenticated
  using (public.can_organize())
  with check (public.can_organize());
drop policy if exists del_deadlines on public.deadlines;
create policy del_deadlines on public.deadlines for delete to authenticated
  using (public.can_organize());

-- ---------- 3. 空き申請のバトル・セッション会 ----------
alter table public.claims
  drop constraint if exists claims_usage_type_check,
  drop constraint if exists claims_usage_target;
alter table public.claims
  add constraint claims_usage_type_check
    check (usage_type in ('genre', 'number', 'battle', 'session', 'legacy')),
  add constraint claims_usage_target check (
    (usage_type = 'genre' and genre_id is not null and number_id is null)
    or (usage_type = 'number' and genre_id is null)
    or (usage_type in ('battle', 'session', 'legacy') and genre_id is null and number_id is null)
  );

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
    if new.usage_type is null or new.usage_type not in ('genre', 'number', 'battle', 'session') then
      raise exception 'new claims must specify usage_type genre, number, battle or session';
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

drop policy if exists ins_claims on public.claims;
create policy ins_claims on public.claims for insert to authenticated
  with check (
    user_id = auth.uid()
    and public.app_role() <> 'ob'
    and public.app_role() is distinct from 'viewer'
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
      or
      (usage_type in ('battle', 'session')
       and genre_id is null
       and number_id is null
       and public.can_organize())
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

-- 取り消しは申請した本人だけ (0011)。バトル・セッション会は個人の練習ではなく
-- サークルの予定なので、申請できる人なら誰でも取り消せる
drop policy if exists del_claims on public.claims;
create policy del_claims on public.claims for delete to authenticated
  using (
    user_id = auth.uid()
    or (usage_type in ('battle', 'session') and public.can_organize())
  );

-- ---------- 4. イベントごとの出席 ----------
-- 練習の出欠 (attendances) とは分ける。遅刻・早退が無く、対象の名簿も無い
-- (OB を含めて誰でも答えられる) ため。
create table if not exists public.circle_event_answers (
  event_id uuid not null references public.circle_events(id) on delete cascade,
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  status text not null check (status in ('going', 'undecided', 'not_going')),
  updated_at timestamptz not null default now(),
  primary key (event_id, user_id)
);

create index if not exists circle_event_answers_user_idx
  on public.circle_event_answers (user_id);

alter table public.circle_event_answers enable row level security;

revoke all on public.circle_event_answers from public, anon;
grant select, insert, update on public.circle_event_answers to authenticated;
grant all privileges on public.circle_event_answers to service_role;

-- **見える・答えられるのは、自分に見えるイベントのぶんだけ。**
-- circle_events 側の RLS (sel_cevents) がそのまま効くので、OB は show_to_ob のものだけになる
drop policy if exists sel_cevent_answers on public.circle_event_answers;
create policy sel_cevent_answers on public.circle_event_answers for select to authenticated
  using (
    public.app_role() is not null
    and exists (select 1 from public.circle_events e where e.id = event_id)
  );

drop policy if exists ins_cevent_answers on public.circle_event_answers;
create policy ins_cevent_answers on public.circle_event_answers for insert to authenticated
  with check (
    user_id = auth.uid()
    and public.app_role() <> 'viewer'
    and exists (select 1 from public.circle_events e where e.id = event_id)
  );

drop policy if exists upd_cevent_answers on public.circle_event_answers;
create policy upd_cevent_answers on public.circle_event_answers for update to authenticated
  using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and public.app_role() <> 'viewer'
    and exists (select 1 from public.circle_events e where e.id = event_id)
  );

-- ---------- 5. OB・閲覧のみへの切り替え ----------
-- graduate_to_ob / make_viewer (0029) は書き換えず、role が変わったところで片付ける。
-- オーガナイザーを外し、もう見られない・答えられないこれからのイベントの出席を消す
create or replace function public.clear_organizer_on_leave()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.role in ('ob', 'viewer') and old.role is distinct from new.role then
    new.is_organizer := false;
    delete from public.circle_event_answers a
     using public.circle_events e
     where a.event_id = e.id
       and a.user_id = new.user_id
       and e.end_date >= (now() at time zone 'Asia/Tokyo')::date
       and (new.role = 'viewer' or not e.show_to_ob);
  end if;
  return new;
end
$$;

drop trigger if exists trg_profiles_clear_organizer on public.profiles;
create trigger trg_profiles_clear_organizer
  before update of role on public.profiles
  for each row execute function public.clear_organizer_on_leave();

-- ---------- 6. 使用記録にバトル・セッション会を出す ----------
create or replace function public.get_facility_usage_history(
  p_from date, p_to date, p_section text default null, p_room_id smallint default null,
  p_kind text default null, p_group text default null
) returns jsonb
language sql stable security definer set search_path = ''
as $$
  with context as (
    select public.app_role() as role, now() at time zone 'Asia/Tokyo' as local_now
  ),
  published_slots as (
    select s.id, s.date, s.room_id, s.start_time, s.end_time, s.status, s.genre_id, s.note,
      r.name as room, r.section, ctx.role, ctx.local_now,
      case when s.date = ctx.local_now::date then least(s.end_time, ctx.local_now::time)
        else s.end_time end as elapsed_end
    from public.slots s
    join public.reservations res on res.id = s.reservation_id and res.status = 'active'
    join public.rooms r on r.id = s.room_id
    cross join context ctx
    where ctx.role in ('member', 'coordinator', 'admin', 'viewer')
      and p_to between p_from and p_from + 92
      and s.published
      and s.date between p_from and least(p_to, ctx.local_now::date)
      and (s.date < ctx.local_now::date or s.start_time < ctx.local_now::time)
      and (p_section is null or p_section = r.section)
      and (p_room_id is null or p_room_id = r.id)
  ),
  usage as (
    select s.id, s.date, s.room_id, s.room, s.section, s.start_time, s.end_time,
      'official'::text as kind, g.code as group_name, null::text as applicant, s.note
    from published_slots s
    left join public.genres g on g.id = s.genre_id
    where s.status = 'genre' and s.end_time <= s.elapsed_end
    union all
    select c.id, s.date, s.room_id, s.room, s.section, c.start_time, c.end_time,
      case c.usage_type when 'genre' then 'claim_genre' when 'number' then 'claim_number'
        when 'battle' then 'claim_battle' when 'session' then 'claim_session' else 'legacy' end,
      case c.usage_type
        when 'genre' then cg.code
        when 'number' then (case when s.role = 'admin' then coalesce(snap.number_name, n.name, 'ナンバー練') else 'ナンバー練' end)
        when 'battle' then 'バトル'
        when 'session' then 'セッション会'
        else '旧申請'
      end,
      case when c.usage_type is distinct from 'number' or s.role = 'admin' then p.username end,
      case when c.usage_type is distinct from 'number' or s.role = 'admin' then c.purpose end
    from published_slots s
    join public.claims c on c.slot_id = s.id
    left join public.genres cg on cg.id = c.genre_id
    left join public.claim_number_snapshots snap on s.role = 'admin' and snap.claim_id = c.id
    left join public.numbers n on s.role = 'admin' and n.id = c.number_id
    left join public.profiles p on (c.usage_type is distinct from 'number' or s.role = 'admin') and p.user_id = c.user_id
    where c.end_time <= s.elapsed_end
  ),
  entries as (
    select *, round(extract(epoch from (end_time - start_time)) / 60)::integer as minutes,
      (p_kind is null or p_kind = kind) and
      (nullif(btrim(p_group), '') is null or strpos(lower(coalesce(group_name, '')), lower(btrim(p_group))) > 0) as matches
    from usage
  ),
  reserved as (
    select room_id, room, section,
      sum(floor(extract(epoch from (elapsed_end - start_time)) / 60))::integer as reserved_minutes
    from published_slots group by room_id, room, section
  ),
  occupied as (
    select room_id, sum(minutes)::integer as used_minutes,
      coalesce(sum(minutes) filter (where matches), 0)::integer as matching_minutes
    from entries group by room_id
  )
  select jsonb_build_object(
    'entries', coalesce((select jsonb_agg(to_jsonb(e) - 'matches' order by date desc, start_time, room_id, id)
      from entries e where matches), '[]'::jsonb),
    'rooms', coalesce((select jsonb_agg(jsonb_build_object(
      'room_id', r.room_id, 'room', r.room, 'section', r.section, 'reserved_minutes', r.reserved_minutes,
      'used_minutes', coalesce(o.used_minutes, 0), 'matching_minutes', coalesce(o.matching_minutes, 0)
      ) order by r.section, r.room)
      from reserved r left join occupied o using (room_id)), '[]'::jsonb)
  );
$$;

revoke all on function public.get_facility_usage_history(date, date, text, smallint, text, text) from public, anon;
grant execute on function public.get_facility_usage_history(date, date, text, smallint, text, text) to authenticated;

-- 列と表を足したことを API にすぐ伝える
notify pgrst, 'reload schema';
