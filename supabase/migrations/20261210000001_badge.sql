-- 앱 아이콘 숫자(배지): 마지막으로 앱을 연 뒤 받은 알림 수
alter table public.staff add column if not exists noti_seen_at timestamptz not null default now();

create or replace function public.mark_noti_seen()
returns void language sql security definer set search_path = public as $$
  update staff set noti_seen_at = now() where id = auth.uid();
$$;
grant execute on function public.mark_noti_seen() to authenticated;

create or replace function public.unread_count(p_staff uuid)
returns int language sql stable security definer set search_path = public as $$
  select count(*)::int from outbox o join staff s on s.id = o.staff_id
   where o.staff_id = p_staff and o.created_at > s.noti_seen_at;
$$;
revoke execute on function public.unread_count(uuid) from public, anon, authenticated;
