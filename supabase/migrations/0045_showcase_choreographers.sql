-- =========================================================
-- 0045_showcase_choreographers.sql
-- SPEC.md §3.10 / §6.3.1 / v1.97 の差分。
-- ① 部門長 (genre_leads)。ジャンルごと。3役だけが付け外しする
-- ② ジャンルショーケースの枠 (showcases) とコレオ (showcase_choreographers)
-- ③ スタ練・空き申請のジャンル練を枠に入れる (showcase_id)
-- ④ 枠に入った練習は、部門長・コレオ・3役なら誰が足したものでも直せる
-- ⑤ ほかのジャンルから入ったコレオも、その枠の練習の出欠を見られる・付けられる
--
-- 0043 まで適用済みの環境に対して追加で流す (0044 とは前後どちらでもよい)。何度流してもよい。
-- 今あるデータは変えない。枠に入れていない練習 (showcase_id が null) の決まりは今までと同じ。
-- 前のコードのままでも動くので、DB を先に流してよい。
-- =========================================================

-- ---------- 1. 表 ----------
create table if not exists public.genre_leads (
  genre_id smallint not null references public.genres(id),
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (genre_id, user_id)
);
create index if not exists genre_leads_user_idx on public.genre_leads (user_id);

create table if not exists public.showcases (
  id uuid primary key default gen_random_uuid(),
  genre_id smallint not null references public.genres(id),
  name text not null check (char_length(btrim(name)) between 1 and 40),
  performance_date date not null,
  -- 部門長が替わっても、アカウントが消えても、枠と練習は残す
  created_by uuid references public.profiles(user_id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists showcases_genre_date_idx
  on public.showcases (genre_id, performance_date);

create table if not exists public.showcase_choreographers (
  showcase_id uuid not null references public.showcases(id) on delete cascade,
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (showcase_id, user_id)
);
create index if not exists showcase_choreographers_user_idx
  on public.showcase_choreographers (user_id);

-- 枠を消しても練習は残り、枠に入っていないふつうの練習に戻る
alter table public.genre_practices
  add column if not exists showcase_id uuid references public.showcases(id) on delete set null;
create index if not exists genre_practices_showcase_idx
  on public.genre_practices (showcase_id) where showcase_id is not null;

alter table public.claims
  add column if not exists showcase_id uuid references public.showcases(id) on delete set null;
create index if not exists claims_showcase_idx
  on public.claims (showcase_id) where showcase_id is not null;
alter table public.claims drop constraint if exists claims_showcase_genre_only;
alter table public.claims
  add constraint claims_showcase_genre_only check (showcase_id is null or usage_type = 'genre');

-- ---------- 2. 判定 ----------
-- どれも security definer (表の RLS と再帰しないため)。app_role() と同じ

-- その人が現役か (OB・閲覧のみは部門長にもコレオにもなれない)
create or replace function public.is_active_user(p_user uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles
                  where user_id = p_user and role in ('member', 'coordinator', 'admin'))
$$;

-- 自分がそのジャンルの部門長か。3役はどのジャンルでも同じことができる
create or replace function public.is_genre_lead(p_genre smallint)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.app_role() = 'admin', false)
      or (public.is_active_user(auth.uid())
          and exists (select 1 from public.genre_leads
                       where genre_id = p_genre and user_id = auth.uid()))
$$;

-- 自分がその枠の部門長か (枠を直す・コレオを決める)
create or replace function public.can_manage_showcase(p_showcase uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.showcases s
                  where s.id = p_showcase and public.is_genre_lead(s.genre_id))
$$;

-- 自分がその枠の練習を足す・直す・消せるか。
-- 部門長と3役はいつでも、コレオは本番の日まで (翌日に切れる)。
-- 枠と練習のジャンルが食い違うものは通さない
create or replace function public.can_edit_showcase_practice(p_showcase uuid, p_genre smallint)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.showcases s
     where s.id = p_showcase
       and s.genre_id = p_genre
       and (
         public.is_genre_lead(s.genre_id)
         or (public.is_active_user(auth.uid())
             and s.performance_date >= (now() at time zone 'Asia/Tokyo')::date
             and exists (select 1 from public.showcase_choreographers c
                          where c.showcase_id = s.id and c.user_id = auth.uid()))
       )
  )
$$;

