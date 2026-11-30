-- 당직변경신청서(인쇄) 설정: 부서명, 문서번호 형식, 3번째 결재자(과장) 직함·이름
create or replace function public.get_settings() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('blood_enabled', blood_on())
      || coalesce((select jsonb_object_agg(key, value) from app_settings where key like 'form\_%'), '{}'::jsonb);
$$;
grant execute on function public.get_settings() to authenticated;

create or replace function public.set_setting(p_key text, p_value text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception '관리자만 바꿀 수 있습니다'; end if;
  if p_key not in ('blood_enabled', 'form_dept', 'form_docno', 'form_page', 'form_chief_role', 'form_chief_name') then
    raise exception '바꿀 수 없는 설정입니다';
  end if;
  insert into app_settings(key, value) values (p_key, left(coalesce(p_value, ''), 200))
  on conflict (key) do update set value = excluded.value;
  perform write_log('setting', jsonb_build_object('key', p_key, 'value', p_value));
end $$;
grant execute on function public.set_setting(text, text) to authenticated;
