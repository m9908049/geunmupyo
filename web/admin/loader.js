/* 근무표 작성 프로그램 ↔ 근무표 서버 연결
   - 관리자 로그인 확인
   - 프로그램 데이터는 서버(program_state)에 저장 → 어느 PC에서 열어도 같은 내용
   - 게시·가져오기를 서버(Supabase)로 */
(async () => {
  'use strict';
  const STORAGE_KEY = 'kumc-duty-scheduler-v1';
  const C = window.APP_CONFIG || {};
  const FN = C.url + '/functions/v1';
  const sb = window.supabase.createClient(C.url, C.key, { auth: { persistSession: true, storageKey: 'geunmu-auth' } });
  const EMAIL = (emp) => `${String(emp).trim().toLowerCase()}@geunmupyo.app`;
  const $ = (q) => document.querySelector(q);
  const cloud = (t, bad) => { const el = $('#cloudState'); if (el) { el.textContent = t; el.style.color = bad ? '#A32D2D' : ''; } };
  window.KUMC_HOSTED = true;

  function overlay(html) {
    let o = $('#gm-overlay');
    if (!o) {
      o = document.createElement('div'); o.id = 'gm-overlay';
      o.style.cssText = 'position:fixed;inset:0;background:#f6f6f4;z-index:9999;display:flex;align-items:center;justify-content:center;font-family:inherit';
      document.body.appendChild(o);
    }
    o.innerHTML = `<div style="background:#fff;border:1px solid #ddd;border-radius:14px;padding:24px;width:min(92vw,380px)">${html}</div>`;
    return o;
  }
  const closeOverlay = () => { const o = $('#gm-overlay'); if (o) o.remove(); };

  async function me() {
    const { data: { session } } = await sb.auth.getSession();
    if (!session) return null;
    const { data } = await sb.from('staff').select('id,name,role,active,must_change_pin,part').eq('id', session.user.id).maybeSingle();
    return data;
  }

  function loginForm(msg) {
    return new Promise((resolve) => {
      const o = overlay(`<h2 style="margin:0 0 6px;font-size:19px">근무표 작성 (관리자)</h2>
        <p style="color:#666;font-size:13px;margin:0 0 14px">근무표 앱과 같은 사번·PIN으로 로그인하세요. 관리자만 사용할 수 있습니다.</p>
        ${msg ? `<p style="color:#A32D2D;font-size:13px">${msg}</p>` : ''}
        <form id="gm-lf"><label style="font-size:13px;color:#666">사번</label>
        <input id="gm-emp" class="input" style="width:100%;margin:4px 0 10px" autocomplete="username" required>
        <label style="font-size:13px;color:#666">PIN</label>
        <input id="gm-pin" class="input" type="password" maxlength="6" style="width:100%;margin:4px 0 14px" autocomplete="current-password" required>
        <button class="btn primary" style="width:100%">로그인</button></form>`);
      o.querySelector('#gm-lf').onsubmit = async (e) => {
        e.preventDefault();
        const { error } = await sb.auth.signInWithPassword({ email: EMAIL(o.querySelector('#gm-emp').value), password: o.querySelector('#gm-pin').value.trim().toUpperCase() });
        if (error) { resolve(loginForm('사번 또는 PIN이 올바르지 않습니다')); return; }
        resolve(true);
      };
    });
  }

  // 1) 로그인·관리자 확인
  let staff = await me();
  while (!staff) { await loginForm(); staff = await me(); }
  if (!['writer', 'approver1', 'approver2'].includes(staff.role) || !staff.active) {
    overlay(`<h2 style="margin:0 0 8px;font-size:19px">관리자 전용</h2><p>${staff.name}님 계정은 관리자 권한이 없습니다.</p>
      <button class="btn" id="gm-out">로그아웃</button>`);
    $('#gm-out').onclick = async () => { await sb.auth.signOut(); location.reload(); };
    return;
  }
  overlay('<p style="margin:0">서버에서 근무표 데이터를 불러오는 중…</p>');

  // 2) 서버 데이터 불러오기
  let serverAt = null;
  const { data: row, error: loadErr } = await sb.from('program_state').select('data,updated_at').eq('id', 1).maybeSingle();
  if (loadErr) { overlay(`<p>불러오기 실패: ${loadErr.message}</p><button class="btn" onclick="location.reload()">다시 시도</button>`); return; }
  if (row && row.data) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(row.data));
    serverAt = row.updated_at;
  }

  // 3) 저장할 때마다 서버에 저장
  let saveTimer = null, saving = false, again = false;
  async function upload() {
    if (saving) { again = true; return; }
    saving = true;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const { data, error } = await sb.from('program_state')
        .upsert({ id: 1, data: JSON.parse(raw), updated_at: new Date().toISOString(), updated_by: staff.id })
        .select('updated_at').single();
      if (error) throw error;
      serverAt = data.updated_at;
      const d = new Date(serverAt);
      cloud(`서버 저장됨 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`);
      const s = $('#saveState'); if (s) s.textContent = '자동 저장됨';
    } catch (e) {
      cloud('서버 저장 실패 — 인터넷 연결 확인', true);
    } finally {
      saving = false;
      if (again) { again = false; upload(); }
    }
  }
  window.addEventListener('kumc-state-saved', () => { clearTimeout(saveTimer); saveTimer = setTimeout(upload, 1200); });
  window.addEventListener('beforeunload', (e) => { if (saveTimer && !saving) { upload(); } });
  if (!row && localStorage.getItem(STORAGE_KEY)) upload();

  // 4) 게시·가져오기 (프로그램의 [12 앱·서버 연동]에서 사용)
  async function ensureAccounts(list) {
    const [{ data: nm }, { data: en }] = await Promise.all([sb.from('staff').select('id,name'), sb.rpc('staff_emp_nos')]);
    const enm = new Map((en || []).map((x) => [x.id, x.emp_no]));
    const have = (nm || []).map((s) => ({ name: s.name, emp_no: enm.get(s.id) || '' }));
    const emps = new Set((have || []).map((s) => String(s.emp_no || '').toUpperCase()));
    const names = new Set((have || []).map((s) => s.name));
    const add = (list || [])
      .filter((s) => s.id && s.name && s.active !== false && !emps.has(String(s.id).trim().toUpperCase()) && !names.has(s.name))
      .map((s) => ({ emp_no: String(s.id).trim(), name: s.name, active: true }));
    if (!add.length) return { created: 0, failed: [] };
    const { data: { session } } = await sb.auth.getSession();
    const r = await fetch(`${FN}/admin-users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: C.key, Authorization: 'Bearer ' + session.access_token },
      body: JSON.stringify({ action: 'import', pin_from_emp: true, staff: add, shifts: [], queues: [] }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.error) throw new Error('직원 계정 만들기 실패: ' + (j.error || r.status));
    return { created: j.created || 0, failed: j.failed || [] };
  }
  const ping = () => fetch(`${FN}/dispatch`, { method: 'POST', headers: { apikey: C.key, Authorization: 'Bearer ' + C.key } }).catch(() => {});

  window.GEUNMU = {
    sb,
    async call(action, data) {
      if (action === 'ping') {
        const { count } = await sb.from('staff').select('id', { count: 'exact', head: true });
        return { ok: true, members: count || 0, published: serverAt ? new Date(serverAt).toLocaleString('ko-KR') : '' };
      }
      if (action === 'pull') {
        const { data: j, error } = await sb.rpc('pull_for_program');
        if (error) throw new Error(error.message);
        return j;
      }
      if (action === 'roster') {
        // 직원명단만 앱과 맞춤 (근무표 발표와 상관없이): 계정 만들기 → 이름·재직 → 소속파트
        const roster = data.roster || [];
        const acc = await ensureAccounts(roster);
        const { data: rs, error: re } = await sb.rpc('sync_roster', {
          p: roster.map((s) => ({ emp: String(s.id || '').trim(), name: s.name, active: s.active !== false })),
        });
        if (re) throw new Error('직원명단 맞추기 실패: ' + re.message);
        await sb.rpc('sync_roster_parts', { p: roster.map((s) => ({ emp: String(s.id || '').trim(), part: s.part || '' })) });
        const noEmp = roster.filter((s) => s.name && s.active !== false && !String(s.id || '').trim()).map((s) => s.name);
        return { ok: true, created: acc.created, accFailed: acc.failed, roster: rs, noEmp };
      }
      if (action === 'publish') {
        const p = data.data;
        // 직원명단(기본 명단) 전체를 앱과 맞춤: 계정 만들기 → 이름·사용 여부 맞추기 → 근무 게시
        const roster = p.roster || p.staff || [];
        const acc = await ensureAccounts(roster);
        const { data: rs, error: re } = await sb.rpc('sync_roster', {
          p: roster.map((s) => ({ emp: String(s.id || '').trim(), name: s.name, active: s.active !== false })),
        });
        if (re) throw new Error('직원명단 맞추기 실패: ' + re.message);
        if (Array.isArray(p.holidays)) await sb.rpc('sync_holidays', { p: p.holidays });
        await sb.rpc('sync_roster_parts', { p: roster.map((s) => ({ emp: String(s.id || '').trim(), part: s.part || '' })) });
        const { data: j, error } = await sb.rpc('publish_schedule_v2', { p });
        if (error) throw new Error(error.message);
        if (p.announce) {
          const { error: ae } = await sb.rpc('announce_schedule', { p_start: p.period.start, p_end: p.period.end });
          if (ae) throw new Error('발표 알림 실패: ' + ae.message);
        }
        ping();
        const noEmp = roster.filter((s) => s.name && s.active !== false && !String(s.id || '').trim()).map((s) => s.name);
        return { ...j, created: acc.created, accFailed: acc.failed, roster: rs, noEmp };
      }
      throw new Error('알 수 없는 요청: ' + action);
    },
  };

  // 5) 프로그램 시작
  cloud(serverAt ? '서버와 연결됨' : '서버에 아직 데이터 없음');
  closeOverlay();
  const sc = document.createElement('script');
  sc.src = 'program.js?v=27';
  document.body.appendChild(sc);
})();
