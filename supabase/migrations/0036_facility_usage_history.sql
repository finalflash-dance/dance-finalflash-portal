-- SPEC.md v1.60。公開済みの枠から施設利用履歴を集計する。
create index if not exists claims_slot_history_idx on public.claims (slot_id, start_time);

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
      case c.usage_type when 'genre' then 'claim_genre' when 'number' then 'claim_number' else 'legacy' end,
      case c.usage_type
        when 'genre' then cg.code
        when 'number' then (case when s.role = 'admin' then coalesce(snap.number_name, n.name, 'ナンバー練') else 'ナンバー練' end)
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