-- 自分がその枠のコレオか。出欠に使う (本番が過ぎても、過去の出欠は見られる)
create or replace function public.is_showcase_choreographer(p_showcase uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_active_user(auth.uid())
     and exists (select 1 from public.showcase_choreographers
                  where showcase_id = p_showcase and user_id = auth.uid())
$$;

revoke all on function public.is_active_user(uuid) from public, anon;
revoke all on function public.is_genre_lead(smallint) from public, anon;
revoke all on function public.can_manage_showcase(uuid) from public, anon;
revoke all on function public.can_edit_showcase_practice(uuid, smallint) from public, anon;
revoke all on function public.is_showcase_choreographer(uuid) from public, anon;
grant execute on function public.is_active_user(uuid) to authenticated, service_role;
grant execute on function public.is_genre_lead(smallint) to authenticated, service_role;
grant execute on function public.can_manage_showcase(uuid) to authenticated, service_role;
grant execute on function public.can_edit_showcase_practice(uuid, smallint) to authenticated, service_role;
grant execute on function public.is_showcase_choreographer(uuid) to authenticated, service_role;

-- ---------- 3. 新しい表の RLS ----------
alter table public.genre_leads enable row level security;
alter table public.showcases enable row level security;
alter table public.showcase_choreographers enable row level security;

revoke all on public.genre_leads, public.showcases, public.showcase_choreographers
  from public, anon, authenticated;
grant all privileges on public.genre_leads, public.showcases, public.showcase_choreographers
  to service_role;

-- 部門長の付け外しは 3役の API (service role) だけ。監査ログに残すため
grant select on public.genre_leads to authenticated;
drop policy if exists sel_genre_leads on public.genre_leads;
create policy sel_genre_leads on public.genre_leads for select to authenticated
  using (public.app_role() <> 'ob');

-- 枠は現役全員が見られる (スタ練と同じ。ナンバーと違って隠さない)
grant select, delete on public.showcases to authenticated;
grant insert (genre_id, name, performance_date, created_by) on public.showcases to authenticated;
-- ジャンルと作った人は、あとから変えられない
grant update (name, performance_date) on public.showcases to authenticated;
drop policy if exists sel_showcases on public.showcases;
create policy sel_showcases on public.showcases for select to authenticated
  using (public.app_role() <> 'ob');
drop policy if exists ins_showcases on public.showcases;
create policy ins_showcases on public.showcases for insert to authenticated
  with check (created_by = auth.uid() and public.is_genre_lead(genre_id));
drop policy if exists upd_showcases on public.showcases;
create policy upd_showcases on public.showcases for update to authenticated
  using (public.is_genre_lead(genre_id))
  with check (public.is_genre_lead(genre_id));
drop policy if exists del_showcases on public.showcases;
create policy del_showcases on public.showcases for delete to authenticated
  using (public.is_genre_lead(genre_id));

-- コレオを決めるのは部門長と3役だけ。コレオはコレオを足せない
grant select, delete on public.showcase_choreographers to authenticated;
grant insert (showcase_id, user_id) on public.showcase_choreographers to authenticated;
drop policy if exists sel_showcase_choreo on public.showcase_choreographers;
create policy sel_showcase_choreo on public.showcase_choreographers for select to authenticated
  using (public.app_role() <> 'ob');
drop policy if exists ins_showcase_choreo on public.showcase_choreographers;
create policy ins_showcase_choreo on public.showcase_choreographers for insert to authenticated
  with check (public.can_manage_showcase(showcase_id) and public.is_active_user(user_id));
drop policy if exists del_showcase_choreo on public.showcase_choreographers;
create policy del_showcase_choreo on public.showcase_choreographers for delete to authenticated
  using (public.can_manage_showcase(showcase_id));

-- ---------- 4. スタ練 ----------
-- 枠に入っていない練習は 0024 / 0012 のまま: 足せるのはそのジャンルの現役、直せるのは足した本人。
-- 枠に入った練習は、足した本人かどうかでなく、その枠を扱えるかで決まる
drop policy if exists ins_gpractice on public.genre_practices;
create policy ins_gpractice on public.genre_practices for insert to authenticated
  with check (
    created_by = auth.uid()
    and public.app_role() <> 'ob'
    and case when showcase_id is null
          then public.has_genre_now(genre_id)
          else public.can_edit_showcase_practice(showcase_id, genre_id) end
  );

drop policy if exists upd_gpractice on public.genre_practices;
create policy upd_gpractice on public.genre_practices for update to authenticated
  using (
    case when showcase_id is null
      then created_by = auth.uid()
      else public.can_edit_showcase_practice(showcase_id, genre_id) end
  )
  with check (
    case when showcase_id is null
      then created_by = auth.uid() and public.has_genre_now(genre_id)
      else public.can_edit_showcase_practice(showcase_id, genre_id) end
  );

drop policy if exists del_gpractice on public.genre_practices;
create policy del_gpractice on public.genre_practices for delete to authenticated
  using (
    case when showcase_id is null
      then created_by = auth.uid()
      else public.can_edit_showcase_practice(showcase_id, genre_id) end
  );

-- 人の練習を直せるようになったので、足した人の名前を書き換えられないようにする
create or replace function public.keep_genre_practice_creator()
returns trigger language plpgsql set search_path = public as $$
begin
  if auth.uid() is not null and new.created_by is distinct from old.created_by then
    raise exception 'created_by cannot be changed' using errcode = '42501';
  end if;
  return new;
end
$$;
drop trigger if exists trg_genre_practices_keep_creator on public.genre_practices;
create trigger trg_genre_practices_keep_creator
  before update of created_by on public.genre_practices
  for each row execute function public.keep_genre_practice_creator();

-- ---------- 5. 空き申請のジャンル練 ----------
-- 0043 の ins_claims / del_claims に、枠のぶんだけ足す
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
       and case when showcase_id is null
             then public.has_genre_now(genre_id)
             else public.can_edit_showcase_practice(showcase_id, genre_id) end)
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

