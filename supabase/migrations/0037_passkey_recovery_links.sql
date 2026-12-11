-- SPEC.md v1.62。パスキー再登録リンク。URL の生トークンは保存しない。
create table if not exists public.passkey_recovery_links (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  created_by uuid references public.profiles(user_id) on delete set null,
  expires_at timestamptz not null,
  used_at timestamptz,
  revoke_existing boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.passkey_recovery_links enable row level security;
revoke all on table public.passkey_recovery_links from public, anon, authenticated;
grant select, insert, update, delete on table public.passkey_recovery_links to service_role;

create unique index if not exists passkey_recovery_one_unused
  on public.passkey_recovery_links (user_id) where used_at is null;

create or replace function public.issue_passkey_recovery_link(
  p_user_id uuid, p_token_hash text, p_created_by uuid, p_revoke_existing boolean
) returns timestamptz
language plpgsql set search_path = ''
as $$
declare
  new_expiry timestamptz;
begin
  -- 発行をユーザー単位で直列化する。監査ログも同じトランザクションに入れる。
  perform 1 from public.profiles where user_id = p_user_id for update;
  if not found then return null; end if;

  perform 1 from public.profiles where user_id = p_created_by and role = 'admin';
  if not found then raise exception 'Administrator required' using errcode = '42501'; end if;

  delete from public.passkey_recovery_links where user_id = p_user_id and used_at is null;

  new_expiry := clock_timestamp() + interval '24 hours';
  insert into public.passkey_recovery_links (user_id, token_hash, created_by, expires_at, revoke_existing)
  values (p_user_id, p_token_hash, p_created_by, new_expiry, p_revoke_existing);

  insert into public.admin_audit_logs (actor_id, target_user_id, action, detail)
  values (p_created_by, p_user_id, 'issue_passkey_recovery_link',
    jsonb_build_object('expires_at', new_expiry, 'revoke_existing', p_revoke_existing));
  return new_expiry;
end;
$$;

create or replace function public.consume_passkey_recovery_link(p_token_hash text)
returns uuid
language sql set search_path = ''
as $$
  update public.passkey_recovery_links
    set used_at = clock_timestamp()
   where token_hash = p_token_hash
     and used_at is null
     and expires_at > clock_timestamp()
  returning user_id;
$$;

revoke all on function public.issue_passkey_recovery_link(uuid, text, uuid, boolean) from public, anon, authenticated;
revoke all on function public.consume_passkey_recovery_link(text) from public, anon, authenticated;
grant execute on function public.issue_passkey_recovery_link(uuid, text, uuid, boolean) to service_role;
grant execute on function public.consume_passkey_recovery_link(text) to service_role;
