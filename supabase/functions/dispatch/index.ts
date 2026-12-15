// 대기 중인 알림(outbox)을 웹 푸시로 보냅니다. GET 요청이면 VAPID 공개키를 돌려줍니다.
import webpush from "npm:web-push@3.6.7";
import { cors, json, serviceClient } from "../_shared/util.ts";

// 알림을 누르면 목적에 맞는 탭으로: 승인할 일 → 관리, 채혈 → 전체 근무, 근무변경 → 근무변경, 휴가 → 휴가·일정, 내일 근무 → 내 근무
function routeFor(title: string, url: string | null): string {
  if (url && url.includes("#")) return url;
  const t = title || "";
  if (/승인 요청|취소 요청|대체자|지정해/.test(t)) return "./#admin";
  if (/채혈/.test(t)) return "./#all";
  if (/사인|근무변경|상대방/.test(t)) return "./#swap";
  if (/휴가|일정/.test(t)) return "./#leave";
  if (/근무표/.test(t)) return "./#all";
  return "./#home";
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const pub = Deno.env.get("VAPID_PUBLIC_KEY") ?? "";
  const priv = Deno.env.get("VAPID_PRIVATE_KEY") ?? "";
  if (req.method === "GET") return json({ publicKey: pub });
  if (!pub || !priv) return json({ error: "VAPID keys not set" }, 500);

  webpush.setVapidDetails(Deno.env.get("VAPID_SUBJECT") ?? "mailto:geunmupyo@example.com", pub, priv);
  const sb = serviceClient();

  // 다른 기기에서 이미 확인한 알림: 이 사람의 다른 기기 아이콘 숫자·남은 알림 지우기 (아이폰은 소리 없는 푸시를 허용하지 않아 제외)
  const cleared = await sendClears(sb);
  const { data: pending } = await sb.from("outbox").select("id").is("sent_at", null).order("id").limit(200);
  if (!pending?.length) return json({ sent: 0, cleared });
  // 동시에 두 번 보내지 않도록 먼저 '보냄' 표시를 차지합니다.
  const { data: rows, error } = await sb.from("outbox")
    .update({ sent_at: new Date().toISOString() })
    .in("id", pending.map((r) => r.id))
    .is("sent_at", null)
    .select("*");
  if (error) return json({ error: error.message }, 500);

  let sent = 0;
  for (const row of rows ?? []) {
    const { data: subs } = await sb.from("push_subs").select("*").eq("staff_id", row.staff_id);
    // 앱 아이콘 숫자: 마지막으로 앱을 연 뒤 받은 알림 수
    const { data: badge } = await sb.rpc("unread_count", { p_staff: row.staff_id });
    const results: string[] = [];
    for (const s of subs ?? []) {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          // 잠금화면에 이름·날짜가 보이지 않게: 제목(종류)만, 내용은 앱 [내 근무 › 최근 알림]에서
          JSON.stringify({ title: row.title, body: "앱을 열어 확인하세요 (내 근무 › 최근 알림)", url: routeFor(row.title, row.url), tag: `n${row.id}`, badge: Number(badge) || 1 }),
          { TTL: 60 * 60 * 24, urgency: "high" },
        );
        results.push("ok");
        sent++;
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) {
          await sb.from("push_subs").delete().eq("id", s.id);
          results.push("expired");
        } else {
          results.push(`err ${code ?? ""} ${(e as Error).message ?? ""}`.slice(0, 120));
        }
      }
    }
    await sb.from("outbox").update({ result: results.length ? results.join("; ") : "no-subscription" }).eq("id", row.id);
  }
  return json({ processed: rows?.length ?? 0, sent, cleared });
});

// deno-lint-ignore no-explicit-any
async function sendClears(sb: any): Promise<number> {
  const { data: pend } = await sb.from("push_clear").select("id").is("sent_at", null).order("id").limit(200);
  if (!pend?.length) return 0;
  const { data: rows } = await sb.from("push_clear").update({ sent_at: new Date().toISOString() })
    .in("id", pend.map((r: { id: number }) => r.id)).is("sent_at", null).select("*");
  let n = 0;
  const done = new Set<string>();
  for (const row of rows ?? []) {
    if (done.has(row.staff_id)) { await sb.from("push_clear").update({ result: "dup" }).eq("id", row.id); continue; }
    done.add(row.staff_id);
    const { data: subs } = await sb.from("push_subs").select("*").eq("staff_id", row.staff_id);
    const res: string[] = [];
    for (const s of subs ?? []) {
      if (String(s.endpoint).includes("push.apple.com")) continue;
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          JSON.stringify({ clear: true }), { TTL: 60 * 60 * 12, urgency: "normal" });
        res.push("ok"); n++;
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) { await sb.from("push_subs").delete().eq("id", s.id); res.push("expired"); }
        else res.push(`err ${code ?? ""}`);
      }
    }
    await sb.from("push_clear").update({ result: res.join("; ") || "none" }).eq("id", row.id);
  }
  return n;
}