-- 部屋を押さえたのは申請した本人なので、枠に入っていても本人はいつでも取り消せる
drop policy if exists del_claims on public.claims;
create policy del_claims on public.claims for delete to authenticated
  using (
    user_id = auth.uid()
    or (usage_type in ('battle', 'session') and public.can_organize())
    or (showcase_id is not null and public.can_edit_showcase_practice(showcase_id, genre_id))
  );

-- ---------- 6. 出欠 ----------
-- 0034 の sel_att / mod_att に、枠のコレオのぶんだけ足す。
-- ほかのジャンルから入ったコレオは、ジャンルでも対象期でも対象に入らないため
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
        and (public.has_genre_on_or_now(auth.uid(), g.genre_id, g.date)
             or public.is_showcase_choreographer(g.showcase_id))
    )
    or exists (
      select 1 from public.claims c
      where c.id = claim_id
        and (
          (c.usage_type = 'genre'
           and public.app_role() <> 'ob'
           and (public.has_genre_on_or_now(auth.uid(), c.genre_id, c.date)
                or public.is_showcase_choreographer(c.showcase_id)))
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
          and (
            public.is_showcase_choreographer(g.showcase_id)
            or (public.has_genre_on_or_now(auth.uid(), g.genre_id, g.date)
                and (g.target_generations is null
                     or (select generation from public.profiles p where p.user_id = auth.uid())
                        = any(g.target_generations)))
          )
      ))
      or
      (claim_id is not null and exists (
        select 1 from public.claims c
        where c.id = claim_id
          and (
            (c.usage_type = 'genre'
             and public.app_role() <> 'ob'
             and (public.has_genre_on_or_now(auth.uid(), c.genre_id, c.date)
                  or public.is_showcase_choreographer(c.showcase_id)))
            or
            (c.usage_type = 'number'
             and c.number_id is not null
             and public.is_number_member(c.number_id, auth.uid()))
          )
      ))
    )
  );

-- ---------- 7. OB・閲覧のみへの切り替え ----------
-- graduate_to_ob / make_viewer は書き換えず、role が変わったところで外す (0043 と同じやり方)。
-- 終わったショーケースのコレオは記録として残す
create or replace function public.clear_showcase_roles_on_leave()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.role in ('ob', 'viewer') and old.role is distinct from new.role then
    delete from public.genre_leads where user_id = new.user_id;
    delete from public.showcase_choreographers c
     using public.showcases s
     where c.showcase_id = s.id
       and c.user_id = new.user_id
       and s.performance_date >= (now() at time zone 'Asia/Tokyo')::date;
  end if;
  return new;
end
$$;

drop trigger if exists trg_profiles_clear_showcase_roles on public.profiles;
create trigger trg_profiles_clear_showcase_roles
  after update of role on public.profiles
  for each row execute function public.clear_showcase_roles_on_leave();

-- 列と表を足したことを API にすぐ伝える
notify pgrst, 'reload schema';
