// 직원 계정 관리: 초기 관리자 설정, 직원 추가, PIN 초기화
import { callerStaff, cors, empEmail, json, serviceClient } from "../_shared/util.ts";

const PIN_RE = /^\d{6}$/;
const EMP_RE = /^[A-Za-z0-9_-]{1,20}$/;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const sb = serviceClient();
  const body = req.method === "POST" ? await req.json().catch(() => ({})) : {};
  const action = body.action ?? "status";

  const { count } = await sb.from("staff").select("id", { count: "exact", head: true });

  if (action === "status") return json({ needsBootstrap: (count ?? 0) === 0 });

  async function createUser(emp: string, name: string, pin: string, role: string, bloodOrder: number | null) {
    if (!EMP_RE.test(emp ?? "")) throw new Error("사번은 영문/숫자로 입력하세요");
    if (!name?.trim()) throw new Error("이름을 입력하세요");
    if (!PIN_RE.test(pin ?? "")) throw new Error("PIN은 숫자 6자리입니다");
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

  try {
    if (action === "bootstrap") {
      if ((count ?? 0) > 0) return json({ error: "이미 초기 설정이 끝났습니다" }, 403);
      const id = await createUser(body.emp_no, body.name, body.pin, "admin", null);
      return json({ ok: true, id });
    }

    const me = await callerStaff(req, sb);
    if (!me || me.role !== "admin" || !me.active) return json({ error: "관리자만 사용할 수 있습니다" }, 403);

    if (action === "create") {
      const order = body.blood_order === "" || body.blood_order == null ? null : Number(body.blood_order);
      const id = await createUser(body.emp_no, body.name, body.pin, body.role === "admin" ? "admin" : "staff", order);
      return json({ ok: true, id });
    }
    if (action === "reset_pin") {
      if (!PIN_RE.test(body.pin ?? "")) throw new Error("PIN은 숫자 6자리입니다");
      const { error } = await sb.auth.admin.updateUserById(body.staff_id, { password: body.pin });
      if (error) throw new Error(error.message);
      return json({ ok: true });
    }
    return json({ error: "알 수 없는 요청" }, 400);
  } catch (e) {
    return json({ error: (e as Error).message }, 400);
  }
});
