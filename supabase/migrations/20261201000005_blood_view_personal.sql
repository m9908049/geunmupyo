-- 병동채혈 보기·알림을 직원 각자 끄고 켬 (전체 설정과 별도)
alter table public.staff add column if not exists blood_view boolean not null default true;

create or replace function public.set_my_blood_view(p_on boolean)
returns void language sql security definer set search_path = public as $$
  update staff set blood_view = p_on where id = auth.uid();
$$;
revoke all on function public.set_my_blood_view(boolean) from public, anon;
grant execute on function public.set_my_blood_view(boolean) to authenticated;

-- 병동채혈을 끈 사람에게는 '채혈' 알림을 보내지 않음
create or replace function public.outbox_blood_filter() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.title like '%채혈%' and exists (select 1 from staff where id = new.staff_id and not blood_view) then
    return null;
  end if;
  return new;
end $$;
drop trigger if exists outbox_blood_filter on public.outbox;
create trigger outbox_blood_filter before insert on public.outbox
  for each row execute function public.outbox_blood_filter();
