-- 서버 사용량은 관리자(부팀장)만
create or replace function public.admin_db_usage()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not exists (select 1 from staff where id = auth.uid() and role = 'approver1') then
    raise exception '관리자(부팀장)만 볼 수 있습니다';
  end if;
  return jsonb_build_object(
    'db_bytes', pg_database_size(current_database()),
    'tables', (select coalesce(jsonb_agg(jsonb_build_object('name', relname, 'bytes', b, 'rows', n) order by b desc), '[]'::jsonb)
                 from (select c.relname, pg_total_relation_size(c.oid) b, c.reltuples::bigint n
                         from pg_class c join pg_namespace s on s.oid = c.relnamespace
                        where s.nspname = 'public' and c.relkind = 'r'
                        order by pg_total_relation_size(c.oid) desc limit 8) t));
end $$;
