-- =========================================================
-- 0044_number_invites.sql
-- SPEC.md §6.3 / v1.95 の差分。ナンバーの招待リンク。
--
-- 主催だけが作れる。1つのナンバーに1本 (主キーが number_id)。作った日から7日。
-- 登録済みの人がリンクを開いて「参加する」を押すとメンバーに入る。
--
-- トークンは主催が何度でもコピーするので、そのまま持つ (0039 と同じ)。
-- 読み書きは service role だけ。anon / authenticated からは見えない。
--
-- 0043 まで適用済みの環境に対して追加で流す。何度流してもよい。
-- 今あるデータは変えない。前のコードのままでも動くので、DB を先に流してよい。
-- =========================================================
create table if not exists public.number_invites (
  number_id uuid primary key references public.numbers(id) on delete cascade,
  token text not null unique check (token ~ '^[A-Za-z0-9_-]{22}$'),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

alter table public.number_invites enable row level security;
revoke all on table public.number_invites from public, anon, authenticated;
grant select, insert, update, delete on table public.number_invites to service_role;

-- 主催で、閲覧のみ (0018) でない人か。作る・止めるの両方で使う
create or replace function public.assert_number_owner(p_number uuid, p_user uuid)
returns void
language plpgsql set search_path = ''
as $$
begin
  perform 1
    from public.numbers n
    join public.profiles p on p.user_id = n.owner_id
   where n.id = p_number and n.owner_id = p_user and p.role <> 'viewer';
  if not found then raise exception 'Number owner required' using errcode = '42501'; end if;
end;
$$;

-- 作る・作り直す。今のリンクは使えなくなる
create or replace function public.issue_number_invite(p_number uuid, p_user uuid, p_token text)
returns timestamptz
language plpgsql set search_path = ''
as $$
declare
  new_expiry timestamptz := clock_timestamp() + interval '7 days';
begin
  perform public.assert_number_owner(p_number, p_user);
  insert into public.number_invites (number_id, token, created_at, expires_at)
  values (p_number, p_token, clock_timestamp(), new_expiry)
  on conflict (number_id) do update
    set token = excluded.token, created_at = excluded.created_at, expires_at = excluded.expires_at;
  return new_expiry;
end;
$$;

-- 止める
create or replace function public.stop_number_invite(p_number uuid, p_user uuid)
returns void
language plpgsql set search_path = ''
as $$
begin
  perform public.assert_number_owner(p_number, p_user);
  delete from public.number_invites where number_id = p_number;
end;
$$;

-- 参加する。使えるリンクならナンバーの id を返し、使えなければ null。
-- 行を締めてから確かめるので、止める・作り直すと同時に押されても、止めたあとには入らない。
-- もうメンバーの人が押しても何も変えない
create or replace function public.join_number_by_invite(p_token text, p_user uuid)
returns uuid
language plpgsql set search_path = ''
as $$
declare
  target uuid;
begin
  perform 1 from public.profiles where user_id = p_user and role <> 'viewer';
  if not found then raise exception 'Cannot join' using errcode = '42501'; end if;

  select i.number_id into target
    from public.number_invites i
   where i.token = p_token and i.expires_at > clock_timestamp()
     for share;
  if target is null then return null; end if;

  insert into public.number_members (number_id, user_id) values (target, p_user)
  on conflict do nothing;
  return target;
end;
$$;

revoke all on function public.assert_number_owner(uuid, uuid) from public, anon, authenticated;
revoke all on function public.issue_number_invite(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.stop_number_invite(uuid, uuid) from public, anon, authenticated;
revoke all on function public.join_number_by_invite(text, uuid) from public, anon, authenticated;
grant execute on function public.assert_number_owner(uuid, uuid) to service_role;
grant execute on function public.issue_number_invite(uuid, uuid, text) to service_role;
grant execute on function public.stop_number_invite(uuid, uuid) to service_role;
grant execute on function public.join_number_by_invite(text, uuid) to service_role;
