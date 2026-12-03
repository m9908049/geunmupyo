-- 내 서명: 모든 직원이 관리 탭에서 한 번 등록 → 근무변경 신청·동의 때 자동으로 붙음 (관리자는 결재란에도 사용)
create or replace function public.set_my_approval_sign(p_sign text)
returns void language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if not exists (select 1 from staff where id = me and active) then raise exception '등록된 직원만 서명을 저장할 수 있습니다'; end if;
  if p_sign is null or length(p_sign) < 200 then
    delete from approval_signs where staff_id = me; return;
  end if;
  if length(p_sign) > 400000 then raise exception '서명 이미지가 너무 큽니다'; end if;
  if p_sign not like 'data:image/png;base64,%' then raise exception '서명 형식이 올바르지 않습니다'; end if;
  insert into approval_signs(staff_id, sign) values (me, p_sign)
    on conflict (staff_id) do update set sign = excluded.sign, updated_at = now();
end $$;
grant execute on function public.set_my_approval_sign(text) to authenticated;

create or replace function public.get_my_sign()
returns text language sql stable security definer set search_path = public as $$
  select sign from approval_signs where staff_id = auth.uid();
$$;
grant execute on function public.get_my_sign() to authenticated;
