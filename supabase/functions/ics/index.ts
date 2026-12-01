// 캘린더 구독(ICS). ?t=토큰 (전체)  /  ?t=토큰&emp=사번 (본인 근무만, 전날 09시 알림 포함)
import { serviceClient } from "../_shared/util.ts";

const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) => `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}`;
const utc = (d: Date) => `${ymd(d)}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}00Z`;
const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");

// KST 날짜+시각 → UTC Date
function kst(dateStr: string, time = "00:00") {
  const [y, m, d] = dateStr.split("-").map(Number);
  const [hh, mm] = time.split(":").map(Number);
  return new Date(Date.UTC(y, m - 1, d, hh - 9, mm));
}

Deno.serve(async (req) => {
  const u = new URL(req.url);
  const sb = serviceClient();
  const { data: tok } = await sb.from("app_settings").select("value").eq("key", "ics_token").maybeSingle();
  if (!tok || u.searchParams.get("t") !== tok.value) return new Response("forbidden", { status: 403 });

  const emp = u.searchParams.get("emp");
  const from = new Date(Date.now() - 60 * 864e5).toISOString().slice(0, 10);
  const to = new Date(Date.now() + 120 * 864e5).toISOString().slice(0, 10);

  const { data: staff } = await sb.from("staff").select("id,name,emp_no,blood_view");
  const { data: types } = await sb.from("shift_types").select("*");
  const names = new Map((staff ?? []).map((s) => [s.id, s.name]));
  const tmap = new Map((types ?? []).map((t) => [t.name, t]));
  const meId = emp ? (staff ?? []).find((s) => s.emp_no === emp)?.id : null;
  if (emp && !meId) return new Response("not found", { status: 404 });

  let sq = sb.from("shifts").select("*").gte("work_date", from).lte("work_date", to);
  let lq = sb.from("leaves").select("*").gte("leave_date", from).lte("leave_date", to);
  if (meId) { sq = sq.eq("staff_id", meId); lq = lq.eq("staff_id", meId); }
  const [{ data: shiftsAll }, { data: leaves }] = await Promise.all([sq, lq]);
  const { data: bl } = await sb.from("app_settings").select("value").eq("key", "blood_enabled").maybeSingle();
  const meBlood = meId ? (staff ?? []).find((s) => s.id === meId)?.blood_view !== false : true;
  const bloodOn = (bl?.value ?? "true") === "true" && meBlood;  // 전체 설정 + 본인 설정
  const shifts = (shiftsAll ?? []).filter((s) => bloodOn || !tmap.get(s.shift_type)?.is_blood);

  const now = utc(new Date());
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//geunmupyo//KO", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    `X-WR-CALNAME:${meId ? "KU LabDuty 내 근무" : "KU LabDuty 근무표"}`, "X-WR-TIMEZONE:Asia/Seoul", "REFRESH-INTERVAL;VALUE=DURATION:PT1H",
  ];
  for (const s of shifts ?? []) {
    const t = tmap.get(s.shift_type);
    const dow = new Date(`${s.work_date}T00:00:00Z`).getUTCDay();
    const wk = (dow === 0 || dow === 6) && t?.weekend_start_time;
    const start = kst(s.work_date, ((wk ? t.weekend_start_time : t?.start_time) ?? "08:00").slice(0, 5));
    const end = new Date(start.getTime() + Number((wk ? t.weekend_hours : null) ?? t?.hours ?? 8) * 3600e3);
    const title = meId ? `${s.shift_type} 근무` : `${s.shift_type} ${names.get(s.staff_id) ?? ""}`;
    lines.push("BEGIN:VEVENT", `UID:shift-${s.id}-${s.staff_id}@geunmupyo`, `DTSTAMP:${now}`,
      `DTSTART:${utc(start)}`, `DTEND:${utc(end)}`, `SUMMARY:${esc(title)}`);
    if (meId) {
      lines.push("BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${esc(title)}`,
        `TRIGGER;VALUE=DATE-TIME:${utc(new Date(kst(s.work_date, "09:00").getTime() - 864e5))}`,
        "END:VALARM");
    }
    lines.push("END:VEVENT");
  }
  for (const l of leaves ?? []) {
    const d = kst(l.leave_date, "09:00");
    const next = new Date(d.getTime() + 864e5);
    const title = meId ? `휴가(${l.kind})` : `휴가 ${names.get(l.staff_id) ?? ""}(${l.kind})`;
    lines.push("BEGIN:VEVENT", `UID:leave-${l.id}@geunmupyo`, `DTSTAMP:${now}`,
      `DTSTART;VALUE=DATE:${ymd(d)}`, `DTEND;VALUE=DATE:${ymd(next)}`, `SUMMARY:${esc(title)}`, "TRANSP:TRANSPARENT", "END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return new Response(lines.join("\r\n") + "\r\n", {
    headers: { "Content-Type": "text/calendar; charset=utf-8", "Cache-Control": "no-cache" },
  });
});
