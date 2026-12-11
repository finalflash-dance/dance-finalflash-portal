-- 0033: 3役(admin)が参加外のナンバー一覧・詳細・日程・出欠表も閲覧できるようにする (SPEC.md §5.2 / §6.3 / v1.56)
--
-- 何度流しても同じ結果になる (drop policy if exists / create policy)。
-- 編集・削除は従来どおり主催のみ (admin は閲覧専用)。

drop policy if exists sel_numbers on public.numbers;
create policy sel_numbers on public.numbers for select to authenticated
  using (
    public.is_number_member(id, auth.uid())
    or public.app_role() = 'admin'
  );

drop policy if exists sel_nmembers on public.number_members;
create policy sel_nmembers on public.number_members for select to authenticated
  using (
    public.is_number_member(number_id, auth.uid())
    or public.app_role() = 'admin'
  );

drop policy if exists sel_nevents on public.number_events;
create policy sel_nevents on public.number_events for select to authenticated
  using (
    public.is_number_member(number_id, auth.uid())
    or public.app_role() = 'admin'
  );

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
        and (g.genre_id = public.app_main_genre()
             or g.genre_id in (select genre_id from public.user_subgenres s
                               where s.user_id = auth.uid()))
    )
  );
