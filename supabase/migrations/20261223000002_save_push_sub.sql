-- 알림 등록: 같은 폰(브라우저)이 전에 다른 계정으로 등록돼 있어도 지금 로그인한 사람으로 옮겨 저장
-- (전에는 다른 사람 행이라 저장이 막히고, 폰에는 '켜짐'으로 보이는데 서버엔 등록이 없었음)
create or replace function public.save_push_sub(p_endpoint text, p_p256dh text, p_auth text, p_ua text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception '로그인이 필요합니다'; end if;
  if coalesce(p_endpoint, '') !~ '^https://' or coalesce(p_p256dh, '') = '' or coalesce(p_auth, '') = '' then
    raise exception '알림 등록 정보가 올바르지 않습니다';
  end if;
  insert into push_subs(staff_id, endpoint, p256dh, auth, user_agent)
  values (auth.uid(), p_endpoint, p_p256dh, p_auth, left(coalesce(p_ua, ''), 200))
  on conflict (endpoint) do update
    set staff_id = excluded.staff_id, p256dh = excluded.p256dh, auth = excluded.auth,
        user_agent = excluded.user_agent, created_at = now();
end $$;
revoke execute on function public.save_push_sub(text, text, text, text) from public, anon;
grant execute on function public.save_push_sub(text, text, text, text) to authenticated;
