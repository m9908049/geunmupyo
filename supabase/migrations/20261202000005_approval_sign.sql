-- 결재 서명(부팀장·기사장): 앱에서 한 번 등록 → 당직변경신청서 결재란에 사용. 승인은 버튼만
create table if not exists public.approval_signs (
  staff_id uuid primary key references public.staff(id) on delete cascade,
  sign text not null,
  updated_at timestamptz not null default now()
);
alter table public.approval_signs enable row level security;
grant all on public.approval_signs to service_role;

create or replace function public.set_my_approval_sign(p_sign text)
returns void language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); role_ text;
begin
  select role into role_ from staff where id = me;
  if role_ not in ('approver1', 'approver2', 'writer') then raise exception '결재 서명은 관리자(부팀장·기사장)만 등록할 수 있습니다'; end if;
  if p_sign is null or length(p_sign) < 200 then
    delete from approval_signs where staff_id = me; return;
  end if;
  if length(p_sign) > 400000 then raise exception '서명 이미지가 너무 큽니다'; end if;
  insert into approval_signs(staff_id, sign) values (me, p_sign)
    on conflict (staff_id) do update set sign = excluded.sign, updated_at = now();
end $$;
grant execute on function public.set_my_approval_sign(text) to authenticated;

create or replace function public.get_approval_signs()
returns table(staff_id uuid, sign text) language sql stable security definer set search_path = public as $$
  select a.staff_id, a.sign from approval_signs a where is_admin() or a.staff_id = auth.uid();
$$;
grant execute on function public.get_approval_signs() to authenticated;
