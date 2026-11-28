// 직원 계정 관리: 초기 관리자 설정, 직원 추가, PIN 초기화
import { callerStaff, cors, empEmail, json, serviceClient } from "../_shared/util.ts";

const PIN_RE = /^\d{6}$/;
const ADMIN_ROLES = ["writer", "approver1", "approver2"];
const EMP_RE = /^[A-Za-z0-9_-]{1,20}$/;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const sb = serviceClient();
  const body = req.method === "POST" ? await req.json().catch(() => ({})) : {};
  const action = body.action ?? "status";

  const { count } = await sb.from("staff").select("id", { count: "exact", head: true });

  if (action === "status") return json({ needsBootstrap: (count ?? 0) === 0 });

  async function createUser(emp: string, name: string, pin: string, role: string, bloodOrder: number | null, initialPin = false) {
    if (!EMP_RE.test(emp ?? "")) throw new Error("사번은 영문/숫자로 입력하세요");
    if (!name?.trim()) throw new Error("이름을 입력하세요");
    if (initialPin ? !/^[A-Za-z0-9]{6}$/.test(pin ?? "") : !PIN_RE.test(pin ?? "")) throw new Error("PIN은 숫자 6자리입니다");
    const { data, error } = await sb.auth.admin.createUser({
      email: empEmail(emp), password: pin, email_confirm: true, user_metadata: { emp_no: emp, name },
    });
    if (error) throw new Error(error.message.includes("already") ? "이미 등록된 사번입니다" : error.message);
    const { error: e2 } = await sb.from("staff").insert({
      id: data.user.id, emp_no: emp, name: name.trim(), role, blood_order: bloodOrder,
    });
    if (e2) {
      await sb.auth.admin.deleteUser(data.user.id);
      throw new Error(e2.message);
    }
    return data.user.id;
  }

  // 기존 근무표 프로그램 데이터 가져오기
  // body: { pin, staff:[{emp_no,name,active}], shifts:[{date,code,emp_no}], queues:[{date,list:[emp_no]}], from, to }
  async function importData(b: any) {
    // pin_from_emp: 처음 PIN = 사번 앞에 0을 붙여 6자리 (예: 01580 → 001580, 09A06 → 009A06)
    const pinOf = (emp: string) => b.pin_from_emp ? String(emp).toUpperCase().padStart(6, "0") : b.pin;
    if (!b.pin_from_emp && !PIN_RE.test(b.pin ?? "")) throw new Error("처음 PIN은 숫자 6자리입니다");
    const { data: existing } = await sb.from("staff").select("id,emp_no,name");
    const byEmp = new Map((existing ?? []).map((s) => [s.emp_no, s.id]));
    let created = 0;
    const failed: string[] = [];
    for (const st of b.staff ?? []) {
      if (byEmp.has(st.emp_no)) continue;
      try {
        const id = await createUser(st.emp_no, st.name, pinOf(st.emp_no), "staff", null, true);
        await sb.from("staff").update({ must_change_pin: true, active: st.active !== false }).eq("id", id);
        byEmp.set(st.emp_no, id);
        created++;
      } catch (e) {
        failed.push(`${st.name}(${st.emp_no}): ${(e as Error).message}`);
      }
    }
    const { data: types } = await sb.from("shift_types").select("name");
    const typeSet = new Set((types ?? []).map((t) => t.name));
    const unknown = new Set<string>();
    const rows = [];
    for (const x of b.shifts ?? []) {
      const sid = byEmp.get(x.emp_no);
      if (!sid) continue;
      if (!typeSet.has(x.code)) { unknown.add(x.code); continue; }
      rows.push({ work_date: x.date, shift_type: x.code, staff_id: sid });
    }
    if (b.from && b.to) {
      await sb.from("shifts").delete().gte("work_date", b.from).lte("work_date", b.to);
      await sb.from("blood_queue").delete().gte("work_date", b.from).lte("work_date", b.to);
    }
    for (let i = 0; i < rows.length; i += 500) {
      const { error } = await sb.from("shifts").upsert(rows.slice(i, i + 500), { onConflict: "work_date,shift_type,staff_id", ignoreDuplicates: true });
      if (error) throw new Error("근무 저장 실패: " + error.message);
    }
    const qrows = [];
    for (const q of b.queues ?? []) {
      let pos = 0;
      const seen = new Set();
      for (const emp of q.list ?? []) {
        const sid = byEmp.get(emp);
        if (!sid || seen.has(sid)) continue;
        seen.add(sid);
        qrows.push({ work_date: q.date, pos: ++pos, staff_id: sid });
      }
    }
    for (let i = 0; i < qrows.length; i += 500) {
      const { error } = await sb.from("blood_queue").upsert(qrows.slice(i, i + 500), { onConflict: "work_date,pos" });
      if (error) throw new Error("병동채혈 순번 저장 실패: " + error.message);
    }
    return { ok: true, created, failed, shifts: rows.length, queue: qrows.length, unknown: [...unknown] };
  }

  try {
    if (action === "bootstrap") {
      if ((count ?? 0) > 0) return json({ error: "이미 초기 설정이 끝났습니다" }, 403);
      const id = await createUser(body.emp_no, body.name, body.pin, "writer", null);
      return json({ ok: true, id });
    }

    const me = await callerStaff(req, sb);
    if (!me || !ADMIN_ROLES.includes(me.role) || !me.active) return json({ error: "관리자만 사용할 수 있습니다" }, 403);

    if (action === "create") {
      const order = body.blood_order === "" || body.blood_order == null ? null : Number(body.blood_order);
      const id = await createUser(body.emp_no, body.name, body.pin, ADMIN_ROLES.includes(body.role) ? body.role : "staff", order);
      return json({ ok: true, id });
    }
    if (action === "reset_pin") {
      if (!PIN_RE.test(body.pin ?? "")) throw new Error("PIN은 숫자 6자리입니다");
      const { error } = await sb.auth.admin.updateUserById(body.staff_id, { password: body.pin });
      if (error) throw new Error(error.message);
      await sb.from("staff").update({ must_change_pin: true }).eq("id", body.staff_id);
      return json({ ok: true });
    }
    if (action === "import") return json(await importData(body));
    return json({ error: "알 수 없는 요청" }, 400);
  } catch (e) {
    return json({ error: (e as Error).message }, 400);
  }
});
