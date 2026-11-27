// 배포 직후 한 번 호출: 예약 알림(cron)을 이 프로젝트 주소로 설정합니다. 여러 번 호출해도 결과는 같습니다.
import { json, serviceClient } from "../_shared/util.ts";

Deno.serve(async () => {
  const url = Deno.env.get("SUPABASE_URL")!;
  const anon = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  const { data, error } = await serviceClient().rpc("configure_cron", { p_url: `${url}/functions/v1`, p_key: anon });
  if (error) return json({ error: error.message }, 500);
  return json({ ok: data });
});
