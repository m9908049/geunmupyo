-- 병동채혈은 근무변경 대상이 아님 (휴가·순번으로 자동 대체)
create or replace function public.trg_swap_no_blood()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.source is null and (
     exists (select 1 from shift_types t where t.name = new.give_type and t.is_blood)
     or exists (select 1 from shift_types t where t.name = new.take_type and t.is_blood)) then
    raise exception '병동채혈은 근무변경할 수 없습니다 (휴가를 등록하면 다음 순번이 자동으로 대체합니다)';
  end if;
  return new;
end $$;
drop trigger if exists swap_no_blood on public.swap_requests;
create trigger swap_no_blood before insert on public.swap_requests
  for each row execute function public.trg_swap_no_blood();
