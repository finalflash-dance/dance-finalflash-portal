-- SPEC.md v1.67。新メンバーの招待URL (サークル生合言葉の代わり)。
-- 1本のURLを何人でも使える。同時に受け付けるURLは1本だけ。
-- URL は3役が何度でも開いてコピーするので、トークンはそのまま持つ
-- (読み書きは service role だけ。anon / authenticated からは見えない)。
create table if not exists public.signup_invites (
  id uuid primary key default gen_random_uuid(),
  token text not null unique check (token ~ '^[A-Za-z0-9_-]{22}$'),
  created_by uuid references public.profiles(user_id) on delete set null,
  valid_days integer not null check (valid_days in (7, 14, 30)),
  expires_at timestamptz not null,
  stopped_at timestamptz,
  signup_count integer not null default 0,
  created_at timestamptz not null default now()
);

alter table public.signup_invites enable row level security;
revoke all on table public.signup_invites from public, anon, authenticated;
grant select, insert, update, delete on table public.signup_invites to service_role;

create unique index if not exists signup_invites_one_open
  on public.signup_invites ((true)) where stopped_at is null;

-- 新しいURLを作る (今のURLは止める)
create or replace function public.issue_signup_invite(
  p_token text, p_created_by uuid, p_days integer
) returns timestamptz
language plpgsql set search_path = ''
as $$
declare
  new_expiry timestamptz;
begin
  perform 1 from public.profiles where user_id = p_created_by and role = 'admin' for update;
  if not found then raise exception 'Administrator required' using errcode = '42501'; end if;

  update public.signup_invites set stopped_at = clock_timestamp() where stopped_at is null;
  new_expiry := clock_timestamp() + make_interval(days => p_days);
  insert into public.signup_invites (token, created_by, valid_days, expires_at)
  values (p_token, p_created_by, p_days, new_expiry);

  insert into public.admin_audit_logs (actor_id, action, detail)
  values (p_created_by, 'issue_signup_invite', jsonb_build_object('expires_at', new_expiry, 'days', p_days));
  return new_expiry;
end;
$$;

-- 今のURLの期限を変える (作った時から数える)
create or replace function public.set_signup_invite_days(p_created_by uuid, p_days integer)
returns timestamptz
language plpgsql set search_path = ''
as $$
declare
  new_expiry timestamptz;
begin
  perform 1 from public.profiles where user_id = p_created_by and role = 'admin';
  if not found then raise exception 'Administrator required' using errcode = '42501'; end if;

  update public.signup_invites
     set valid_days = p_days, expires_at = created_at + make_interval(days => p_days)
   where stopped_at is null
  returning expires_at into new_expiry;

  insert into public.admin_audit_logs (actor_id, action, detail)
  values (p_created_by, 'set_signup_invite_days', jsonb_build_object('expires_at', new_expiry, 'days', p_days));
  return new_expiry;
end;
$$;

-- 受付を止める
create or replace function public.stop_signup_invite(p_created_by uuid)
returns void
language plpgsql set search_path = ''
as $$
begin
  perform 1 from public.profiles where user_id = p_created_by and role = 'admin';
  if not found then raise exception 'Administrator required' using errcode = '42501'; end if;

  update public.signup_invites set stopped_at = clock_timestamp() where stopped_at is null;
  insert into public.admin_audit_logs (actor_id, action, detail)
  values (p_created_by, 'stop_signup_invite', '{}'::jsonb);
end;
$$;

-- 登録に使う。受付中で期限内のときだけ数を1つ増やし、id を返す
create or replace function public.use_signup_invite(p_token text)
returns uuid
language sql set search_path = ''
as $$
  update public.signup_invites
     set signup_count = signup_count + 1
   where token = p_token
     and stopped_at is null
     and expires_at > clock_timestamp()
  returning id;
$$;

revoke all on function public.issue_signup_invite(text, uuid, integer) from public, anon, authenticated;
revoke all on function public.set_signup_invite_days(uuid, integer) from public, anon, authenticated;
revoke all on function public.stop_signup_invite(uuid) from public, anon, authenticated;
revoke all on function public.use_signup_invite(text) from public, anon, authenticated;
grant execute on function public.issue_signup_invite(text, uuid, integer) to service_role;
grant execute on function public.set_signup_invite_days(uuid, integer) to service_role;
grant execute on function public.stop_signup_invite(uuid) to service_role;
grant execute on function public.use_signup_invite(text) to service_role;
