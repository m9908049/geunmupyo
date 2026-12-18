-- 같은 근무가 여러 번 바뀌어 원래 근무자에게 되돌아오면 '변경' 표시를 지움 (기록은 근무변경 목록에 모두 남음)
create or replace function public.trg_shift_back_to_original()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.original_staff_id is not null and new.original_staff_id = new.staff_id then
    new.original_staff_id := null;
  end if;
  return new;
end $$;
drop trigger if exists shift_back_to_original on public.shifts;
create trigger shift_back_to_original before insert or update of staff_id, original_staff_id on public.shifts
  for each row execute function public.trg_shift_back_to_original();
