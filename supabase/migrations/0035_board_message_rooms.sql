-- SPEC.md v1.59 / §6.1.3。練習場所の連絡に任意の部屋タグを付ける。
alter table public.board_messages
  add column if not exists room_id smallint references public.rooms(id) on delete set null;

alter table public.board_messages
  drop constraint if exists board_messages_room_scope;

alter table public.board_messages
  add constraint board_messages_room_scope check (room_id is null or scope = 'room');

create index if not exists board_messages_tagged_history_idx
  on public.board_messages (created_at desc, id desc) where room_id is not null;

create index if not exists board_messages_room_history_idx
  on public.board_messages (room_id, created_at desc, id desc) where room_id is not null;

-- 0031 の開閉記録と部屋付き連絡を同じ時刻順で取得する。元テーブルの RLS を使う。
create or replace view public.room_key_history with (security_invoker = true) as
  select 'status-' || l.id as id, l.room_id, l.created_at, l.is_unlocked,
    p.username, null::text as body
  from public.room_status_logs l
  left join public.profiles p on p.user_id = l.user_id
  union all
  select 'message-' || m.id, m.room_id, m.created_at, null::boolean, p.username, m.body
  from public.board_messages m
  left join public.profiles p on p.user_id = m.user_id
  where m.scope = 'room' and m.room_id is not null;

revoke all on public.room_key_history from anon, public;
grant select on public.room_key_history to authenticated;
