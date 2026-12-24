/* 근무표 앱 (직원 + 관리자) */
'use strict';
let C = window.APP_CONFIG || {};
let FN = (C.url || '') + '/functions/v1';
const EMAIL = (emp) => `${String(emp).trim().toLowerCase()}@geunmupyo.app`;
let sb = null;
// 비상 서버(2차): 원래 서버가 응답하지 않으면 매일 밤 복사해 둔 2차 서버로 접속 — 보기만 가능
let EMERGENCY = false;
const EMERGENCY_MSG = '비상 서버에서는 볼 수만 있습니다. 원래 서버가 돌아오면 다시 해 주세요.';
const READ_RPC = new Set(['get_settings', 'approver2_alert_on', 'staff_emp_nos', 'my_notifications', 'get_approval_signs', 'get_ics_token', 'push_status']);
async function alive(c) {
  try {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 7000);
    const r = await fetch(c.url + '/auth/v1/health', { headers: { apikey: c.key }, signal: ctl.signal, cache: 'no-store' });
    clearTimeout(t); return r.ok;
  } catch { return false; }
}
async function pickServer() {
  const B = C.backup;
  if (C.url && B && B.url && !(await alive(C)) && navigator.onLine !== false && (await alive(B))) {
    C = { url: B.url, key: B.key }; EMERGENCY = true;
  }
  FN = (C.url || '') + '/functions/v1';
  sb = C.url ? window.supabase.createClient(C.url, C.key, { auth: { persistSession: true, storageKey: EMERGENCY ? 'geunmu-auth-backup' : 'geunmu-auth' } }) : null;
  if (EMERGENCY && sb) {
    const from = sb.from.bind(sb);
    sb.from = (t) => { const b = from(t); ['insert', 'update', 'upsert', 'delete'].forEach((m) => { b[m] = () => { throw new Error(EMERGENCY_MSG); }; }); return b; };
    const bar = document.createElement('div');
    bar.style.cssText = 'background:#A32D2D;color:#fff;padding:8px 12px;font-size:13px;line-height:1.4;text-align:center';
    bar.innerHTML = '<b>비상 서버로 접속 중</b> — 원래 서버에 문제가 있어 어젯밤 기준 근무표를 보여 줍니다. 신청·승인·휴가 등록은 잠시 쉬어 주세요.';
    document.body.prepend(bar);
  }
}

const S = { me: null, staff: [], types: [], tab: 'home', month: null, adminTab: 'pending', myOnly: false, counts: {} };

/* ───── 공용 도구 ───── */
const $ = (q, el = document) => el.querySelector(q);
const $$ = (q, el = document) => [...el.querySelectorAll(q)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const DOW = '일월화수목금토';
const kd = (s) => { const d = parse(s); return `${d.getMonth() + 1}/${d.getDate()}(${DOW[d.getDay()]})`; };
const today = () => ymd(new Date());
const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return ymd(d); };
const monthOf = (s) => s.slice(0, 7);
const monthRange = (m) => { const [y, mo] = m.split('-').map(Number); return [`${m}-01`, ymd(new Date(y, mo, 0))]; };
const shiftMonth = (m, n) => { const [y, mo] = m.split('-').map(Number); const d = new Date(y, mo - 1 + n, 1); return ymd(d).slice(0, 7); };
const nameOf = (id) => (S.staff.find((s) => s.id === id) || {}).name || '?';
// 근무별 색 (짝은 같은 색: B1·B2, C1·C2, N1·N2, F1·F2, K·L) — 일정(노랑·분홍)과도 겹치지 않게
const SHIFT_COLOR = { N1: '#3C3489', N2: '#3C3489', B1: '#C62828', B2: '#C62828', C1: '#EF6C00', C2: '#EF6C00', F1: '#6A1B9A', F2: '#6A1B9A',
  K: '#2E7D32', L: '#2E7D32', A: '#6D4C41', P: '#9E9D24', G: '#00838F', I1: '#0D47A1', I2: '#546E7A', H: '#263238', J: '#8D6E63', 병동채혈: '#1E88E5', 채혈: '#1E88E5' };
// 증원 코드(K2, L2 … / F3, F4 …)는 같은 계열 색
const famColor = (n) => SHIFT_COLOR[n] || (/^[KL]\d+$/.test(n) ? SHIFT_COLOR.K : /^F\d+$/.test(n) ? SHIFT_COLOR.F1 : null);
const typeOf = (n) => { const t = S.types.find((x) => x.name === n) || { color: '#888780', sort: 99, hours: 0 }; const c = famColor(n); return c ? { ...t, color: c } : t; };
// 근무 증원 건은 '기존 근무자' 자리에 (증원)
const fromName = (id) => (id ? esc(nameOf(id)) : '<span class="muted">(증원)</span>');
const isWeekend = (d) => [0, 6].includes(parse(d).getDay());
const shiftHours = (s) => { const t = typeOf(s.shift_type); return Number((isWeekend(s.work_date) && t.weekend_hours != null ? t.weekend_hours : t.hours) || 0); };
const ROLES = { staff: '직원', leader: '부팀장', writer: '근무표작성자', approver1: '관리자(부팀장)', approver2: '관리자(기사장)' };
const isAdmin = () => !!S.me && ['writer', 'approver1', 'approver2'].includes(S.me.role);
// 관리 기능(출력·채혈자 변경·직원 관리 등): 근무표작성자·관리자(부팀장). 관리자(기사장)는 승인만
const isManager = () => !!S.me && ['writer', 'approver1'].includes(S.me.role);
const hasRole = (r) => S.staff.some((x) => x.active && x.role === r);
// 2차 승인 단계: 기사장(관리자)이 있으면 항상
const has2nd = () => hasRole('approver2') && S.a2On !== false;
// 이 요청을 내가 지금 승인할 수 있는가
const canApprove = (r) => {
  if (!S.me) return false;
  if (r.status === 'pending_admin') return S.me.role === 'approver1' || (!hasRole('approver1') && ['writer', 'approver2'].includes(S.me.role));
  if (r.status === 'pending_admin2') return S.me.role === 'approver2' || (!S.a2On && (S.me.role === 'approver1' || (!hasRole('approver1') && S.me.role === 'writer')));
  return false;
};
const canDecideCancel = () => !!S.me && (S.me.role === 'approver1' || (S.me.role === 'writer' && !hasRole('approver1')));
// 일정 (파트 / 진단검사의학과)
const canDeptEvent = () => !!S.me && ['writer', 'approver1', 'approver2'].includes(S.me.role);
const myPartName = () => { const p = String(S.me?.part || '').trim(); return p && p !== '기사장' ? p : ''; };
const getEvents = (from, to) => q(sb.from('events').select('*').lte('start_date', to).gte('end_date', from).order('start_date')).catch(() => []);
const evRange = (e) => (e.start_date === e.end_date ? kd(e.start_date) : `${kd(e.start_date)} ~ ${kd(e.end_date)}`);
const evChip = (e) => (e.scope === 'dept' ? '<span class="chip ev-d">진단검사의학과</span>' : `<span class="chip ev-p">${esc(e.part || '파트')} 일정</span>`);
const isChief = () => !!S.me && (S.me.role === 'approver2' || String(S.me.part || '').trim() === '기사장'); // 기사장: 모든 파트 휴가
// 내 야간근무(N1·N2)는 다른 사람과 구분되는 색
const MY_NIGHT = '#D81B60';
const myColor = (t) => (/^N[12]$/.test(t) ? MY_NIGHT : typeOf(t).color);
// 관리자(기사장): 휴가가 모든 직원에게 보임
const isChiefId = (id) => (S.staff.find((x) => x.id === id) || {}).role === 'approver2';
const leaveWho = (id) => esc(nameOf(id)) + (isChiefId(id) ? '<span class="muted">(기사장)</span>' : '');
const partOf = (id) => String((S.staff.find((x) => x.id === id) || {}).part || '').trim();
const ICON_WORK = '<svg class="pi" viewBox="0 0 16 16" aria-label="파트 근무"><rect x="1" y="1" width="14" height="14" rx="4" fill="#185FA5"/><rect x="4" y="6" width="8" height="6" rx="1" fill="#fff"/><rect x="6.3" y="4" width="3.4" height="2.4" rx=".8" fill="none" stroke="#fff" stroke-width="1.2"/></svg>';
const ICON_LEAVE = '<svg class="pi" viewBox="0 0 16 16" aria-label="파트 휴가"><circle cx="8" cy="8" r="7" fill="#EF9F27"/><path d="M3.6 8.2a4.4 3.6 0 0 1 8.8 0z" fill="#fff"/><path d="M8 8.2v4.3" stroke="#fff" stroke-width="1.3" stroke-linecap="round"/></svg>';
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const STATUS = {
  pending_target: '상대방 사인 대기', pending_admin: '1차 승인 대기', pending_admin2: '2차 승인 대기', approved: '승인·반영됨',
  rejected_target: '상대방 거절', rejected_admin: '관리자 반려', canceled: '취소됨',
};

function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 2600);
}
function errText(e) {
  const m = (e && (e.message || e.error_description || e.error)) || String(e);
  return m.replace(/^.*?ERROR:\s*/, '');
}
async function rpc(name, args) {
  if (EMERGENCY && !READ_RPC.has(name)) throw new Error(EMERGENCY_MSG);
  const { data, error } = await sb.rpc(name, args);
  if (error) throw new Error(error.message);
  return data;
}
async function q(promise) {
  const { data, error } = await promise;
  if (error) throw new Error(error.message);
  return data;
}
function ping() { // 대기 알림 즉시 발송
  if (EMERGENCY) return;
  fetch(FN + '/dispatch', { method: 'POST', headers: { Authorization: 'Bearer ' + C.key, apikey: C.key } }).catch(() => {});
}
async function fnCall(name, body) {
  if (EMERGENCY) throw new Error(EMERGENCY_MSG);
  const { data: { session } } = await sb.auth.getSession();
  const r = await fetch(`${FN}/${name}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: C.key, Authorization: 'Bearer ' + (session ? session.access_token : C.key) },
    body: JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(j.error || `오류 (${r.status})`);
  return j;
}
function busy(btn, on) { if (btn) { btn.disabled = on; if (on) { btn._t = btn.textContent; btn.textContent = '처리 중…'; } else if (btn._t) btn.textContent = btn._t; } }

/* ───── 모달 ───── */
function openSheet(html, onMount) {
  $('#sheet').innerHTML = html; $('#modal').classList.remove('hidden');
  $$('[data-close]', $('#sheet')).forEach((b) => b.onclick = closeSheet);
  if (onMount) onMount($('#sheet'));
}
function closeSheet() { $('#modal').classList.add('hidden'); $('#sheet').innerHTML = ''; }
$('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal' && !(S.me && S.me.must_change_pin)) closeSheet(); });

/* ───── 서명 패드 ───── */
function sigPad(canvas) {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = canvas.clientWidth * dpr; canvas.height = canvas.clientHeight * dpr;
  const ctx = canvas.getContext('2d'); ctx.scale(dpr, dpr);
  ctx.lineWidth = 2.4; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#111';
  let drawing = false, empty = true, last = null;
  const pos = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  canvas.addEventListener('pointerdown', (e) => { drawing = true; last = pos(e); canvas.setPointerCapture(e.pointerId); e.preventDefault(); });
  canvas.addEventListener('pointermove', (e) => {
    if (!drawing) return; const p = pos(e);
    ctx.beginPath(); ctx.moveTo(last[0], last[1]); ctx.lineTo(p[0], p[1]); ctx.stroke(); last = p; empty = false; e.preventDefault();
  });
  const end = () => { drawing = false; };
  canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);
  return {
    isEmpty: () => empty,
    clear: () => { ctx.clearRect(0, 0, canvas.width, canvas.height); empty = true; },
    data: () => canvas.toDataURL('image/png'),
  };
}
const sigBlock = (id) => `<label>사인 (손가락으로 서명)</label><canvas class="sig" id="${id}"></canvas>
  <div class="row" style="justify-content:flex-end;margin-top:4px"><button class="b sec sm" type="button" data-clear="${id}">다시 쓰기</button></div>`;
// 등록된 내 서명이 있으면 그 서명을 자동으로 붙이고, [다시 쓰기]를 눌러야 서명 칸이 나옴
async function ensureMySign() {
  if (S.mySign !== undefined) return;
  try { S.mySign = (await rpc('get_my_sign')) || ''; } catch { S.mySign = ''; }
}
const autoSigBlock = (id) => `<label>사인</label>
  <div id="${id}-saved"${S.mySign ? '' : ' style="display:none"'}><img class="sigimg" src="${S.mySign || ''}" alt="등록된 내 서명">
    <div class="row" style="justify-content:space-between;align-items:center;margin-top:4px"><span class="muted">등록된 내 서명이 붙습니다</span><button class="b sec sm" type="button" data-resign="${id}">다시 쓰기</button></div></div>
  <div id="${id}-pad"${S.mySign ? ' style="display:none"' : ''}><canvas class="sig" id="${id}"></canvas>
    <div class="row" style="justify-content:space-between;align-items:center;margin-top:4px">
      <label style="display:flex;gap:6px;align-items:center;margin:0;font-size:13px"><input type="checkbox" id="${id}-keep" checked style="width:18px;height:18px;margin:0"> ${S.mySign ? '이 서명으로 내 서명 바꾸기' : '내 서명으로 등록 (다음부터 자동)'}</label>
      <button class="b sec sm" type="button" data-clear="${id}">지우기</button></div></div>`;
function mountAutoSig(root, id) {
  let pad = null;
  const open = () => { $(`#${id}-saved`, root).style.display = 'none'; $(`#${id}-pad`, root).style.display = ''; pad = sigPad($('#' + id, root)); };
  if (!S.mySign) open();
  const rs = $(`[data-resign="${id}"]`, root); if (rs) rs.onclick = open;
  $(`[data-clear="${id}"]`, root).onclick = () => pad && pad.clear();
  const drawn = () => pad && !pad.isEmpty();
  return {
    isEmpty: () => !drawn() && !S.mySign,
    data: () => (drawn() ? pad.data() : S.mySign),
    remember: async () => {
      if (!drawn() || !$(`#${id}-keep`, root).checked) return;
      const d = pad.data();
      try { await rpc('set_my_approval_sign', { p_sign: d }); S.mySign = d; } catch { /* 서명 저장 실패는 신청에 영향 없음 */ }
    },
  };
}
function mountSig(root, id) {
  const pad = sigPad($('#' + id, root));
  $(`[data-clear="${id}"]`, root).onclick = () => pad.clear();
  return pad;
}

/* ───── 데이터 ───── */
async function loadBase() {
  const [staff, types] = await Promise.all([
    q(sb.from('staff').select('id,name,role,blood_order,active,created_at,must_change_pin,part,blood_view').order('name')),
    q(sb.from('shift_types').select('*').order('sort')),
  ]);
  S.staff = staff; S.types = types;
  // 사번: 관리자는 전체, 직원은 본인 것만 받아옴
  try { const e = (await rpc('staff_emp_nos')) || []; const m = new Map(e.map((x) => [x.id, x.emp_no])); S.staff.forEach((s) => { s.emp_no = m.get(s.id) || ''; }); } catch { /* 없음 */ }
  if (S.me) S.me = S.staff.find((x) => x.id === S.me.id) || S.me;
  try { S.a2On = await rpc('approver2_alert_on'); } catch { S.a2On = true; }
  try { const g = await rpc('get_settings'); S.bloodGlobal = g.blood_enabled !== false; S.form = g; } catch { S.bloodGlobal = true; S.form = {}; }
  // 병동채혈: 전체 설정이 켜져 있고, 본인도 켜 둔 경우에만 보임
  S.bloodOn = S.bloodGlobal && (!S.me || S.me.blood_view !== false);
  // 공휴일: 프로그램 휴일 등록 + (보조) 평일인데 휴일 근무(F1·F2·H·J)가 잡힌 날
  S.holidays = new Set();
  try { (await q(sb.from('holidays').select('day'))).forEach((x) => S.holidays.add(x.day)); } catch { /* 없음 */ }
  try {
    const hs = await q(sb.from('shifts').select('work_date').in('shift_type', ['F1', 'F2', 'H', 'J']).gte('work_date', addDays(today(), -400)).lte('work_date', addDays(today(), 400)));
    hs.forEach((x) => { const w = parse(x.work_date).getDay(); if (w !== 0 && w !== 6) S.holidays.add(x.work_date); });
  } catch { /* 없음 */ }
}
const getShifts = async (from, to, staffId) => {
  let x = sb.from('shifts').select('*').gte('work_date', from).lte('work_date', to).order('work_date');
  if (staffId) x = x.eq('staff_id', staffId);
  const rows = await q(x);
  return S.bloodOn ? rows : rows.filter((r) => !typeOf(r.shift_type).is_blood);
};
const getLeaves = (from, to, staffId) => {
  let x = sb.from('leaves').select('*').gte('leave_date', from).lte('leave_date', to).order('leave_date');
  if (staffId) x = x.eq('staff_id', staffId);
  return q(x);
};
const getSwaps = (limitDays = 60) => q(sb.from('swap_requests').select('*')
  .gte('created_at', new Date(Date.now() - limitDays * 864e5).toISOString()).order('created_at', { ascending: false }));

async function refreshCounts() {
  if (!S.me) return;
  const sw = await getSwaps(120).catch(() => []);
  S.counts.swap = sw.filter((r) => r.status === 'pending_target' && r.target_id === S.me.id).length;
  S.counts.admin = isAdmin() ? sw.filter(canApprove).length + (canDecideCancel() ? sw.filter((r) => r.status === 'approved' && r.cancel_req_at).length : 0) : 0;
  renderTabs();
}

/* ───── 시작 ───── */
// 알림 종류 → 이동할 탭 (서버 dispatch의 routeFor와 같은 규칙)
function notiRoute(t = '') {
  if (/승인 요청|취소 요청|대체자|지정해/.test(t)) return isAdmin() ? '#admin' : '#swap';
  if (/채혈/.test(t)) return '#all';
  if (/사인|근무변경|상대방/.test(t)) return '#swap';
  if (/휴가|일정/.test(t)) return '#leave';
  if (/근무표/.test(t)) return '#all';
  return '#home';
}
// 앱을 열면 아이콘 숫자 지우고 '읽음' 처리
function seenNotifications() {
  try { if (navigator.clearAppBadge) navigator.clearAppBadge(); } catch { /* 지원 안 함 */ }
  // 알림창에 남은 알림도 지움 (갤럭시 등은 남은 알림 수가 아이콘 숫자)
  try { if (navigator.serviceWorker) navigator.serviceWorker.ready.then((r) => r.getNotifications()).then((ns) => ns.forEach((n) => n.close())).catch(() => {}); } catch { /* 지원 안 함 */ }
  // 서비스워커에게도 지우라고 전달 (일부 안드로이드는 화면 쪽에서 닫으면 안 지워짐)
  try { if (navigator.serviceWorker) navigator.serviceWorker.ready.then((r) => { (r.active || navigator.serviceWorker.controller)?.postMessage({ type: 'clear' }); }).catch(() => {}); } catch { /* 지원 안 함 */ }
  if (sb && S.me && !EMERGENCY) sb.rpc('mark_noti_seen').then(() => {}, () => {});
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') seenNotifications(); });
window.addEventListener('focus', () => seenNotifications());
async function boot() {
  await pickServer();
  if (!sb) { $('#view').innerHTML = '<div class="card">서버 설정 전입니다. 관리자에게 문의하세요.</div>'; return; }
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
    navigator.serviceWorker.addEventListener('message', (e) => {
      if (e.data && e.data.type === 'navigate') { location.hash = new URL(e.data.url).hash; route(); seenNotifications(); }
    });
  }
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return showLogin();
  await afterLogin(session.user);
}

async function afterLogin(user) {
  try { await loadBase(); } catch (e) { toast(errText(e)); return showLogin(); }
  S.me = S.staff.find((s) => s.id === user.id);
  if (!S.me || !S.me.active) {
    await sb.auth.signOut();
    $('#view').innerHTML = '<div class="card">사용 권한이 없는 계정입니다. 관리자에게 문의하세요.</div>';
    return;
  }
  $('#who').textContent = `${S.me.name}${isAdmin() || S.me.role === 'leader' ? ' · ' + ROLES[S.me.role] : ''}`;
  seenNotifications();
  $('#who').onclick = () => { location.hash = '#home'; route(); };
  S.month = monthOf(today());
  subscribeRealtime();
  window.addEventListener('hashchange', route);
  await refreshCounts();
  route();
  syncPushSilently();
  if (S.me.must_change_pin) pinChangeSheet(true);
}

function route() {
  const h = (location.hash || '#home').slice(1);
  S.tab = ['home', 'all', 'leave', 'swap', 'admin'].includes(h) ? h : 'home';
  renderTabs(); render();
}

// 손가락으로 좌우로 밀면 옆 탭으로 이동 (표·서명칸·입력칸·팝업에서는 동작 안 함)
const TAB_ORDER = ['home', 'all', 'leave', 'swap', 'admin'];
(function swipeTabs() {
  let x0 = 0, y0 = 0, t0 = 0, ok = false;
  const skip = (el) => {
    for (let e = el; e && e !== document.body; e = e.parentElement) {
      if (/^(INPUT|TEXTAREA|SELECT|CANVAS)$/.test(e.tagName)) return true;
      if (e.id === 'modal' || e.id === 'tabs') return true;
      if (e.scrollWidth > e.clientWidth + 4 && /(auto|scroll)/.test(getComputedStyle(e).overflowX)) return true;
    }
    return false;
  };
  document.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1 || !S.me || !$('#modal').classList.contains('hidden')) { ok = false; return; }
    ok = !skip(e.target); x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; t0 = Date.now();
  }, { passive: true });
  document.addEventListener('touchend', (e) => {
    if (!ok) return; ok = false;
    const t = e.changedTouches[0], dx = t.clientX - x0, dy = t.clientY - y0;
    if (Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 1.8 || Date.now() - t0 > 700) return;
    const i = TAB_ORDER.indexOf(S.tab), j = i + (dx < 0 ? 1 : -1);
    if (j < 0 || j >= TAB_ORDER.length) return;
    S.swipeDir = dx < 0 ? 'l' : 'r';
    location.hash = '#' + TAB_ORDER[j];
  }, { passive: true });
})();

function renderTabs() {
  if (!S.me) { $('#tabs').innerHTML = ''; return; }
  const tabs = [['home', '내 근무'], ['all', '전체 근무'], ['leave', '휴가·일정'], ['swap', '근무변경']];
  tabs.push(['admin', '관리']);
  $('#tabs').innerHTML = tabs.map(([k, l]) => {
    const n = k === 'swap' ? S.counts.swap : k === 'admin' ? S.counts.admin : 0;
    return `<button class="${S.tab === k ? 'on' : ''}" data-tab="${k}">${l}${n ? `<span class="dot">${n}</span>` : ''}</button>`;
  }).join('');
  $$('#tabs button').forEach((b) => b.onclick = () => { location.hash = '#' + b.dataset.tab; });
  const on = $('#tabs button.on'); if (on && on.scrollIntoView) on.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
  if (S.swipeDir) { const v = $('#view'); v.classList.remove('slide-l', 'slide-r'); void v.offsetWidth; v.classList.add('slide-' + S.swipeDir); S.swipeDir = null; }
}

let renderSeq = 0;
async function render() {
  const seq = ++renderSeq;
  const v = $('#view');
  try {
    const html = await ({ home: vHome, all: vAll, leave: vLeave, swap: vSwap, admin: vAdmin }[S.tab])();
    if (seq !== renderSeq) return;
    v.innerHTML = html.html;
    if (html.mount) html.mount(v);
  } catch (e) {
    if (seq === renderSeq) v.innerHTML = `<div class="card">불러오기 실패: ${esc(errText(e))}</div>`;
  }
}

let rtTimer;
function subscribeRealtime() {
  const soon = () => {
    clearTimeout(rtTimer);
    rtTimer = setTimeout(function again() {
      const a = document.activeElement;
      if (a && $('#view').contains(a) && /INPUT|TEXTAREA|SELECT/.test(a.tagName)) { rtTimer = setTimeout(again, 3000); return; }
      refreshCounts(); render();
    }, 500);
  };
  sb.channel('db')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'shifts' }, soon)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'leaves' }, soon)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'swap_requests' }, soon)
    .subscribe();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) soon(); });
}

/* ───── 로그인 ───── */
async function showLogin() {
  $('#tabs').innerHTML = ''; $('#who').textContent = '';
  let needs = false;
  try { needs = (await fnCall('admin-users', { action: 'status' })).needsBootstrap; } catch { /* 무시 */ }
  if (needs) return showBootstrap();
  $('#view').innerHTML = `<div class="card" style="max-width:420px;margin:30px auto">
    <div style="text-align:center;margin-bottom:14px"><img src="icon-192.png?v=2" alt="" style="width:72px;height:72px;border-radius:18px"><div style="font-size:26px;font-weight:800;color:#8B1034;margin-top:8px">KU LabDuty</div><div class="muted">고대의료원 안산병원 · 진단검사의학과 근무표</div></div>
    <h3>로그인</h3>
    <form id="lf">
      <label>사번</label><input id="emp" autocomplete="username" autocapitalize="off" required>
      <label>PIN (숫자 6자리 · 처음에는 0+사번)</label><input id="pin" type="password" maxlength="6" autocomplete="current-password" autocapitalize="characters" required>
      <button class="b full">로그인</button>
    </form>
    <p class="muted">PIN을 잊었으면 관리자에게 초기화를 요청하세요.</p></div>`;
  $('#lf').onsubmit = async (e) => {
    e.preventDefault(); const btn = $('#lf button'); busy(btn, true);
    const { data, error } = await sb.auth.signInWithPassword({ email: EMAIL($('#emp').value), password: $('#pin').value.trim().toUpperCase() });
    busy(btn, false);
    if (error) return toast('사번 또는 PIN이 올바르지 않습니다');
    afterLogin(data.user);
  };
}

function showBootstrap() {
  $('#view').innerHTML = `<div class="card" style="max-width:420px;margin:30px auto">
    <h3>처음 설정 — 관리자 계정 만들기</h3>
    <p class="muted">처음 한 번만 나오는 화면입니다. 여기서 만든 계정이 관리자가 됩니다. 사번은 기존 근무표 프로그램에 등록된 사번과 똑같이 입력하세요.</p>
    <form id="bf">
      <label>이름</label><input id="bn" required>
      <label>사번</label><input id="be" autocapitalize="off" required>
      <label>PIN (숫자 6자리)</label><input id="bp" type="password" inputmode="numeric" maxlength="6" required>
      <label>PIN 확인</label><input id="bp2" type="password" inputmode="numeric" maxlength="6" required>
      <button class="b full">관리자 계정 만들기</button>
    </form></div>`;
  $('#bf').onsubmit = async (e) => {
    e.preventDefault();
    if ($('#bp').value !== $('#bp2').value) return toast('PIN이 서로 다릅니다');
    const btn = $('#bf button'); busy(btn, true);
    try {
      await fnCall('admin-users', { action: 'bootstrap', name: $('#bn').value, emp_no: $('#be').value.trim(), pin: $('#bp').value });
      const { data, error } = await sb.auth.signInWithPassword({ email: EMAIL($('#be').value), password: $('#bp').value });
      if (error) throw error;
      toast('관리자 계정이 만들어졌습니다'); afterLogin(data.user);
    } catch (err) { toast(errText(err)); busy(btn, false); }
  };
}

/* ───── 푸시 알림 ───── */
function b64ToU8(b64) {
  const p = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + p).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}
const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
async function pushState() {
  if (!pushSupported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = reg && await reg.pushManager.getSubscription();
  return sub && Notification.permission === 'granted' ? 'on' : 'off';
}
async function saveSub(sub) {
  const j = sub.toJSON();
  // 같은 폰이 전에 다른 계정으로 등록돼 있어도 지금 로그인한 사람으로 옮겨 저장
  await rpc('save_push_sub', { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth, p_ua: navigator.userAgent.slice(0, 200) });
}
async function enablePush() {
  if (!pushSupported()) {
    toast(isIOS() && !standalone() ? '먼저 홈 화면에 추가한 뒤, 그 아이콘으로 열어서 켜주세요' : '이 브라우저는 알림을 지원하지 않습니다');
    return;
  }
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') { toast('알림이 허용되지 않았습니다. 설정에서 허용해 주세요'); return; }
  const reg = await navigator.serviceWorker.ready;
  const { publicKey } = await (await fetch(FN + '/dispatch')).json();
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToU8(publicKey) });
  try { await saveSub(sub); } catch (e) { toast('알림 등록 저장에 실패했습니다: ' + errText(e)); return; }
  toast('알림이 켜졌습니다'); render();
}
async function syncPushSilently() {
  try {
    if (!pushSupported() || Notification.permission !== 'granted') return;
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) await saveSub(sub);
  } catch { /* 무시 */ }
}

/* ───── 화면: 내 근무 ───── */
async function vHome() {
  const from = '2000-01-01', to = '2100-12-31';
  const [shifts, leaves, ps, noti] = await Promise.all([getShifts(from, to, S.me.id), getLeaves(from, to, S.me.id), pushState(), rpc('my_notifications', { p_limit: 20 }).catch(() => [])]);
  const ago = (t) => { const d = new Date(t); return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
  const items = [
    ...shifts.map((s) => ({ d: s.work_date, h: `<span class="chip" style="background:${myColor(s.shift_type)}">${esc(s.shift_type)}</span>${s.original_staff_id ? '<span class="muted">변경 반영</span>' : ''}` })),
    ...leaves.map((l) => ({ d: l.leave_date, h: `<span class="chip leave">휴가 · ${esc(leaveLabel(l.kind))}</span>` })),
  ].sort((a, b) => a.d.localeCompare(b.d));

  let notice = '';
  if (isIOS() && !standalone()) {
    notice = `<div class="notice"><b>아이폰 알림 받는 법</b><br>사파리 아래쪽 <b>공유 버튼(□↑)</b> → <b>홈 화면에 추가</b> → 홈 화면의 <b>KU LabDuty</b> 아이콘으로 다시 열고 로그인 → <b>알림 켜기</b>를 누르세요.</div>`;
  } else if (ps === 'off') {
    notice = `<div class="notice">근무변경 요청·근무 알림을 받으려면 알림을 켜주세요.<button class="b full" id="pushOn">알림 켜기</button></div>`;
  } else if (ps === 'denied') {
    notice = `<div class="notice">알림이 차단되어 있습니다. 휴대폰 설정 → KU LabDuty(또는 브라우저) → 알림을 허용해 주세요.</div>`;
  } else if (ps === 'on') {
    notice = `<div class="notice ok">알림이 켜져 있습니다. <button class="b sec sm" id="pushTest">테스트 알림 보내기</button></div>`;
  }

  return {
    html: `${notice}
    <div class="card"><h3>내 근무 전체 (${items.length}건)</h3>
      ${items.length ? items.map((i, k) => `${k === 0 || monthOf(items[k - 1].d) !== monthOf(i.d) ? `<div class="muted" style="margin-top:10px;font-weight:600">${Number(monthOf(i.d).slice(0, 4))}년 ${Number(i.d.slice(5, 7))}월</div>` : ''}
        <div class="day${i.d === today() ? ' today' : ''}" style="${i.d < today() ? 'opacity:.45' : ''}"><div class="d">${kd(i.d)}</div><div>${i.h}</div></div>`).join('') : '<p class="muted">입력된 근무가 없습니다.</p>'}
    </div>
    <div class="card"><h3>최근 알림</h3>
      <p class="muted" style="margin-top:-4px">잠금 화면에는 알림 종류만 보이고, 자세한 내용은 여기에서 확인합니다. (최근 60일)</p>
      ${(noti || []).length ? `<div id="notiList">${noti.map((n, k) => `<div class="day" data-goto="${notiRoute(n.title)}" style="cursor:pointer${k >= 5 ? ';display:none' : ''}"${k >= 5 ? ' data-more' : ''}><div class="d" style="font-size:12px">${ago(n.created_at)}</div><div><b>${esc(n.title)}</b><div class="muted">${esc(n.body)}</div></div></div>`).join('')}</div>${noti.length > 5 ? '<button class="b sec sm" id="notiMore" style="margin-top:6px">더 보기</button>' : ''}` : '<p class="muted">받은 알림이 없습니다.</p>'}
    </div>
    <div class="card"><h3>폰 캘린더에 추가</h3>
      <p class="muted">승인된 근무·휴가가 휴대폰 캘린더에 자동으로 표시됩니다.</p>
      <div class="row"><button class="b sec" id="calMe">내 근무 캘린더</button><button class="b sec" id="calAll">전체 근무표 캘린더</button></div>
    </div>
    <div class="card"><h3>설정</h3>
      <div class="row"><button class="b sec" id="pinChange">PIN 변경</button><button class="b sec" id="logout">로그아웃</button></div>
    </div>`,
    mount: (v) => {
      const on = $('#pushOn', v); if (on) on.onclick = () => enablePush().catch((e) => toast(errText(e)));
      const t = $('#pushTest', v); if (t) t.onclick = async () => { try { await rpc('test_push'); ping(); toast('잠시 후 알림이 옵니다'); } catch (e) { toast(errText(e)); } };
      $$('[data-goto]', v).forEach((x) => x.onclick = () => { location.hash = x.dataset.goto; });
      const nm = $('#notiMore', v); if (nm) nm.onclick = () => { $$('[data-more]', v).forEach((x) => { x.style.display = ''; }); nm.remove(); };
      $('#calMe', v).onclick = () => calendarSheet(true);
      $('#calAll', v).onclick = () => calendarSheet(false);
      $('#logout', v).onclick = async () => { await sb.auth.signOut(); location.hash = ''; location.reload(); };
      $('#pinChange', v).onclick = pinChangeSheet;
    },
  };
}

async function calendarSheet(mine) {
  let token;
  try { token = await rpc('get_ics_token'); } catch (e) { return toast(errText(e)); }
  const url = `${FN}/ics?t=${token}${mine ? '&emp=' + encodeURIComponent(S.me.emp_no) : ''}`;
  const webcal = url.replace(/^https?:/, 'webcal:');
  openSheet(`<h3>${mine ? '내 근무' : '전체 근무표'} 캘린더</h3>
    <p><b>아이폰</b>: 아래 버튼 → <b>구독</b>을 누르세요. (알림을 받으려면 설정 → 캘린더 → 계정 → 구독 캘린더에서 '알림 제거'를 끄세요)</p>
    <a class="b" style="display:inline-block;text-decoration:none" href="${esc(webcal)}">아이폰 캘린더에 구독</a>
    <p style="margin-top:16px"><b>안드로이드(구글 캘린더)</b>: 주소를 복사한 뒤 PC에서 구글 캘린더 → 다른 캘린더 + → <b>URL로 추가</b>에 붙여넣으세요.</p>
    <input readonly value="${esc(url)}" id="icsUrl">
    <div class="row" style="margin-top:8px"><button class="b sec" id="cp">주소 복사</button><button class="b sec" data-close>닫기</button></div>`,
  (el) => { $('#cp', el).onclick = async () => { try { await navigator.clipboard.writeText(url); toast('복사했습니다'); } catch { $('#icsUrl', el).select(); toast('주소를 길게 눌러 복사하세요'); } }; });
}

function pinChangeSheet(forced) {
  forced = forced === true;
  openSheet(`<h3>PIN 변경</h3>${forced ? '<p class="notice">처음 로그인하셨습니다. 본인만 아는 새 PIN으로 바꿔주세요.</p>' : ''}<form id="pf">
    <label>새 PIN (숫자 6자리)</label><input id="p1" type="password" inputmode="numeric" maxlength="6" required>
    <label>새 PIN 확인</label><input id="p2" type="password" inputmode="numeric" maxlength="6" required>
    <button class="b full">변경</button>${forced ? '' : '<button class="b sec full" type="button" data-close>취소</button>'}</form>`,
  (el) => {
    $('#pf', el).onsubmit = async (e) => {
      e.preventDefault();
      const a = $('#p1', el).value, b = $('#p2', el).value;
      if (!/^\d{6}$/.test(a)) return toast('PIN은 숫자 6자리입니다');
      if (a !== b) return toast('PIN이 서로 다릅니다');
      const { error } = await sb.auth.updateUser({ password: a });
      if (error) return toast(/different|same/i.test(error.message) ? '이전과 다른 PIN을 입력하세요' : errText(error));
      try { await rpc('pin_changed'); S.me.must_change_pin = false; } catch { /* 무시 */ }
      closeSheet(); toast('PIN이 변경되었습니다');
    };
  });
}

/* ───── 화면: 전체 근무 ───── */
function monthBar(id) {
  const [y, m] = S.month.split('-');
  return `<div class="monthbar"><button class="b sec sm" data-m="-1" id="${id}p">◀ 이전</button><span class="mtitle"><b>${y}년 ${Number(m)}월</b><button class="b sm today-btn" id="${id}t" type="button">오늘</button></span><button class="b sec sm" data-m="1" id="${id}n">다음 ▶</button></div>`;
}
function bindMonthBar(v, id) {
  $(`#${id}p`, v).onclick = () => { S.month = shiftMonth(S.month, -1); render(); };
  $(`#${id}n`, v).onclick = () => { S.month = shiftMonth(S.month, 1); render(); };
  // 오늘로 가기: 이번 달로 이동하고 오늘 칸으로 스크롤·잠깐 강조
  const tb = $(`#${id}t`, v);
  if (tb) tb.onclick = async () => {
    S.month = monthOf(today()); S.goToday = true; await render();
  };
  if (S.goToday) {
    S.goToday = false;
    setTimeout(() => { const c = $('.cal-cell.today, .day.today', v) || $('.today', v); if (c) { c.scrollIntoView({ block: 'center', behavior: 'smooth' }); c.classList.add('flash'); setTimeout(() => c.classList.remove('flash'), 1600); } }, 60);
  }
}
function daysOf(month) {
  const [from, to] = monthRange(month); const out = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}
function dayClass(d) { const w = parse(d).getDay(); return w === 0 || (S.holidays && S.holidays.has(d)) ? 'sun' : w === 6 ? 'sat' : ''; } // 공휴일은 일요일 색

async function vAll() {
  const [from, to] = monthRange(S.month);
  const [shifts, leaves, queue, base, ovr, needs, evs, trn] = await Promise.all([getShifts(addDays(from, -1), to), getLeaves(from, to),
    S.bloodOn ? q(sb.from('blood_queue').select('*').gte('work_date', from).lte('work_date', to).order('pos')) : [],
    S.bloodOn ? q(sb.from('blood_base').select('*').gte('work_date', from).lte('work_date', to)) : [],
    S.bloodOn ? q(sb.from('blood_override').select('*').gte('work_date', from).lte('work_date', to)).catch(() => []) : [],
    S.bloodOn ? q(sb.from('blood_need').select('*').gte('work_date', from).lte('work_date', to)).catch(() => []) : [], getEvents(from, to),
    S.bloodOn ? q(sb.from('blood_trainee').select('*').gte('work_date', from).lte('work_date', to)).catch(() => []) : []]);
  // 신규 병동채혈 교육생 (정원 밖 추가 인원)
  const isTr = (id, d) => (trn || []).some((t) => t.staff_id === id && t.work_date === d);
  // 근무변경 경로: 같은 근무가 A → B → C 로 여러 번 바뀐 것을 모두 보여 주기
  const chainRows = await rpc('change_chain', { p_from: from, p_to: to }).catch(() => []);
  const changeChain = (sh) => {
    const rows = (chainRows || []).filter((r) => r.d === sh.work_date && r.t === sh.shift_type)
      .sort((a, b) => String(b.at).localeCompare(String(a.at)));
    const used = new Set(), path = [sh.staff_id];
    let cur = sh.staff_id;
    for (let g = 0; g < 10; g++) {
      const k = rows.findIndex((r, i) => !used.has(i) && r.to_id === cur);
      if (k < 0) break;
      used.add(k); cur = rows[k].from_id; path.unshift(cur);
    }
    if (path.length < 2 && sh.original_staff_id && sh.original_staff_id !== sh.staff_id) path.unshift(sh.original_staff_id);
    return path;
  };
  const evOn = (d) => evs.filter((e) => e.start_date <= d && e.end_date >= d).sort((a, b) => (a.scope === 'dept' ? 0 : 1) - (b.scope === 'dept' ? 0 : 1));
  // 병동채혈 변동: 기준(처음 게시) 대비 빠진 사람·들어온 사람
  const bloodDiff = (day) => {
    const cur = new Set(shifts.filter((x) => x.work_date === day && typeOf(x.shift_type).is_blood && !isTr(x.staff_id, day)).map((x) => x.staff_id));
    const b = base.filter((x) => x.work_date === day).map((x) => x.staff_id);
    if (!b.length) return { out: [], inn: [] };
    const bs = new Set(b);
    return { out: b.filter((id) => !cur.has(id)), inn: [...cur].filter((id) => !bs.has(id)) };
  };
  if (!S.selDate || monthOf(S.selDate) !== S.month) S.selDate = monthOf(today()) === S.month ? today() : from;
  const first = parse(from).getDay();
  const days = daysOf(S.month);
  const cells = [];
  // 같은 파트 동료의 근무·휴가를 날짜 옆 작은 그림으로 (기사장 등 파트 없는 관리자는 모든 휴가)
  const myPart = String(S.me.part || '').trim() === '기사장' ? '' : String(S.me.part || '').trim(); // 기사장은 파트 없음과 같이 (모든 휴가)
  const partIds = new Set(myPart ? S.staff.filter((x) => x.id !== S.me.id && String(x.part || '').trim() === myPart).map((x) => x.id) : []);
  const allLeaveView = isChief();
  // 일정 막대: 주(週)마다 여러 날을 하나의 막대로 (최대 3줄, 넘치면 그날 +n)
  const LANES = 3, slots = [...Array(first).fill(null), ...days];
  const weekBars = [], dayLanes = {}, hiddenOn = {}, lanesInWeek = [];
  for (let w = 0; w * 7 < slots.length; w++) {
    const wd = slots.slice(w * 7, w * 7 + 7);
    const real = wd.filter(Boolean); if (!real.length) { weekBars.push(''); lanesInWeek.push(0); continue; }
    const ws = real[0], we = real[real.length - 1];
    const segs = evs.filter((e) => e.start_date <= we && e.end_date >= ws)
      .map((e) => ({ e, s: e.start_date < ws ? ws : e.start_date, t: e.end_date > we ? we : e.end_date }))
      .sort((a, b) => ((a.e.scope === 'dept' ? 0 : 1) - (b.e.scope === 'dept' ? 0 : 1)) || (a.s < b.s ? -1 : a.s > b.s ? 1 : (b.t > a.t ? 1 : b.t < a.t ? -1 : 0)));
    const laneEnd = []; let html = '', used = 0;
    for (const g of segs) {
      let ln = laneEnd.findIndex((x) => x < g.s); if (ln < 0) ln = laneEnd.length;
      const c0 = wd.indexOf(g.s), c1 = wd.indexOf(g.t);
      if (ln >= LANES) { for (let k = c0; k <= c1; k++) hiddenOn[wd[k]] = (hiddenOn[wd[k]] || 0) + 1; continue; }
      laneEnd[ln] = g.t; used = Math.max(used, ln + 1);
      for (let k = c0; k <= c1; k++) dayLanes[wd[k]] = Math.max(dayLanes[wd[k]] || 0, ln + 1);
      const span = c1 - c0 + 1, contL = g.e.start_date < g.s, contR = g.e.end_date > g.t;
      html += `<span class="cal-bar ${g.e.scope === 'dept' ? 'ev-d' : 'ev-p'}${contL ? ' cl' : ''}${contR ? ' cr' : ''}" style="--c:${c0};--n:${span};--l:${ln}" title="${esc(g.e.memo)}">${esc(g.e.memo)}</span>`;
    }
    weekBars.push(html); lanesInWeek.push(used);
  }
  for (let k = 0; k < first; k++) cells.push('<div class="cal-cell empty"></div>');
  for (const d of days) {
    const ss = shifts.filter((x) => x.work_date === d);
    const mine = ss.filter((x) => x.staff_id === S.me.id);
    const bd = bloodDiff(d);
    const lv = leaves.filter((l) => l.leave_date === d);
    const myLeave = lv.some((l) => l.staff_id === S.me.id);
    const duty = ss.filter((x) => !typeOf(x.shift_type).is_blood).length;
    // 같은 파트 동료의 야간(N1·N2)과 다음날 야간 오프
    const isNight = (x) => /^N[12]$/.test(x.shift_type);
    const pNight = myPart && ss.some((x) => partIds.has(x.staff_id) && isNight(x));
    const pOff = myPart && shifts.some((x) => x.work_date === addDays(d, -1) && partIds.has(x.staff_id) && isNight(x));
    const pLeave = allLeaveView ? lv.some((l) => l.staff_id !== S.me.id) : lv.some((l) => l.staff_id !== S.me.id && (isChiefId(l.staff_id) || (myPart && partIds.has(l.staff_id))));
    cells.push(`<button class="cal-cell${d === S.selDate ? ' sel' : ''}${d === today() ? ' today' : ''}" data-day="${d}">
      <span class="cal-top"><span class="cal-num ${dayClass(d)}">${parse(d).getDate()}</span>${pLeave ? ICON_LEAVE : ''}</span>${dayLanes[d] ? `<span class="cal-evsp" style="--k:${dayLanes[d]}"></span>` : ''}
      ${mine.map((x) => `<span class="cal-me" style="background:${myColor(x.shift_type)}">${esc(x.shift_type === '병동채혈' ? '채혈' : x.shift_type)}</span>`).join('')}
      ${myLeave ? `<span class="cal-myleave" title="내 휴가">${ICON_LEAVE}<span>휴가</span></span>` : ''}
      ${hiddenOn[d] ? `<span class="cal-ev ev-more">+${hiddenOn[d]}</span>` : ''}
      <span class="cal-dots">${duty && isManager() ? `<i>${duty}</i>` : ''}${pNight ? '<b class="pn" title="같은 파트 야간">N</b>' : ''}${pOff ? '<b class="po" title="같은 파트 야간 오프">오프</b>' : ''}${allLeaveView && lv.length ? `<em>휴${lv.length}</em>` : ''}</span></button>`);
  }
  // 날짜 상세 (팝업)
  const makeDetail = (d) => {
  const ss = shifts.filter((x) => x.work_date === d).sort((a, b) => typeOf(a.shift_type).sort - typeOf(b.shift_type).sort);
  const duty = ss.filter((x) => !typeOf(x.shift_type).is_blood);
  // 병동채혈자는 프로그램의 병동채혈 가능자 순서(그날 순번)대로 표시
  const qpos = new Map(queue.filter((x) => x.work_date === d).map((x) => [x.staff_id, x.pos]));
  const bloodAll = ss.filter((x) => typeOf(x.shift_type).is_blood);
  const trainees = bloodAll.filter((x) => isTr(x.staff_id, d));
  const blood = bloodAll.filter((x) => !isTr(x.staff_id, d))
    .sort((a, b) => (qpos.get(a.staff_id) ?? 9999) - (qpos.get(b.staff_id) ?? 9999));
  const lv = leaves.filter((l) => l.leave_date === d);
  const busyIds = new Set(bloodAll.map((x) => x.staff_id));
  const leaveIds = new Set(lv.map((l) => l.staff_id));
  const wait = queue.filter((x) => x.work_date === d && !busyIds.has(x.staff_id) && !leaveIds.has(x.staff_id));
  const bd = bloodDiff(d);
  const innSet = new Set(bd.inn);
  const why = (id) => { const o = (ovr || []).find((x) => x.work_date === d && x.out_id === id); if (o) return '관리자 변경' + (o.note ? ': ' + o.note : ''); const l = lv.find((x) => x.staff_id === id); if (l) return l.kind; if (duty.some((x) => x.staff_id === id)) return '근무 ' + duty.filter((x) => x.staff_id === id).map((x) => x.shift_type).join('·'); return '변경'; };
  const pairs = [];
  for (let k = 0; k < Math.max(bd.out.length, bd.inn.length); k++) {
    const o = bd.out[k], n = bd.inn[k];
    const nd = (needs || []).find((x) => x.work_date === d);
    const reduced = nd && nd.need_leave != null && nd.need_full != null && nd.need_leave < nd.need_full;
    pairs.push(`${o ? `${esc(nameOf(o))}(${esc(why(o))})` : '—'} → ${n ? `<b>${esc(nameOf(n))}</b>` : reduced ? `<span class="muted">대체 없음 (${blood.length}명으로 진행)</span>` : '<span style="color:var(--bad)">대체자 없음</span>'}`);
  }
  const bloodWho = (x) => `${x.staff_id === S.me.id ? `<b>${esc(nameOf(x.staff_id))}</b>` : esc(nameOf(x.staff_id))}${innSet.has(x.staff_id) ? '<span class="chg">(대체)</span>' : ''}`;
  // 근무변경된 근무: 기존 근무자 → (중간에 바뀐 사람) → 지금 근무자(진하게)
  const who = (x) => {
    const path = changeChain(x);
    if (path.length > 1) return `<span class="chg">변경</span> ${path.slice(0, -1).map((id) => esc(nameOf(id))).join(' → ')} → <b>${esc(nameOf(x.staff_id))}</b>`;
    return x.staff_id === S.me.id ? `<b>${esc(nameOf(x.staff_id))}</b>` : esc(nameOf(x.staff_id));
  };
  const dayEv = evOn(d);
  const detail = `<div class="row" style="align-items:center;margin-bottom:6px"><h3 class="grow" style="margin:0">${kd(d)}</h3><button class="b sec sm" data-close type="button">닫기 ✕</button></div>
    ${dayEv.map((e) => `<div class="item row"><div class="grow">${evChip(e)} <b>${esc(e.memo)}</b>${e.start_date !== e.end_date ? `<div class="muted">${evRange(e)}</div>` : ''}</div>${e.created_by === S.me.id || isManager() || (e.scope === 'dept' && canDeptEvent()) ? `<button class="b sec sm" data-evdel="${e.id}" type="button">삭제</button>` : ''}</div>`).join('')}
    ${lv.filter((l) => l.staff_id === S.me.id && l.leave_date >= today()).map((l) => `<div class="item row"><div class="grow"><span class="chip leave">내 휴가</span> ${esc(leaveLabel(l.kind))}${l.sub_staff_id ? `<span class="muted"> · 채혈 대체 ${esc(nameOf(l.sub_staff_id))}</span>` : ''}</div><button class="b sec sm" data-lvdel="${l.id}" type="button">휴가 취소</button></div>`).join('')}
    ${duty.length ? duty.map((x) => `<div class="item row"${x.staff_id === S.me.id ? ' style="background:#FAECE7;border-radius:8px"' : ''}><span class="chip" style="background:${x.staff_id === S.me.id ? myColor(x.shift_type) : typeOf(x.shift_type).color};min-width:44px;text-align:center">${esc(x.shift_type)}</span>
      <div class="grow">${who(x)}<div class="muted">${esc(typeOf(x.shift_type).description || '')}</div></div></div>`).join('') : '<p class="muted">야간·주말 근무 없음</p>'}
    ${blood.length ? `<div class="item"><span class="chip" style="background:${typeOf(blood[0].shift_type).color}">${esc(blood[0].shift_type)} ${blood.length}명</span>
      <div style="margin-top:4px">${blood.map((x, k) => `${k + 1}.${bloodWho(x)}`).join(' ')}</div>
      ${trainees.length ? `<div style="margin-top:4px">${trainees.map((x) => `${x.staff_id === S.me.id ? `<b>${esc(nameOf(x.staff_id))}</b>` : esc(nameOf(x.staff_id))}(교육생)`).join(' ')}</div>` : ''}
      ${pairs.length ? `<div class="chg" style="margin-top:6px">채혈 변동: ${pairs.join(' · ')}</div>` : ''}
      ${wait.length ? `<div class="muted" style="margin-top:4px">대기 순번: ${wait.map((x, k) => `${k + 1}.${esc(nameOf(x.staff_id))}`).join(' ')}</div>` : ''}
      ${isManager() && d >= today() ? '<div class="row" style="margin-top:8px"><button class="b sec sm" id="bloodSub">채혈자 변경 (관리자)</button></div>' : ''}</div>` : ''}
    ${lv.length ? `<div class="item"><span class="chip leave">휴가${!allLeaveView && myPart ? ` · ${esc(myPart)} 파트` : ''}</span> ${lv.map((l) => `${esc(nameOf(l.staff_id))}(${esc(leaveLabel(l.kind))})${isChiefId(l.staff_id) ? '<span class="muted">·기사장</span>' : ''}${allLeaveView && partOf(l.staff_id) && !isChiefId(l.staff_id) ? `<span class="muted">·${esc(partOf(l.staff_id))}</span>` : ''}`).join(', ')}</div>` : ''}
  <button class="b full" data-close type="button" style="margin-top:12px">닫기</button>`;
    return { detail, blood, wait, lv, duty };
  };
  return {
    html: `<div class="card">${monthBar('am')}
      <div class="cal-head">${[...DOW].map((w, k) => `<span class="${k === 0 ? 'sun' : k === 6 ? 'sat' : ''}">${w}</span>`).join('')}</div>
      <div class="cal">${weekBars.map((b, w) => `<div class="cal-week">${cells.slice(w * 7, w * 7 + 7).join('')}${b ? `<div class="cal-bars">${b}</div>` : ''}</div>`).join('')}</div>
      <p class="muted" style="margin:8px 0 0">색 칸 = 내 근무 (<span class="cal-me" style="display:inline-block;background:${MY_NIGHT};padding:0 4px">N1</span> = 내 야간) · <span class="cal-myleave" style="display:inline-flex">${ICON_LEAVE}<span>휴가</span></span> = 내 휴가${isManager() ? ' · 숫자 = 그날 야간·주말 근무 인원' : ''}${myPart && !allLeaveView ? ` · ${ICON_LEAVE} = ${esc(myPart)} 파트 동료 휴가 · <b class="pn">N</b> = ${esc(myPart)} 파트 동료 야간 · <b class="po">오프</b> = 다음날 야간 오프` : allLeaveView ? ` · ${ICON_LEAVE} = 휴가자 있음` : ''}${allLeaveView ? ' · 휴 = 휴가자 수' : ''}${!myPart && !allLeaveView ? '<br>소속파트가 등록되면 같은 파트 동료의 야간·휴가가 표시됩니다.' : ''}<br><span class="cal-ev ev-d" style="display:inline-block">일정</span> = 진단검사의학과 일정 · <span class="cal-ev ev-p" style="display:inline-block">일정</span> = 파트 일정</p></div>`,
    mount: (v) => {
      bindMonthBar(v, 'am');
      $$('[data-day]', v).forEach((b) => b.onclick = () => {
        $$('.cal-cell.sel', v).forEach((x) => x.classList.remove('sel')); b.classList.add('sel');
        const d = S.selDate = b.dataset.day;
        const x = makeDetail(d);
        openSheet(x.detail, (el) => {
          const bs = $('#bloodSub', el); if (bs) bs.onclick = () => bloodSubSheet(d, x.blood, x.wait, x.lv, x.duty);
          $$('[data-evdel]', el).forEach((b) => b.onclick = async () => {
            if (!confirm('이 일정을 삭제할까요?')) return;
            try { await rpc('delete_event', { p_id: Number(b.dataset.evdel) }); toast('삭제했습니다'); closeSheet(); render(); } catch (err) { toast(errText(err)); }
          });
          $$('[data-lvdel]', el).forEach((b) => b.onclick = async () => {
            if (!confirm('이 날 휴가를 취소할까요?')) return;
            try { await rpc('delete_leave', { p_id: Number(b.dataset.lvdel) }); ping(); toast('휴가를 취소했습니다'); closeSheet(); render(); } catch (err) { toast(errText(err)); }
          });
        });
      });
    },
  };
}

// 관리자: 특수한 경우 병동채혈자 직접 변경 (프로그램 연동 뒤에도 유지)
function bloodSubSheet(d, blood, wait, lv, duty) {
  const busyIds = new Set(blood.map((x) => x.staff_id));
  const leaveIds = new Set(lv.map((l) => l.staff_id));
  const waitIds = wait.map((x) => x.staff_id);
  const others = S.staff.filter((x) => x.active && !busyIds.has(x.id) && !waitIds.includes(x.id))
    .sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  const tag = (id) => leaveIds.has(id) ? ' (휴가)' : duty.some((x) => x.staff_id === id) ? ` (근무 ${duty.filter((x) => x.staff_id === id).map((x) => x.shift_type).join('·')})` : '';
  openSheet(`<h3>${kd(d)} 병동채혈자 변경</h3>
    <p class="muted">휴가·근무로 인한 대체는 자동으로 됩니다. 특수한 경우에만 직접 바꾸세요. 바꾼 내용은 프로그램과 연동한 뒤에도 유지되고, 두 사람에게 알림이 갑니다.</p>
    <label>빠질 사람 (지금 채혈자)</label><select id="bo">${blood.map((x, k) => `<option value="${x.staff_id}">${k + 1}. ${esc(nameOf(x.staff_id))}</option>`).join('')}</select>
    <label>들어갈 사람</label><select id="bi">
      ${waitIds.length ? `<optgroup label="대기 순번">${waitIds.map((id, k) => `<option value="${id}">${k + 1}. ${esc(nameOf(id))}${esc(tag(id))}</option>`).join('')}</optgroup>` : ''}
      <optgroup label="그 밖의 직원">${others.map((x) => `<option value="${x.id}">${esc(x.name)}${esc(tag(x.id))}</option>`).join('')}</optgroup></select>
    <label>사유 (선택)</label><input id="bn" maxlength="100">
    <button class="b full" id="bok" style="margin-top:10px">변경</button><button class="b sec full" data-close>닫기</button>`,
  (el) => {
    $('#bok', el).onclick = async (e) => {
      const out = $('#bo', el).value, inn = $('#bi', el).value;
      if (!out || !inn) return toast('사람을 선택하세요');
      if (leaveIds.has(inn) && !confirm(`${nameOf(inn)}님은 그날 휴가입니다. 그래도 바꿀까요?`)) return;
      busy(e.target, true);
      try { await rpc('set_blood_sub', { p_date: d, p_out: out, p_in: inn, p_note: $('#bn', el).value }); ping(); closeSheet(); toast('병동채혈자를 바꿨습니다'); render(); }
      catch (err) { toast(errText(err)); busy(e.target, false); }
    };
  });
}

/* ───── 화면: 휴가 ───── */
const LEAVE_KINDS = ['연차', '오전반차', '오후반차']; // 프로그램과 같은 이름 (오후반차는 채혈 대체 없음)
const LEAVE_LABEL = { 오전반차: '반차(오전)', 오후반차: '반차(오후)', '반차(오전)': '반차(오전)', '반차(오후)': '반차(오후)' };
const leaveLabel = (k) => LEAVE_LABEL[k] || k;
async function vLeave() {
  const [from, to] = monthRange(S.month);
  const all = await getLeaves(from, to);
  const btns = [['leave', '휴가 등록', '']]
    .concat(myPartName() ? [['part', '파트 일정', 'ev-p']] : [])
    .concat(canDeptEvent() ? [['dept', '과 일정', 'ev-d']] : []);
  return {
    html: `<div class="row" style="gap:8px;margin:0 0 12px">${btns.map(([k, t, c]) => `<button class="b grow ${c ? 'evbtn ' + c : ''}" data-open="${k}" type="button" style="flex:1 1 0;min-width:0;padding-left:6px;padding-right:6px">+ ${t}</button>`).join('')}</div>
    <div class="card">${monthBar('lm')}<h3>이 달 휴가자${isChief() ? '' : myPartName() ? ` (${esc(myPartName())} 파트)` : ' (본인)'}</h3>
      ${all.length ? all.map((l) => `<div class="day"><div class="d ${dayClass(l.leave_date)}">${kd(l.leave_date)}</div><div>${leaveWho(l.staff_id)} · ${esc(leaveLabel(l.kind))}</div></div>`).join('') : '<p class="muted">이 달 휴가자가 없습니다.</p>'}
      <p class="muted" style="margin-top:8px">휴가 취소·일정 삭제는 전체 근무 달력에서 그 날짜를 눌러 할 수 있습니다.</p>
    </div>`,
    mount: (v) => {
      bindMonthBar(v, 'lm');
      $$('[data-open]', v).forEach((b) => b.onclick = () => (b.dataset.open === 'leave' ? leaveSheet() : eventSheet(b.dataset.open)));
    },
  };
}

// 휴가 등록 (팝업)
function leaveSheet() {
  openSheet(`<div class="row" style="align-items:center"><h3 class="grow" style="margin:0">휴가 등록</h3><button class="b sec sm" data-close type="button">닫기 ✕</button></div>
    <form id="lvf">
      <div class="row" style="gap:8px"><div class="grow"><label>시작일</label><input type="date" id="ld" required min="${today()}"></div>
        <div class="grow"><label>종료일</label><input type="date" id="ld2" required min="${today()}"></div></div>
      <label style="display:flex;gap:6px;align-items:center;margin-top:6px"><input type="checkbox" id="lskip" checked style="width:auto;margin:0"> 주말·공휴일 제외</label>
      <p class="muted" id="lcount" style="margin:4px 0 0"></p>
      <label>종류</label><select id="lk" required><option value="">선택하세요</option>${LEAVE_KINDS.map((k) => `<option value="${k}">${leaveLabel(k)}</option>`).join('')}</select>
      <label>메모 (선택)</label><input id="ln" maxlength="100">
      <p class="muted">${S.bloodOn ? '병동채혈 날에 휴가를 넣으면 다음 순번 대기자에게 자동으로 대체 알림이 갑니다 (오후반차는 오전 채혈을 하므로 대체 없음). ' : ''}야간·주말 근무일은 근무변경을 먼저 신청하세요.</p>
      <button class="b full" style="margin-top:8px">휴가 등록</button></form>`, (v) => {
    const leaveDates = async () => {
      const a = $('#ld', v).value, b = $('#ld2', v).value || a;
      if (!a || b < a) return [];
      const all = []; for (let d = a; d <= b && all.length < 60; d = addDays(d, 1)) all.push(d);
      if (!$('#lskip', v).checked) return all;
      let hol = new Set();
      try {
        const hs = await q(sb.from('shifts').select('work_date').gte('work_date', a).lte('work_date', b).in('shift_type', ['F1', 'F2', 'H', 'J']));
        hol = new Set(hs.map((x) => x.work_date));
      } catch { /* 공휴일 확인 실패 시 주말만 제외 */ }
      return all.filter((d) => { const w = parse(d).getDay(); return w !== 0 && w !== 6 && !hol.has(d); });
    };
    const showCount = async () => {
      if ($('#ld2', v).value < $('#ld', v).value) $('#ld2', v).value = $('#ld', v).value;
      $('#ld2', v).min = $('#ld', v).value;
      const ds = await leaveDates();
      $('#lcount', v).textContent = ds.length > 1 ? `${ds.length}일 등록 (${kd(ds[0])} ~ ${kd(ds[ds.length - 1])})` : ds.length ? '' : '등록할 날짜가 없습니다';
    };
    ['#ld', '#ld2', '#lskip'].forEach((k) => { $(k, v).onchange = showCount; });
    $('#lvf', v).onsubmit = async (e) => {
      e.preventDefault();
      if (!$('#ld', v).value) return toast('시작일을 선택하세요');
      if (!$('#ld2', v).value) return toast('종료일을 선택하세요');
      if (!$('#lk', v).value) return toast('휴가 종류를 선택하세요');
      const dates = await leaveDates();
      if (!dates.length) return toast('등록할 날짜가 없습니다. 기간을 확인하세요');
      if (dates.length > 31) return toast('한 번에 31일까지 등록할 수 있습니다');
      if (dates.length > 1 && !confirm(`${dates.length}일 휴가를 등록할까요?\n\n${dates.map(kd).join(', ')}`)) return;
      const btn = $('#lvf button.b', v); busy(btn, true);
      // 기간 전체를 한 번에 등록 → 알림도 한 번만 (본인·대체자·관리자 각각 1건)
      let ok = [], fail = [];
      try {
        const res = await rpc('add_leaves', { p_dates: dates, p_kind: $('#lk', v).value, p_note: $('#ln', v).value });
        ok = (res && res.ok) || [];
        fail = ((res && res.fail) || []).map((f) => `${kd(f.date)}: ${String(f.msg || '').replace(/^.*?ERROR:\s*/, '')}`);
      } catch (err) { busy(btn, false); return toast(errText(err)); }
      ping();
      if (fail.length) alert(`${ok.length}일 등록, ${fail.length}일은 등록하지 못했습니다.\n\n${fail.join('\n')}`);
      else toast(ok.length > 1 ? `${ok.length}일 휴가가 등록되었습니다` : '휴가가 등록되었습니다');
      closeSheet(); render();
    };
  });
}

// 파트 일정 / 과 일정 등록 (팝업)
function eventSheet(kind) {
  const dept = kind === 'dept';
  openSheet(`<div class="row" style="align-items:center"><h3 class="grow" style="margin:0">${dept ? '진단검사의학과 일정 등록' : `파트 일정 등록 · ${esc(myPartName())}`}</h3><button class="b sec sm" data-close type="button">닫기 ✕</button></div>
    <form id="evf">
      <div class="row" style="gap:8px"><div class="grow"><label>시작일</label><input type="date" name="s" required min="${today()}"></div>
        <div class="grow"><label>종료일</label><input type="date" name="e" required min="${today()}"></div></div>
      <label>일정 내용</label><input name="m" maxlength="200" required placeholder="예: 장비 점검, 회식, 교육">
      <p class="muted">${dept ? '모든 직원의 전체 근무 달력에 보입니다.' : `같은 파트(${esc(myPartName())}) 직원에게만 보입니다.`}</p>
      <button class="b full ${dept ? 'evbtn ev-d' : 'evbtn ev-p'}" style="margin-top:6px">일정 등록</button></form>`, (v) => {
    const f = $('#evf', v);
    f.s.onchange = () => { if (!f.e.value || f.e.value < f.s.value) f.e.value = f.s.value; f.e.min = f.s.value; };
    f.onsubmit = async (e) => {
      e.preventDefault();
      if (!f.s.value || !f.e.value) return toast('기간을 선택하세요');
      if (!f.m.value.trim()) return toast('일정 내용을 적어 주세요');
      const btn = $('button.full', f); busy(btn, true);
      try { await rpc('add_event', { p_scope: dept ? 'dept' : 'part', p_start: f.s.value, p_end: f.e.value, p_memo: f.m.value }); toast('일정을 등록했습니다'); closeSheet(); render(); }
      catch (err) { toast(errText(err)); busy(btn, false); }
    };
  });
}

/* ───── 화면: 근무변경 ───── */
function swapLine(r) {
  return `<b>${kd(r.give_date)} ${esc(r.give_type)}</b>: ${fromName(r.kind === 'add' ? null : r.requester_id)} → <b>${esc(nameOf(r.target_id))}</b>
    ${r.take_date ? `<br><b>${kd(r.take_date)} ${esc(r.take_type)}</b>: ${esc(nameOf(r.target_id))} → <b>${esc(nameOf(r.requester_id))}</b>` : ''}`;
}
// 근무변경을 날짜 한 줄씩으로 펼침 (맞교환은 두 날짜가 각각 한 줄)
function swapRows(list, keep) {
  const rows = [];
  for (const r of list) {
    rows.push({ r, date: r.give_date, type: r.give_type, from: r.kind === 'add' ? null : r.requester_id, to: r.target_id });
    if (r.take_date) rows.push({ r, date: r.take_date, type: r.take_type, from: r.target_id, to: r.requester_id });
  }
  return rows.filter((x) => !keep || keep(x)).sort((a, b) => a.date.localeCompare(b.date) || a.type.localeCompare(b.type));
}
function swapRowHtml(x, btns) {
  const r = x.r;
  return `<div class="day"><div class="d ${dayClass(x.date)}">${kd(x.date)}</div><div class="grow">
    <span class="chip" style="background:${typeOf(x.type).color}">${esc(x.type)}</span> ${fromName(x.from)} → <b>${esc(nameOf(x.to))}</b>
    <div class="row" style="margin-top:4px"><span class="badge s-${r.status}">${STATUS[r.status]}</span>${isManager() && r.printed_at && x.date === r.give_date ? `<span class="badge" data-unprint="${r.id}" title="누르면 출력 표시 해제" style="background:#E1F5EE;color:#0F6E56;cursor:pointer">출력됨 ${new Date(r.printed_at).toLocaleDateString('ko-KR', { month: 'numeric', day: 'numeric' })}</span>` : ''}
      <span class="muted">${r.source ? esc(r.source) : new Date(r.created_at).toLocaleDateString('ko-KR') + ' 신청'}${r.reason && !/^맞교환|^근무변경/.test(r.reason) ? ' · ' + esc(r.reason) : ''}</span>
      <span class="grow"></span>${btns || ''}</div></div></div>`;
}

async function vSwap() {
  const list = await getSwaps(400);
  const toSign = list.filter((r) => r.target_id === S.me.id && r.status === 'pending_target');
  const signBtn = (x) => x.date === x.r.give_date ? `<button class="b sm" data-sign="${x.r.id}">확인·사인</button>` : '';
  const PENDING = ['pending_target', 'pending_admin', 'pending_admin2'];
  const cancelBtn = (x) => {
    if (x.date !== x.r.give_date) return '';
    if (PENDING.includes(x.r.status) && (x.r.requester_id === S.me.id || isManager())) return `<button class="b sec sm" data-cancel="${x.r.id}">신청 취소</button>`;
    if (x.r.status === 'approved' && x.r.cancel_req_at) {
      const mine = x.r.cancel_req_by === S.me.id;
      return `<span class="badge" style="background:#FAEEDA;color:#854F0B">취소 요청 중</span>${mine ? ` <button class="b sec sm" data-withdraw="${x.r.id}">요청 철회</button>` : ''}`;
    }
    if (x.r.status === 'approved' && !isManager()) {
      return !x.r.source && [x.r.requester_id, x.r.target_id].includes(S.me.id) ? `<button class="b sec sm" data-cxreq="${x.r.id}">변경 취소 요청</button>` : '';
    }
    if (x.r.status === 'approved' && canDecideCancel()) {
      return x.r.source
        ? `<button class="b sec sm" data-cancelprog="1" title="프로그램에서 넣은 변경">변경 취소</button>`
        : `<button class="b bad sm" data-cancel="${x.r.id}" data-approved="1">변경 취소</button>`;
    }
    return '';
  };
  const printable = (r) => !['canceled', 'rejected_target', 'rejected_admin'].includes(r.status);
  const printBtn = (x) => isManager() && x.date === x.r.give_date && printable(x.r)
    ? `<label style="display:inline-flex;gap:4px;align-items:center;margin:0 6px 0 0;font-size:13px"><input type="checkbox" data-pick="${x.r.id}" style="width:auto;margin:0"> 선택</label><button class="b sec sm" data-print="${x.r.id}">출력</button>` : '';
  const pickBar = (scope, n) => isManager() && n ? `<div class="row" style="margin:4px 0 8px;flex-wrap:wrap;gap:6px"><button class="b sec sm" data-pickall="${scope}">승인된 건 모두 선택</button><button class="b sec sm" data-pickclear>선택 해제</button><span class="grow"></span><button class="b sm" data-printsel>선택한 신청서 출력 (<span class="pickn">0</span>)</button></div>` : '';
  const myRows = swapRows(list.filter((r) => r.requester_id === S.me.id || r.target_id === S.me.id), (x) => x.r.status !== 'pending_target' || x.r.target_id !== S.me.id);
  let adminCard = '';
  if (isManager()) {
    const [mf, mt] = monthRange(S.month);
    // 결재(출력)는 근무변경 '신청한 날' 기준 월로 묶음 — 표시는 근무날
    const reqDay = (r) => { const t = new Date(new Date(r.created_at).getTime() + 9 * 3600e3); return t.toISOString().slice(0, 10); };
    const rows = swapRows(list, (x) => reqDay(x.r) >= mf && reqDay(x.r) <= mt);
    const monthOk = [...new Set(rows.filter((x) => x.r.status === 'approved').map((x) => x.r.id))];
    // 근무일 기준 이 달 근무변경 명단 (승인·반영된 것)
    const workRows = swapRows(list, (x) => x.date >= mf && x.date <= mt && x.r.status === 'approved');
    const workList = `<button class="b sec full" id="workToggle" type="button" style="justify-content:space-between;display:flex;margin-top:8px">이 달 근무변경 명단 · 근무일 기준 (${workRows.length}건)<span>${S.swapWorkOpen ? '접기 ▲' : '펼치기 ▼'}</span></button>
      ${S.swapWorkOpen ? `<div style="margin-top:10px">${workRows.length ? `<div style="overflow-x:auto"><table class="t"><tr><th>근무일</th><th>근무</th><th>원래 근무자</th><th>바뀐 근무자</th></tr>
        ${workRows.map((x) => `<tr><td class="${dayClass(x.date)}" style="white-space:nowrap">${kd(x.date)}</td><td><span class="chip" style="background:${typeOf(x.type).color}">${esc(x.type)}</span></td><td>${fromName(x.from)}</td><td><b>${esc(nameOf(x.to))}</b></td></tr>`).join('')}</table></div>` : '<p class="muted">이 달 근무일에 승인·반영된 근무변경이 없습니다.</p>'}</div>` : ''}`;
    adminCard = `<div class="card" data-scope="month">${monthBar('sm')}
      <button class="b sec full" id="monthToggle" type="button" style="justify-content:space-between;display:flex">이 달 신청한 근무변경 (${rows.length}건)<span>${S.swapMonthOpen ? '접기 ▲' : '펼치기 ▼'}</span></button>
      ${S.swapMonthOpen ? `<div style="margin-top:10px">
      ${monthOk.length ? `<button class="b full" data-printmonth="${monthOk.join(',')}" style="margin:2px 0 8px">이 달 신청·승인 건 한 번에 출력 (${monthOk.length}건) — 결재용</button>` : ''}
      ${pickBar('month', rows.some((x) => printable(x.r)))}
      ${rows.length ? rows.map((x) => swapRowHtml(x, printBtn(x) + ' ' + cancelBtn(x) + (canApprove(x.r) && x.date === x.r.give_date ? ' <a class="b sm" style="text-decoration:none" href="#admin">승인하러 가기</a>' : ''))).join('') : '<p class="muted">이 달에 신청한 근무변경이 없습니다.</p>'}</div>` : ''}${workList}</div>`;
  }
  return {
    html: `<button class="b full" id="newSwap" style="margin:0 0 ${isManager() ? 8 : 12}px">+ 근무변경 신청</button>
    ${isManager() ? '<button class="b sec full" id="proxySwap" style="margin:0 0 8px">+ 관리자 정정 신청 (잘못 지정된 근무 바로잡기)</button><button class="b sec full" id="addShift" style="margin:0 0 12px">+ 근무증원 신청 (토요일 미생물·휴일 당직 인원 추가)</button>' : ''}
    ${toSign.length ? `<div class="card" style="border-color:#EF9F27"><h3>내가 사인할 요청</h3>${swapRows(toSign).map((x) => swapRowHtml(x, signBtn(x))).join('')}</div>` : ''}
    ${adminCard}
    <div class="card" data-scope="mine"><h3>내 근무변경 (날짜순)</h3>${pickBar('mine', myRows.some((x) => printable(x.r)))}${myRows.length ? myRows.map((x) => swapRowHtml(x, cancelBtn(x) + ' ' + printBtn(x))).join('') : '<p class="muted">근무변경 내역이 없습니다.</p>'}</div>`,
    mount: (v) => {
      if (isManager()) bindMonthBar(v, 'sm');
      $$('[data-printmonth]', v).forEach((b) => b.onclick = () => { const ids = new Set(b.dataset.printmonth.split(',').map(Number)); printSwaps(list.filter((r) => ids.has(r.id)), list); });
      $$('[data-print]', v).forEach((b) => b.onclick = () => printSwaps([list.find((r) => r.id === Number(b.dataset.print))], list));
      // 선택 출력: 같은 건이 두 목록에 있어도 함께 체크됨
      const picked = new Set();
      const sync = () => {
        $$('[data-pick]', v).forEach((c) => { c.checked = picked.has(Number(c.dataset.pick)); });
        $$('.pickn', v).forEach((n) => { n.textContent = picked.size; });
      };
      $$('[data-pick]', v).forEach((c) => c.onchange = () => { const id = Number(c.dataset.pick); c.checked ? picked.add(id) : picked.delete(id); sync(); });
      $$('[data-pickall]', v).forEach((b) => b.onclick = () => {
        const card = v.querySelector(`[data-scope="${b.dataset.pickall}"]`);
        $$('[data-pick]', card).forEach((c) => { const r = list.find((x) => x.id === Number(c.dataset.pick)); if (r && r.status === 'approved') picked.add(r.id); });
        sync();
      });
      $$('[data-unprint]', v).forEach((b) => b.onclick = async () => {
        if (!confirm('「출력됨」 표시를 해제할까요?')) return;
        try { await rpc('mark_swaps_printed', { p_ids: [Number(b.dataset.unprint)], p_done: false }); render(); } catch (e) { toast(errText(e)); }
      });
      $$('[data-pickclear]', v).forEach((b) => b.onclick = () => { picked.clear(); sync(); });
      $$('[data-printsel]', v).forEach((b) => b.onclick = () => {
        if (!picked.size) return toast('출력할 신청서를 선택하세요');
        printSwaps(list.filter((r) => picked.has(r.id)), list);
      });
      $('#newSwap', v).onclick = newSwapSheet;
      const px = $('#proxySwap', v); if (px) px.onclick = proxySwapSheet;
      const ad = $('#addShift', v); if (ad) ad.onclick = addShiftSheet;
      const mt = $('#monthToggle', v); if (mt) mt.onclick = () => { S.swapMonthOpen = !S.swapMonthOpen; render(); };
      const wt = $('#workToggle', v); if (wt) wt.onclick = () => { S.swapWorkOpen = !S.swapWorkOpen; render(); };
      $$('[data-sign]', v).forEach((b) => b.onclick = () => signSheet(list.find((r) => r.id === Number(b.dataset.sign))));
      $$('[data-cancel]', v).forEach((b) => b.onclick = async () => {
        const ok = b.dataset.approved
          ? confirm('승인·반영된 근무변경을 취소할까요?\n\n· 근무표가 원래 근무자로 되돌아갑니다.\n· 두 사람과 근무표작성자에게 알림이 갑니다.\n· 근무표 작성 프로그램의 [06 근무 변경]에서도 자동으로 빠집니다.')
          : confirm('이 근무변경 신청을 취소할까요?');
        if (!ok) return;
        busy(b, true);
        try { await rpc('cancel_swap', { p_id: Number(b.dataset.cancel) }); ping(); toast('취소했습니다'); refreshCounts(); render(); } catch (e) { toast(errText(e)); busy(b, false); }
      });
      $$('[data-cxreq]', v).forEach((b) => b.onclick = async () => {
        const reason = prompt('근무변경 취소 사유를 입력하세요 (필수)\n관리자가 승인하면 원래 근무로 되돌아갑니다.');
        if (reason === null) return;
        if (!reason.trim()) return toast('취소 사유를 입력하세요');
        busy(b, true);
        try { await rpc('request_cancel_swap', { p_id: Number(b.dataset.cxreq), p_reason: reason }); ping(); toast('취소를 요청했습니다. 관리자 승인 후 취소됩니다'); render(); } catch (e) { toast(errText(e)); busy(b, false); }
      });
      $$('[data-withdraw]', v).forEach((b) => b.onclick = async () => {
        if (!confirm('취소 요청을 철회할까요? 근무변경은 그대로 유지됩니다.')) return;
        try { await rpc('withdraw_cancel_swap', { p_id: Number(b.dataset.withdraw) }); toast('철회했습니다'); render(); } catch (e) { toast(errText(e)); }
      });
      $$('[data-cancelprog]', v).forEach((b) => b.onclick = () => alert('근무표 작성 프로그램에서 넣은 근무변경입니다.\n\n프로그램 [06 근무 변경]에서 이 줄을 삭제하고 저장하면, 몇 초 뒤 앱 근무표도 원래대로 돌아갑니다.'));
    },
  };
}

// 관리자 정정: 관리자(부팀장)·근무표작성자가 직원 대신 신청 → 직원 사인 없이(서명란엔 내 등록 서명) 기사장 2차 승인 후 반영
async function proxySwapSheet() {
  if (!isManager()) return;
  const notBlood = (x) => !typeOf(x.shift_type).is_blood;
  await ensureMySign();
  if (!S.mySign) return toast('관리 탭에서 내 서명을 먼저 등록하세요');
  const act = S.staff.filter((s) => s.active).sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  const opts = act.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('');
  openSheet(`<h3>관리자 정정 신청</h3>
    <p class="muted" style="margin-top:-4px">근무를 잘못 지정한 경우 직원 대신 신청합니다. 직원 사인 없이 <b>관리자(기사장) 승인 후</b> 근무표에 반영되고, 신청서 서명란에는 내 등록 서명이 들어갑니다.</p>
    <form id="pf">
    <label>직원 A (지금 근무가 잡혀 있는 사람)</label>
    <select id="pa" required><option value="">선택하세요</option>${opts}</select>
    <label>A의 근무 (바꿀 근무)</label>
    <select id="pg" required><option value="">직원 A를 먼저 선택하세요</option></select>
    <label>직원 B (그 근무를 할 사람)</label>
    <select id="pb" required><option value="">선택하세요</option>${opts}</select>
    <label>맞교환 (B의 근무를 A가 대신 할 때)</label>
    <select id="pt" required><option value="">직원 B를 먼저 선택하세요</option></select>
    <label>정정 사유 (필수)</label>
    <textarea id="pr" maxlength="300" rows="2" placeholder="예: 근무표 작성 시 오입력"></textarea>
    <div class="row" style="align-items:center;gap:8px;margin:8px 0"><span class="muted">서명</span><img src="${S.mySign}" alt="내 서명" style="height:40px;border:1px solid var(--line);border-radius:6px;background:#fff"></div>
    <button class="b full">정정 신청하기</button><button class="b sec full" type="button" data-close>닫기</button></form>`,
  (el) => {
    const load = async (who, sel, first) => {
      sel.innerHTML = '<option value="">불러오는 중…</option>';
      const ts = (await getShifts(today(), addDays(today(), 120), who).catch(() => [])).filter(notBlood);
      sel.innerHTML = '<option value="">선택하세요</option>' + (first || '') + ts.map((s) => `<option value="${s.id}">${kd(s.work_date)} ${esc(s.shift_type)}</option>`).join('');
    };
    $('#pa', el).onchange = (e) => { const g = $('#pg', el); if (!e.target.value) { g.innerHTML = '<option value="">직원 A를 먼저 선택하세요</option>'; return; } load(e.target.value, g); };
    $('#pb', el).onchange = (e) => { const t = $('#pt', el); if (!e.target.value) { t.innerHTML = '<option value="">직원 B를 먼저 선택하세요</option>'; return; } load(e.target.value, t, '<option value="none">맞교환 없음 (B가 A 근무만 대신)</option>'); };
    $('#pf', el).onsubmit = async (e) => {
      e.preventDefault();
      const a = $('#pa', el).value, g = $('#pg', el).value, b = $('#pb', el).value, t = $('#pt', el).value, r = $('#pr', el).value.trim();
      if (!a || !g) return toast('직원 A와 바꿀 근무를 선택하세요');
      if (!b) return toast('직원 B를 선택하세요');
      if (a === b) return toast('A와 B는 다른 직원이어야 합니다');
      if (!t) return toast('맞교환 여부를 선택하세요');
      if (!r) { $('#pr', el).focus(); return toast('정정 사유를 입력하세요'); }
      const gt = $('#pg', el).selectedOptions[0].textContent;
      let msg = `${gt}: ${nameOf(a)} → ${nameOf(b)}`;
      if (t !== 'none') msg += `\n${$('#pt', el).selectedOptions[0].textContent}: ${nameOf(b)} → ${nameOf(a)}`;
      if (!confirm(msg + '\n\n관리자 정정으로 신청할까요? (관리자(기사장) 승인 후 반영)')) return;
      const btn = $('#pf button.b:not(.sec)', el); busy(btn, true);
      try {
        await rpc('admin_request_swap', { p_give_shift: Number(g), p_target: b, p_take_shift: t === 'none' ? null : Number(t), p_reason: r });
        ping(); closeSheet(); toast('정정 신청했습니다. 관리자(기사장) 승인 후 반영됩니다'); refreshCounts(); render();
      } catch (err) { toast(errText(err)); busy(btn, false); }
    };
  });
}

// 근무증원: 토요일 미생물(K, L 다음 K2, L2, K3 …), 휴일 당직(F1, F2 다음 F3, F4 …) 인원 추가 → 기사장 승인 후 반영
async function addShiftSheet() {
  if (!isManager()) return;
  await ensureMySign();
  if (!S.mySign) return toast('관리 탭에서 내 서명을 먼저 등록하세요');
  const act = S.staff.filter((s) => s.active).sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  openSheet(`<h3>근무증원 신청</h3>
    <p class="muted" style="margin-top:-4px">정해진 인원보다 1명 더 근무가 필요할 때 씁니다. <b>관리자(기사장) 승인 후</b> 근무표와 근무표 작성 프로그램에 함께 반영되고, 당직근태보고서에는 미생물은 H, 휴일 당직은 평일 공휴일 D·주말 WD로 들어갑니다.</p>
    <form id="af">
    <label>날짜</label><input type="date" id="adt" required min="${today()}">
    <label>구분</label>
    <select id="afam" required><option value="">선택하세요</option><option value="micro">토요일 미생물 (K·L → K2, L2 …)</option><option value="hol">휴일 당직 (F1·F2 → F3, F4 …)</option></select>
    <div id="anext" class="muted" style="margin:6px 0"></div>
    <label>증원할 직원</label>
    <select id="ast" required><option value="">선택하세요</option>${act.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select>
    <label>증원 사유 (필수)</label>
    <textarea id="ar" maxlength="300" rows="2" placeholder="예: 검체 증가로 인원 추가"></textarea>
    <div class="row" style="align-items:center;gap:8px;margin:8px 0"><span class="muted">서명</span><img src="${S.mySign}" alt="내 서명" style="height:40px;border:1px solid var(--line);border-radius:6px;background:#fff"></div>
    <button class="b full">증원 신청하기</button><button class="b sec full" type="button" data-close>닫기</button></form>`,
  (el) => {
    const nextCode = async () => {
      const d = $('#adt', el).value, f = $('#afam', el).value, box = $('#anext', el);
      if (!d || !f) { box.textContent = ''; return; }
      const w = parse(d).getDay(), hol = S.holidays && S.holidays.has(d);
      if (f === 'micro' && w !== 6) { box.textContent = '미생물 증원은 토요일만 할 수 있습니다.'; return; }
      if (f === 'hol' && !(w === 0 || hol)) { box.textContent = '휴일 당직 증원은 일요일·공휴일만 할 수 있습니다.'; return; }
      const ss = await getShifts(d, d).catch(() => []), used = new Set(ss.map((x) => x.shift_type));
      let code;
      if (f === 'micro') { let i = 2; const c = (k) => (k % 2 ? 'L' : 'K') + (Math.floor(k / 2) + 1); while (used.has(c(i))) i++; code = c(i); }
      else { let n = 3; while (used.has('F' + n)) n++; code = 'F' + n; }
      const fam = ss.filter((x) => (f === 'micro' ? /^[KL]\d*$/ : /^F\d+$/).test(x.shift_type)).sort((a, b) => a.shift_type.localeCompare(b.shift_type));
      box.innerHTML = `지금 ${fam.length ? fam.map((x) => `${esc(x.shift_type)} ${esc(nameOf(x.staff_id))}`).join(', ') : '배정 없음'} → 추가 근무코드 <b>${code}</b>`;
    };
    $('#adt', el).onchange = nextCode; $('#afam', el).onchange = nextCode;
    $('#af', el).onsubmit = async (e) => {
      e.preventDefault();
      const d = $('#adt', el).value, f = $('#afam', el).value, st = $('#ast', el).value, r = $('#ar', el).value.trim();
      if (!d) return toast('날짜를 선택하세요');
      if (!f) return toast('구분을 선택하세요');
      if (!st) return toast('증원할 직원을 선택하세요');
      if (!r) { $('#ar', el).focus(); return toast('증원 사유를 입력하세요'); }
      const btn = $('#af button.b:not(.sec)', el); busy(btn, true);
      try {
        const res = await rpc('admin_add_shift', { p_date: d, p_family: f, p_staff: st, p_reason: r });
        ping(); closeSheet(); toast(`${kd(d)} ${res && res.code ? res.code : ''} 증원 신청했습니다. 관리자(기사장) 승인 후 반영됩니다`); refreshCounts(); render();
      } catch (err) { toast(errText(err)); busy(btn, false); }
    };
  });
}

async function newSwapSheet() {
  const notBlood = (x) => !typeOf(x.shift_type).is_blood; // 병동채혈은 근무변경 대상 아님
  const mineShifts = await getShifts(today(), addDays(today(), 120), S.me.id).then((a) => a.filter(notBlood)).catch((e) => { toast(errText(e)); return null; });
  if (!mineShifts) return;
  if (!mineShifts.length) return toast('변경할 수 있는 예정 근무가 없습니다');
  const others = S.staff.filter((s) => s.active && s.id !== S.me.id);
  await ensureMySign();
  openSheet(`<h3>근무변경 신청</h3><form id="sf">
    <label>내 근무 (넘길 근무)</label>
    <select id="give" required><option value="">선택하세요</option>${mineShifts.map((s) => `<option value="${s.id}">${kd(s.work_date)} ${esc(s.shift_type)}</option>`).join('')}</select>
    <label>상대방</label>
    <select id="tgt" required><option value="">선택하세요</option>${others.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select>
    <label>맞교환 (상대방 근무를 내가 대신 할 때)</label>
    <select id="take" required><option value="">상대방을 먼저 선택하세요</option></select>
    <label>당직 변경 사유 (필수)</label><select id="rsnPick"><option value="">저장된 사유 불러오기</option>${REASON_PRESETS.map((x) => `<option>${esc(x)}</option>`).join('')}</select>
    <textarea id="rsn" maxlength="300" rows="2" style="margin-top:6px"></textarea>
    ${autoSigBlock('sg1')}
    <button class="b full">신청하기</button><button class="b sec full" type="button" data-close>닫기</button></form>`,
  (el) => {
    const pad = mountAutoSig(el, 'sg1');
    $('#rsnPick', el).onchange = (e) => { if (e.target.value) $('#rsn', el).value = e.target.value; };
    $('#tgt', el).onchange = async (e) => {
      const sel = $('#take', el); sel.innerHTML = '<option value="">상대방을 먼저 선택하세요</option>';
      if (!e.target.value) return;
      const ts = (await getShifts(today(), addDays(today(), 120), e.target.value).catch(() => [])).filter(notBlood);
      sel.innerHTML = '<option value="">선택하세요</option><option value="none">맞교환 없음 (근무만 넘김)</option>' + ts.map((s) => `<option value="${s.id}">${kd(s.work_date)} ${esc(s.shift_type)}</option>`).join('');
    };
    $('#sf', el).onsubmit = async (e) => {
      e.preventDefault();
      if (!$('#give', el).value) return toast('넘길 내 근무를 선택하세요');
      if (!$('#tgt', el).value) return toast('상대방을 선택하세요');
      if (!$('#take', el).value) return toast('맞교환 여부를 선택하세요');
      if (!$('#rsn', el).value.trim()) { $('#rsn', el).focus(); return toast('당직 변경 사유를 입력하세요'); }
      if (pad.isEmpty()) return toast('사인을 해주세요');
      const btn = $('#sf button.b:not(.sec)', el); busy(btn, true);
      try {
        await rpc('request_swap', {
          p_give_shift: Number($('#give', el).value), p_target: $('#tgt', el).value,
          p_take_shift: $('#take', el).value && $('#take', el).value !== 'none' ? Number($('#take', el).value) : null, p_reason: $('#rsn', el).value, p_sign: pad.data(),
        });
        await pad.remember();
        ping(); closeSheet(); toast('신청했습니다. 상대방에게 알림이 갔습니다'); render();
      } catch (err) { toast(errText(err)); busy(btn, false); }
    };
  });
}

async function signSheet(r) {
  if (!r) return;
  await ensureMySign();
  openSheet(`<h3>근무변경 확인</h3>
    <div class="card">${swapLine(r)}${r.reason ? `<div class="muted" style="margin-top:6px">사유: ${esc(r.reason)}</div>` : ''}
      <div class="muted" style="margin-top:8px">신청자 사인</div><img class="sigimg" src="${r.requester_sign}" alt="신청자 사인"></div>
    <p class="muted">동의하면 [동의·사인]을 누르세요. 관리자가 승인하면 근무표에 반영됩니다.</p>
    ${autoSigBlock('sg2')}
    <div class="row" style="margin-top:10px"><button class="b ok grow" id="acc">동의·사인</button><button class="b bad grow" id="rej">거절</button></div>
    <button class="b sec full" data-close>닫기</button>`,
  (el) => {
    const pad = mountAutoSig(el, 'sg2');
    $('#acc', el).onclick = async (e) => {
      if (pad.isEmpty()) return toast('사인을 해주세요');
      busy(e.target, true);
      try { await rpc('sign_swap', { p_id: r.id, p_accept: true, p_sign: pad.data() }); await pad.remember(); ping(); closeSheet(); toast('사인했습니다. 관리자 승인 대기 중입니다'); refreshCounts(); render(); }
      catch (err) { toast(errText(err)); busy(e.target, false); }
    };
    $('#rej', el).onclick = async (e) => {
      if (!confirm('이 요청을 거절할까요?')) return;
      busy(e.target, true);
      try { await rpc('sign_swap', { p_id: r.id, p_accept: false, p_sign: null }); ping(); closeSheet(); toast('거절했습니다'); refreshCounts(); render(); }
      catch (err) { toast(errText(err)); busy(e.target, false); }
    };
  });
}

/* ───── 화면: 관리 ───── */
// 모든 사용자: 병동채혈 보기·알림 (본인만)
function bloodViewCard() {
  const mine = !S.me || S.me.blood_view !== false;
  return `<div class="card"><h3>병동채혈 사용</h3>
    <label style="display:flex;gap:10px;align-items:center;font-size:15px"><input type="checkbox" id="myBlood" style="width:22px;height:22px;margin:0" ${mine ? 'checked' : ''}> 병동채혈 근무·변동·알림 보기</label>
    <p class="muted">끄면 <b>내 화면</b>에서 병동채혈 근무·대기 순번·채혈 변동이 보이지 않고, 병동채혈 알림도 오지 않습니다. 다른 사람에게는 영향이 없습니다.${S.bloodGlobal ? '' : '<br><b>지금은 관리자가 병동채혈 기능 전체를 꺼 두었습니다.</b>'}</p></div>`;
}
// 글자 크기 (이 폰·PC에만 저장) — 섹션별
const FS_KEY = 'geunmu-fs';
const FS_ITEMS = [
  ['body', '전체 글씨 (목록·본문)', 13, 22, 16],
  ['tab', '위쪽 메뉴(탭) 글씨', 12, 20, 15],
  ['num', '달력 날짜 숫자', 11, 22, 14],
  ['item', '달력 근무·일정·휴가 글씨', 9, 16, 11],
];
function fsLoad() { try { return JSON.parse(localStorage.getItem(FS_KEY) || '{}') || {}; } catch { return {}; } }
function fsApply(v = fsLoad()) { FS_ITEMS.forEach(([k, , , , def]) => document.documentElement.style.setProperty('--fs-' + k, (Number(v[k]) || def) + 'px')); }
fsApply();
function fontCard() {
  return `<div class="card row" id="fontCard" style="align-items:center"><div class="grow"><b>글자 크기</b><div class="muted">이 기기에만 적용됩니다.</div></div><button class="b sec" id="fsOpen" type="button">조절하기</button></div>`;
}
function fontSheet() {
  const v0 = fsLoad();
  openSheet(`<div class="row" style="align-items:center"><h3 class="grow" style="margin:0">글자 크기</h3><button class="b sec sm" data-close type="button">닫기 ✕</button></div>
    <p class="muted">움직이면 바로 바뀝니다. 이 기기에만 저장됩니다.</p>
    ${FS_ITEMS.map(([k, label, min, max, def]) => `<label style="display:flex;justify-content:space-between;margin-top:12px"><span>${label}</span><b id="fsv-${k}">${Number(v0[k]) || def}</b></label>
      <div class="row" style="align-items:center;gap:8px"><button class="b sec sm" data-fsstep="${k}" data-d="-1" type="button">−</button>
      <input type="range" data-fs="${k}" min="${min}" max="${max}" step="1" value="${Number(v0[k]) || def}" style="flex:1">
      <button class="b sec sm" data-fsstep="${k}" data-d="1" type="button">+</button></div>`).join('')}
    <div class="row" style="gap:8px;margin-top:14px"><button class="b sec" id="fsReset" type="button">기본 크기로</button><button class="b grow" data-close type="button">완료</button></div>`, (v) => {
    const set = (k, val) => {
      const o = fsLoad(); o[k] = Number(val); try { localStorage.setItem(FS_KEY, JSON.stringify(o)); } catch { /* 저장 안 됨 */ }
      $('#fsv-' + k, v).textContent = val; fsApply(o);
    };
    $$('[data-fs]', v).forEach((r) => { r.oninput = () => set(r.dataset.fs, r.value); });
    $$('[data-fsstep]', v).forEach((b) => b.onclick = () => {
      const r = $(`[data-fs="${b.dataset.fsstep}"]`, v);
      r.value = Math.min(Number(r.max), Math.max(Number(r.min), Number(r.value) + Number(b.dataset.d))); set(r.dataset.fs, r.value);
    });
    $('#fsReset', v).onclick = () => {
      try { localStorage.removeItem(FS_KEY); } catch { /* 무시 */ } fsApply({});
      FS_ITEMS.forEach(([k, , , , def]) => { $(`[data-fs="${k}"]`, v).value = def; $('#fsv-' + k, v).textContent = def; });
    };
  });
}
function bindFont(v) {
  const b = $('#fsOpen', v); if (b) b.onclick = fontSheet;
}
// 내 서명: 모든 직원이 한 번 등록 → 근무변경 신청·동의에 자동, 관리자는 신청서 결재란에도 사용
const isApprover = () => S.me && ['approver1', 'approver2', 'writer'].includes(S.me.role);
function mySignCard() {
  return `<div class="card" id="mySignCard"><h3>내 서명 등록</h3>
    <p class="muted">한 번 등록하면 근무변경을 신청하거나 동의할 때 이 서명이 자동으로 붙습니다.${isApprover() ? ` 당직변경신청서 결재란(${S.me.role === 'approver2' ? '기사장' : '부팀장'})에도 이 서명이 들어갑니다.` : ''}</p>
    <div id="mySignNow" class="muted">불러오는 중…</div>
    <div id="mySignPad" style="display:none">${sigBlock('mySig')}</div>
    <div class="row" style="margin-top:8px"><button class="b" id="mySignNew">서명 새로 쓰기</button><button class="b" id="mySignSave" style="display:none">이 서명으로 등록</button><button class="b sec" id="mySignDel">등록 서명 삭제</button></div></div>`;
}
function bindMySign(v) {
  if (!$('#mySignCard', v)) return;
  let pad = null;
  const show = async () => {
    S.mySign = undefined; await ensureMySign();
    $('#mySignNow', v).innerHTML = S.mySign ? `현재 등록된 서명:<br><img src="${S.mySign}" alt="내 서명" style="height:56px;background:#fff;border:1px solid #ddd;border-radius:6px;margin-top:4px">` : '등록된 서명이 없습니다. [서명 새로 쓰기]를 눌러 등록하세요.';
    $('#mySignDel', v).style.display = S.mySign ? '' : 'none';
  };
  show();
  $('#mySignNew', v).onclick = () => {
    $('#mySignPad', v).style.display = ''; $('#mySignNew', v).style.display = 'none'; $('#mySignSave', v).style.display = '';
    if (!pad) pad = mountSig(v, 'mySig');
  };
  $('#mySignSave', v).onclick = async (e) => {
    if (!pad || pad.isEmpty()) { toast('서명을 해 주세요'); return; }
    busy(e.target, true);
    try {
      await rpc('set_my_approval_sign', { p_sign: pad.data() }); pad.clear(); toast('내 서명을 등록했습니다');
      $('#mySignPad', v).style.display = 'none'; $('#mySignNew', v).style.display = ''; $('#mySignSave', v).style.display = 'none'; show();
    } catch (err) { toast(errText(err)); }
    busy(e.target, false);
  };
  $('#mySignDel', v).onclick = async () => {
    if (!confirm('등록된 서명을 삭제할까요? (다음 근무변경부터 직접 서명해야 합니다)')) return;
    try { await rpc('set_my_approval_sign', { p_sign: null }); toast('삭제했습니다'); show(); } catch (err) { toast(errText(err)); }
  };
}
function bindBloodView(v) {
  const c = $('#myBlood', v); if (!c) return;
  c.onchange = async () => {
    try { await rpc('set_my_blood_view', { p_on: c.checked }); S.me.blood_view = c.checked; S.bloodOn = S.bloodGlobal && c.checked; toast(c.checked ? '병동채혈을 켰습니다' : '병동채혈을 껐습니다'); }
    catch (e) { c.checked = !c.checked; toast(errText(e)); }
  };
}

async function vAdmin() {
  if (!isAdmin()) { await loadBase(); return { html: mySignCard() + bloodViewCard() + fontCard(), mount: (v) => { bindMySign(v); bindBloodView(v); bindFont(v); } }; }
  // 관리자(기사장): 승인만, 나머지는 직원과 같음
  const onlyApprove = !isManager();
  const tabs = onlyApprove ? [['pending', '승인']] : [['pending', '승인'], ['staff', '직원·권한'], ['types', '근무유형'], ['settings', '설정·알림 테스트']];
  if (!tabs.some(([k]) => k === S.adminTab)) S.adminTab = 'pending';
  const head = (onlyApprove ? '' : `<div class="card" style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><div class="grow"><b>근무표 작성 프로그램</b><div class="muted">근무 생성·변경·휴가·결재문서·당직근태. 저장하면 앱과 캘린더에 바로 반영됩니다. (PC 권장)</div></div>
      <a class="b" style="text-decoration:none" href="admin/" target="_blank" rel="noopener">프로그램 열기</a></div>`) + `
    <div class="row" style="margin-bottom:10px">${tabs.map(([k, l]) => `<button class="b sm ${S.adminTab === k ? '' : 'sec'}" data-at="${k}">${l}${k === 'pending' && S.counts.admin ? ` (${S.counts.admin})` : ''}</button>`).join('')}</div>`;
  const body = await ({ pending: aPending, staff: aStaff, types: aTypes, settings: aSettings }[S.adminTab])();
  return {
    html: head + body.html + (S.adminTab === 'pending' ? mySignCard() : '') + (S.adminTab === 'settings' || S.adminTab === 'pending' ? bloodViewCard() + fontCard() : ''),
    mount: (v) => { $$('[data-at]', v).forEach((b) => b.onclick = () => { S.adminTab = b.dataset.at; render(); }); body.mount && body.mount(v); bindBloodView(v); bindMySign(v); bindFont(v); },
  };
}

async function aPending() {
  const list = await getSwaps(120);
  const mine = list.filter(canApprove);
  const others = list.filter((r) => ['pending_admin', 'pending_admin2'].includes(r.status) && !canApprove(r));
  const wait = list.filter((r) => r.status === 'pending_target');
  const cxReq = list.filter((r) => r.status === 'approved' && r.cancel_req_at);
  const roleNote = S.me.role === 'writer' && hasRole('approver1')
    ? '<p class="muted">근무표작성자는 승인하지 않습니다. 진행 상황만 볼 수 있습니다.</p>' : '';
  const signs = (r) => `<div class="row" style="margin:6px 0">${[['신청자', r.requester_sign], ['상대자', r.target_sign], ['1차', r.approve1_sign]].filter((x) => x[1]).map(([l, src]) => `<span class="muted">${l}</span><img class="sigimg" src="${src}" alt="">`).join('')}</div>`;
  const item = (r, btns) => `<div class="item"><div>${swapLine(r)}</div><span class="badge s-${r.status}">${STATUS[r.status]}</span>
    ${r.approve1_by ? `<span class="muted"> 1차 승인: ${esc(nameOf(r.approve1_by))}</span>` : ''}
    ${r.reason ? `<div class="muted">사유: ${esc(r.reason)}</div>` : ''}${signs(r)}
    <div class="row">${isManager() ? `<button class="b sec sm" data-print="${r.id}">신청서 출력</button>` : ''}<span class="grow"></span>${btns || ''}</div></div>`;
  return {
    html: `<div class="card"><h3>내가 승인할 근무변경 (${mine.length})</h3>${roleNote}
      ${mine.length ? mine.map((r) => item(r, `<button class="b ok sm" data-ok="${r.id}">${r.status === 'pending_admin2' || !has2nd() ? '최종 승인' : '1차 승인'}</button><button class="b bad sm" data-no="${r.id}">반려</button>`)).join('') : '<p class="muted">없습니다.</p>'}</div>
      ${isManager() ? `      <div class="card" style="${cxReq.length ? 'border-color:#EF9F27' : ''}"><h3>근무변경 취소 요청 (${cxReq.length})</h3>
      ${cxReq.length ? cxReq.map((r) => `<div class="item"><div>${swapLine(r)}</div>
        <div class="muted">요청: ${esc(nameOf(r.cancel_req_by))} · ${new Date(r.cancel_req_at).toLocaleDateString('ko-KR')} · 사유: ${esc(r.cancel_req_reason || '')}</div>
        ${canDecideCancel() ? `<div class="row" style="margin-top:6px"><span class="grow"></span><button class="b ok sm" data-cxok="${r.id}">취소 승인</button><button class="b bad sm" data-cxno="${r.id}">반려</button></div>` : '<p class="muted">관리자(부팀장)가 처리합니다.</p>'}</div>`).join('') : '<p class="muted">없음</p>'}</div>
      <div class="card"><h3>다른 승인 단계 진행 중 (${others.length})</h3>${others.length ? others.map((r) => item(r)).join('') : '<p class="muted">없음</p>'}</div>
      <div class="card"><h3>상대방 사인 대기 (${wait.length})</h3>
      ${wait.length ? wait.map((r) => `<div class="item">${swapLine(r)} <button class="b sec sm" data-cx="${r.id}">대신 취소</button></div>`).join('') : '<p class="muted">없음</p>'}</div>
      <div class="card"><h3>승인 구조</h3><p class="muted">1차 승인: 관리자(부팀장) ${S.staff.filter((x) => x.active && x.role === 'approver1').map((x) => esc(x.name)).join(', ') || '— 없음(근무표작성자가 대신 승인)'}<br>
      2차 승인: 관리자(기사장) ${S.staff.filter((x) => x.active && x.role === 'approver2').map((x) => esc(x.name)).join(', ') || '— 없음 (1차 승인이 최종 승인, 신청서 2차 칸은 비움)'}</p></div>` : ''}`,
    mount: (v) => {
      $$('[data-print]', v).forEach((b) => b.onclick = () => printSwaps([list.find((r) => r.id === Number(b.dataset.print))], list));
      $$('[data-cxok]', v).forEach((b) => b.onclick = async () => {
        if (!confirm('취소를 승인할까요?\n근무표가 원래 근무자로 되돌아가고, 두 사람에게 알림이 갑니다.')) return;
        busy(b, true);
        try { await rpc('decide_cancel_swap', { p_id: Number(b.dataset.cxok), p_ok: true, p_note: null }); ping(); toast('취소했습니다. 근무표를 원래대로 되돌렸습니다'); refreshCounts(); render(); } catch (e) { toast(errText(e)); busy(b, false); }
      });
      $$('[data-cxno]', v).forEach((b) => b.onclick = async () => {
        const note = prompt('반려 사유 (선택)'); if (note === null) return;
        try { await rpc('decide_cancel_swap', { p_id: Number(b.dataset.cxno), p_ok: false, p_note: note }); ping(); toast('취소 요청을 반려했습니다'); refreshCounts(); render(); } catch (e) { toast(errText(e)); }
      });
      $$('[data-ok]', v).forEach((b) => b.onclick = async () => {
        const r = list.find((x) => x.id === Number(b.dataset.ok)); if (!r) return;
        const final = r.status === 'pending_admin2' || !has2nd();
        if (!confirm(`${nameOf(r.requester_id)} → ${nameOf(r.target_id)}\n${kd(r.give_date)} ${r.give_type}${r.take_date ? ` / ${kd(r.take_date)} ${r.take_type}` : ''}\n\n${final ? '최종 승인하면 근무표에 바로 반영됩니다.' : '1차 승인 후 기사장에게 2차 승인 요청이 갑니다.'}\n승인할까요?`)) return;
        busy(b, true);
        try {
          const res = await rpc('decide_swap', { p_id: r.id, p_approve: true, p_note: '', p_sign: null });
          ping(); toast(res === 'approved' ? '최종 승인되어 근무표에 반영했습니다' : '1차 승인했습니다. 2차 승인 요청을 보냈습니다');
          refreshCounts(); render();
        } catch (err) { toast(errText(err)); busy(b, false); }
      });
      $$('[data-no]', v).forEach((b) => b.onclick = async () => {
        const note = prompt('반려 사유 (선택)'); if (note === null) return;
        try { await rpc('decide_swap', { p_id: Number(b.dataset.no), p_approve: false, p_note: note, p_sign: null }); ping(); toast('반려했습니다'); refreshCounts(); render(); } catch (e) { toast(errText(e)); }
      });
      $$('[data-cx]', v).forEach((b) => b.onclick = async () => {
        if (!confirm('이 신청을 취소할까요?')) return;
        try { await rpc('cancel_swap', { p_id: Number(b.dataset.cx) }); ping(); toast('취소했습니다'); render(); } catch (e) { toast(errText(e)); }
      });
    },
  };
}

function approveSheet(r) {
  if (!r) return;
  const final = r.status === 'pending_admin2' || !has2nd();
  openSheet(`<h3>${final ? '최종 승인' : '1차 승인'}</h3>
    <div class="card">${swapLine(r)}${r.reason ? `<div class="muted">사유: ${esc(r.reason)}</div>` : ''}</div>
    <p class="muted">${final ? '승인하면 근무표에 바로 반영되고 당사자에게 알림이 갑니다.' : '1차 승인 후 관리자(기사장)에게 2차 승인 요청이 갑니다.'}</p>
    <label>메모 (선택)</label><input id="apn" maxlength="200">
    <button class="b ok full" id="apok" style="margin-top:10px">${final ? '최종 승인·반영' : '1차 승인'}</button><button class="b sec full" data-close>닫기</button>`,
  (el) => {
    $('#apok', el).onclick = async (e) => {
      busy(e.target, true);
      try {
        const res = await rpc('decide_swap', { p_id: r.id, p_approve: true, p_note: $('#apn', el).value, p_sign: null });
        ping(); closeSheet(); toast(res === 'approved' ? '최종 승인되어 근무표에 반영했습니다' : '1차 승인했습니다. 2차 승인 요청을 보냈습니다');
        refreshCounts(); render();
      } catch (err) { toast(errText(err)); busy(e.target, false); }
    };
  });
}

async function aSettings() {
  const ast = await rpc('admin_alert_status').catch(() => null);
  const feed = await rpc('blood_feed_admin', { p_action: 'get' }).catch(() => null);
  const usage = S.me.role === 'approver1' ? await rpc('admin_db_usage').catch(() => null) : null;
  const mb = (b) => (Number(b) / 1048576).toFixed(1) + 'MB';
  const TN = { swap_requests: '근무변경 신청(서명 포함)', outbox: '알림 기록', shifts: '근무', leaves: '휴가', staff: '직원', approval_signs: '내 서명', change_log: '변경 기록', events: '일정', push_subs: '알림 폰', blood_queue: '채혈 대기 순번', blood_base: '채혈 원래 명단', blood_noted: '채혈 알림 기록', app_settings: '설정', program_state: '근무표 프로그램 저장', holidays: '공휴일', shift_types: '근무유형' };
  const usageCard = usage ? `<div class="card"><h3>서버 사용량</h3>
      <p>데이터베이스 <b>${mb(usage.db_bytes)}</b> / 무료 한도 500MB (<b>${(usage.db_bytes / (500 * 1048576) * 100).toFixed(1)}%</b>)</p>
      <div style="height:10px;background:#eee;border-radius:99px;overflow:hidden"><div style="height:100%;width:${Math.min(100, usage.db_bytes / (500 * 1048576) * 100).toFixed(1)}%;background:${usage.db_bytes > 400 * 1048576 ? '#A32D2D' : '#534AB7'}"></div></div>
      <p class="muted" style="margin-top:8px">큰 순서: ${(usage.tables || []).map((t) => `${esc(TN[t.name] || t.name)} ${mb(t.bytes)}`).join(' · ')}</p>
      <p class="muted">데이터베이스 기본 구조(로그인·시스템 표)가 약 10~20MB를 차지합니다. 전송량 등 다른 사용량은 Supabase 대시보드 → Usage에서 봅니다.</p></div>` : '';
  const active = S.staff.filter((x) => x.active);
  return {
    html: `<div class="card"><h3>병동채혈 (전체 직원)</h3>
      <label style="display:flex;gap:10px;align-items:center;margin:0"><input type="checkbox" id="bloodOn" style="width:auto" ${S.bloodGlobal ? 'checked' : ''}> <b>병동채혈 사용</b></label>
      <p class="muted">체크하면 병동채혈자·채혈 변동·대기 순번이 근무표에 보이고, 휴가 시 자동 대체와 채혈 알림(전날 17시, 대체·변경 알림)이 동작합니다. 체크를 끄면 모두 숨기고 채혈 알림도 보내지 않습니다. (채혈 데이터는 지워지지 않습니다)</p></div>
    <div class="card"><h3>당직 변경 신청서 (인쇄)</h3>
      <p class="muted">근태관리 프로그램의 당직변경신청서와 같은 양식으로 인쇄됩니다. 결재란: 부팀장(1차 승인자) · 기사장(2차 승인자) · 아래 3번째 결재자(종이에 직접 서명).</p>
      ${(() => { const cf = formConf(); const f = (k, label, v, ph) => `<label class="muted" style="display:block;margin-top:6px">${label}<input data-form="${k}" value="${esc(v)}" placeholder="${esc(ph || '')}"></label>`;
        return f('form_dept', '하단 로고 옆 글자 (비우면 로고만)', cf.dept) + f('form_docno', '문서번호 형식 (yy·mm·dd = 신청일)', cf.docno) + f('form_page', '왼쪽 위 쪽번호', cf.page)
          + f('form_a1_name', '부팀장 이름 (1차 승인자가 앱에 없을 때)', cf.a1Name) + f('form_a2_name', '기사장 이름 (2차 승인자가 앱에 없을 때)', cf.a2Name)
          + `<label style="display:flex;gap:8px;align-items:center;margin-top:8px"><input type="checkbox" id="formChiefOn" style="width:auto" ${cf.chiefOn ? 'checked' : ''}> 3번째 결재란 사용</label>`
          + f('form_chief_role', '3번째 결재자 직함', cf.chiefRole) + f('form_chief_name', '3번째 결재자 이름', cf.chiefName); })()}
      <div class="row" style="margin-top:8px"><button class="b" id="formSave">신청서 설정 저장</button></div></div>
    <div class="card"><h3>알림 테스트</h3>
      <div class="row"><button class="b" id="tpAll">전체에게 테스트 알림 보내기</button></div>
      <div class="row" style="margin-top:8px"><select id="tpOne" class="grow">${active.map((x) => `<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select><button class="b sec" id="tpGo">이 사람에게 보내기</button></div>
      ${alertStatusCard(ast)}</div>
    ${usageCard}
    ${feed ? `<div class="card"><h3>외부 연동 — 병동채혈 명단 (읽기 전용)</h3>
      <p class="muted">다른 과·다른 앱이 날짜별 병동채혈자 명단(순서·이름·대체 여부)만 가져갈 수 있게 합니다. 다른 정보와 표는 열리지 않습니다. 조회는 어제~7일 뒤까지만 됩니다.</p>
      <label style="display:flex;gap:10px;align-items:center;margin:6px 0"><input type="checkbox" id="feedOn" style="width:auto" ${feed.enabled ? 'checked' : ''}> <b>연동 사용</b></label>
      <div class="muted" style="font-size:13px;line-height:1.7">
        ① 서버 주소: <code style="user-select:all">${esc(C.url)}</code><br>
        ② 공개 키(anon): <code style="user-select:all;word-break:break-all">${esc(C.key)}</code><br>
        ③ 연동 키: <code id="feedKey" style="word-break:break-all">••••••••••••</code> <button class="b sec sm" id="feedShow" type="button">보기</button> <button class="b sec sm" id="feedCopy" type="button">복사</button>
      </div>
      <label style="margin-top:8px">휴가·파트 일정을 대시보드에 공개할 파트 (쉼표로 구분, 비우면 공개 안 함)</label>
      <div class="row" style="gap:6px"><input id="feedParts" value="${esc(feed.parts || '')}" placeholder="예: 혈액검사실" class="grow"><button class="b sec sm" id="feedPartsSave" type="button">저장</button></div>
      <p class="muted" style="margin-top:4px">근무표(야간·주말·채혈)와 진단검사의학과 일정은 모두 공개되고, 사번은 내보내지 않습니다. 전체 사용법은 저장소 docs/외부연동_명세서.md</p>
      <details style="margin-top:8px"><summary class="muted">상대방에게 알려 줄 사용법</summary>
<pre style="white-space:pre-wrap;font-size:12px;background:#f6f6f6;padding:8px;border-radius:8px">POST ①/rest/v1/rpc/blood_feed
헤더: apikey: ② / Authorization: Bearer ② / Content-Type: application/json
본문: {"p_key": "③", "p_date": "2026-12-10"}   (p_date를 빼면 오늘)

응답 예: [{"work_date":"2026-12-10","ord":1,"name":"홍길동","substitute":false}, …]
- 순서(ord)는 병동채혈 순번, substitute=true 는 휴가·근무변경으로 들어온 대체자
- 명단은 실시간이라 전날 17시와 당일 아침(예: 5시)에 한 번씩 가져가면 됩니다
- 키가 틀리거나 연동이 꺼져 있으면 오류(권한 없음)</pre></details>
      <div class="row" style="margin-top:8px"><button class="b sec" id="feedRotate" type="button">연동 키 새로 만들기</button></div>
      <p class="muted">키가 새어 나갔거나 연동을 그만두면 [연동 키 새로 만들기]를 누르세요. 예전 키는 바로 쓸 수 없게 됩니다.</p></div>` : ''}`,
    mount: (v) => {
      $('#bloodOn', v).onchange = async (e) => {
        const val = e.target.checked;
        if (!confirm(val ? '병동채혈을 근무표에 보이고 채혈 알림을 켤까요?' : '병동채혈을 근무표에서 숨기고 채혈 알림을 끌까요?')) { e.target.checked = !val; return; }
        try { await rpc('set_setting', { p_key: 'blood_enabled', p_value: String(val) }); S.bloodGlobal = val; S.bloodOn = val && S.me.blood_view !== false; toast('저장했습니다'); } catch (err) { toast(errText(err)); e.target.checked = !val; }
      };
      if ($('#feedOn', v)) {
        let fk = feed.key;
        $('#feedOn', v).onchange = async (e) => { try { const r = await rpc('blood_feed_admin', { p_action: e.target.checked ? 'on' : 'off' }); toast(r.enabled ? '연동을 켰습니다' : '연동을 껐습니다'); } catch (err) { toast(errText(err)); e.target.checked = !e.target.checked; } };
        $('#feedShow', v).onclick = () => { $('#feedKey', v).textContent = fk; };
        $('#feedPartsSave', v).onclick = async () => { try { const r = await rpc('blood_feed_admin', { p_action: 'parts', p_value: $('#feedParts', v).value.trim() }); $('#feedParts', v).value = r.parts || ''; toast('공개 파트를 저장했습니다'); } catch (err) { toast(errText(err)); } };
        $('#feedCopy', v).onclick = async () => { try { await navigator.clipboard.writeText(fk); toast('연동 키를 복사했습니다'); } catch { $('#feedKey', v).textContent = fk; toast('길게 눌러 복사하세요'); } };
        $('#feedRotate', v).onclick = async () => {
          if (!confirm('연동 키를 새로 만들까요? 지금 키를 쓰는 앱은 새 키로 바꿀 때까지 명단을 못 가져갑니다.')) return;
          try { const r = await rpc('blood_feed_admin', { p_action: 'rotate' }); fk = r.key; $('#feedKey', v).textContent = fk; toast('새 키를 만들었습니다'); } catch (err) { toast(errText(err)); }
        };
      }
      $('#formSave', v).onclick = async (e) => {
        busy(e.target, true);
        try {
          const on = $('#formChiefOn', v).checked; await rpc('set_setting', { p_key: 'form_chief_on', p_value: String(on) }); S.form = { ...(S.form || {}), form_chief_on: String(on) };
          for (const inp of $$('[data-form]', v)) { await rpc('set_setting', { p_key: inp.dataset.form, p_value: inp.value }); S.form = { ...(S.form || {}), [inp.dataset.form]: inp.value }; }
          toast('신청서 설정을 저장했습니다');
        } catch (err) { toast(errText(err)); }
        busy(e.target, false);
      };
      const send = async (id, btn) => {
        busy(btn, true);
        try { const n = await rpc('test_push_to', { p_staff: id }); ping(); toast(`${n}명에게 테스트 알림을 보냈습니다`); setTimeout(render, 4000); } catch (err) { toast(errText(err)); }
        busy(btn, false);
      };
      $('#tpAll', v).onclick = (e) => { if (confirm('알림을 켠 모든 직원에게 테스트 알림을 보낼까요?')) send(null, e.target); };
      $('#tpGo', v).onclick = (e) => send($('#tpOne', v).value, e.target);
    },
  };
}

// 직원별 알림 상태 (관리자)
function alertStatusCard(st) {
  if (!st) return '';
  const m = new Map(st.map((x) => [x.staff_id, x]));
  const res = (x) => {
    if (!x.last_title) return '<span class="muted">알림 없음</span>';
    if (!x.last_sent) return '<span class="muted">보내는 중</span>';
    const r = String(x.last_result || '');
    if (r.split('; ').includes('ok')) return '<span style="color:#1A6B4A">받음</span>';
    if (r === 'no-subscription') return '<span style="color:#A32D2D">폰 없음</span>';
    if (r.includes('expired')) return '<span style="color:#A32D2D">만료</span>';
    return '<span style="color:#A32D2D">오류</span>';
  };
  const bad = (x) => !x || x.devices === 0 || x.blood_view === false;
  const rows = S.staff.filter((s) => s.active).map((s) => ({ s, x: m.get(s.id) }))
    .sort((a, b) => (bad(b.x) - bad(a.x)) || a.s.name.localeCompare(b.s.name, 'ko'));
  const noDev = rows.filter((r) => !r.x || r.x.devices === 0).length;
  const offBlood = rows.filter((r) => r.x && r.x.blood_view === false).length;
  const t = (d) => { const z = new Date(d); return `${z.getMonth() + 1}/${z.getDate()} ${String(z.getHours()).padStart(2, '0')}:${String(z.getMinutes()).padStart(2, '0')}`; };
  return `<h4 style="margin:14px 0 4px">직원별 알림 상태</h4>
    <p class="muted">알림 받을 폰 <b style="color:${noDev ? '#A32D2D' : 'inherit'}">미등록 ${noDev}명</b> · 병동채혈 끔 ${offBlood}명. 문제가 있는 사람이 위에 나옵니다.<br>
    '폰 없음'·'만료'는 그 직원이 앱 [내 근무]에서 <b>[알림 켜기]</b>를 다시 눌러야 합니다. 병동채혈을 끈 사람은 채혈 알림이 가지 않습니다.</p>
    <div style="overflow-x:auto"><table class="t"><tr><th>이름</th><th>알림 폰</th><th>병동채혈</th><th>마지막 알림</th><th>결과</th></tr>
    ${rows.map(({ s, x }) => `<tr><td>${esc(s.name)}</td>
      <td>${x && x.devices ? `${x.devices}대` : '<b style="color:#A32D2D">미등록</b>'}</td>
      <td>${x && x.blood_view === false ? '<b style="color:#A32D2D">끔</b>' : '켬'}</td>
      <td>${x && x.last_title ? `${esc(x.last_title)}<div class="muted">${t(x.last_at)}</div>` : '-'}</td>
      <td>${x ? res(x) : '-'}</td></tr>`).join('')}
    </table></div>`;
}
async function aStaff() {
  await loadBase();
  return {
    html: `<div class="card"><h3>직원 목록 (${S.staff.filter((s) => s.active).length}명)</h3>
    <p class="muted">직원 추가·이름·사용 여부·병동채혈 순서는 <b>근무표 작성 프로그램</b>의 직원명단·조편성에서 바꾸면 자동으로 연동됩니다. 여기서는 <b>권한</b>과 <b>PIN 초기화</b>만 합니다.<br><b>부팀장</b>: 소속 파트의 근무·휴가를 보는 직원 (승인 권한 없음) · <b>관리자(부팀장)</b>: 근무변경 1차 승인자</p>
    <div style="overflow-x:auto"><table class="t">
      <tr><th>이름</th><th>사번</th><th>권한</th><th>상태</th><th></th></tr>
      ${S.staff.slice().sort((a, b) => (b.active - a.active) || a.name.localeCompare(b.name, 'ko')).map((s) => `<tr${s.active ? '' : ' style="opacity:.5"'}><td>${esc(s.name)}</td><td>${esc(s.emp_no)}</td>
        <td><select data-role="${s.id}" ${s.id === S.me.id ? 'disabled' : ''}>${Object.entries(ROLES).map(([k, l]) => `<option value="${k}" ${s.role === k ? 'selected' : ''}>${l}</option>`).join('')}</select></td>
        <td>${s.active ? '사용' : '미사용'}</td>
        <td><button class="b sec sm" data-pin="${s.id}">PIN 초기화</button></td></tr>`).join('')}
    </table></div></div>`,
    mount: (v) => {
      const upd = async (id, patch) => { try { await q(sb.from('staff').update(patch).eq('id', id)); await loadBase(); toast('저장했습니다'); } catch (err) { toast(errText(err)); } };
      $$('[data-role]', v).forEach((x) => x.onchange = () => upd(x.dataset.role, { role: x.value }));
      $$('[data-pin]', v).forEach((b) => b.onclick = async () => {
        const pin = prompt(`${nameOf(b.dataset.pin)}님의 새 PIN (숫자 6자리)`); if (pin === null) return;
        try { await fnCall('admin-users', { action: 'reset_pin', staff_id: b.dataset.pin, pin }); toast('PIN을 초기화했습니다'); } catch (err) { toast(errText(err)); }
      });
    },
  };
}

async function aTypes() {
  await loadBase();
  const row = (t) => `<tr data-t="${esc(t.name)}"><td><b>${esc(t.name)}</b></td>
    <td><input style="min-width:140px" value="${esc(t.description || '')}" data-f="description"></td>
    <td><input type="time" value="${(t.start_time || '').slice(0, 5)}" data-f="start_time"></td>
    <td><input type="number" step="0.5" style="width:70px" value="${t.hours}" data-f="hours"></td>
    <td><input type="time" value="${(t.weekend_start_time || '').slice(0, 5)}" data-f="weekend_start_time"></td>
    <td><input type="number" step="0.5" style="width:70px" value="${t.weekend_hours ?? ''}" data-f="weekend_hours"></td>
    <td><input type="color" style="width:50px;padding:2px" value="${t.color}" data-f="color"></td>
    <td><input type="number" style="width:60px" value="${t.sort}" data-f="sort"></td>
    <td><input type="checkbox" style="width:auto" ${t.is_blood ? 'checked' : ''} data-f="is_blood"></td></tr>`;
  return {
    html: `<div class="card"><h3>근무유형</h3><div style="overflow-x:auto"><table class="t">
      <tr><th>코드</th><th>설명</th><th>시작</th><th>시간</th><th>토·일 시작</th><th>토·일 시간</th><th>색</th><th>순서</th><th>채혈</th></tr>${S.types.map(row).join('')}</table></div>
      <p class="muted">시작 시각은 캘린더·알림에, 시간은 월별 근무시간 집계에 쓰입니다. '채혈'에 체크한 유형은 휴가 시 자동 대체됩니다.</p></div>
    <div class="card"><h3>근무유형 추가</h3><div class="row"><input id="tn" class="grow" placeholder="예: 공휴일주간"><button class="b" id="tAdd">추가</button></div></div>`,
    mount: (v) => {
      $$('tr[data-t] [data-f]', v).forEach((inp) => inp.onchange = async () => {
        const name = inp.closest('tr').dataset.t; const f = inp.dataset.f;
        const val = f === 'is_blood' ? inp.checked : (f === 'hours' || f === 'sort') ? Number(inp.value) : f === 'weekend_hours' ? (inp.value === '' ? null : Number(inp.value)) : (inp.value || null);
        try { await q(sb.from('shift_types').update({ [f]: val }).eq('name', name)); await loadBase(); toast('저장했습니다'); } catch (err) { toast(errText(err)); }
      });
      $('#tAdd', v).onclick = async () => {
        const n = $('#tn', v).value.trim(); if (!n) return;
        try { await q(sb.from('shift_types').insert({ name: n, sort: S.types.length + 1 })); toast('추가했습니다'); render(); } catch (err) { toast(errText(err)); }
      };
    },
  };
}

// 당직 변경 신청서 (근태관리 프로그램의 당직변경신청서와 같은 형태)
const FORM_DEFAULT = { dept: '', docno: 'KMASH-LMOP-ATRP-005-yymmdd', page: '1', chiefRole: '과   장', chiefName: '', chiefOn: false, a1Name: '', a2Name: '' };
const REASON_PRESETS = ['개인 사유', '당직근무자의 퇴사로 인하여 아래와 같이 근무자 변경을 신청합니다.', '근로기준법 제70조 제2항(야간 및 휴일근로의 제한)에 관한 법률에 따라 임산부의 야간 및 주말근로가 제한되어 있어 아래와 같이 근무자 변경을 신청합니다.'];
function formConf() {
  const f = S.form || {};
  return {
    dept: f.form_dept || FORM_DEFAULT.dept, docno: f.form_docno || FORM_DEFAULT.docno, page: f.form_page ?? FORM_DEFAULT.page,
    chiefRole: f.form_chief_role || FORM_DEFAULT.chiefRole, chiefName: f.form_chief_name ?? FORM_DEFAULT.chiefName,
    chiefOn: f.form_chief_on === 'true', a1Name: f.form_a1_name || '', a2Name: f.form_a2_name || '',
  };
}
const FORM_CSS = `
#print .dpaper .toplogo img{max-width:68px;max-height:70px;object-fit:contain}
#print .dpaper footer img{width:auto;max-width:40%;height:auto;max-height:48px;object-fit:contain;margin-right:8px}
#print .dpaper{position:relative;width:210mm;height:297mm;margin:0 auto;padding:18mm 14mm 13mm;background:#fff;color:#000;box-sizing:border-box;page-break-after:always;overflow:hidden}
#print .dpaper:last-child{page-break-after:auto}
#print .dpaper,#print .dpaper *{font-family:"Malgun Gothic","Apple SD Gothic Neo",sans-serif;font-size:12px;font-weight:400}
#print .dpaper .pageno{position:absolute;left:13mm;top:5mm;font-size:13pt;font-weight:700}
#print .dpaper .pgcount{position:absolute;right:14mm;bottom:12mm;text-align:right;font-size:10pt;font-weight:700;color:#333}
#print .dpaper .docno{position:absolute;right:13mm;top:5mm;font-size:10px}
#print .dpaper .titleblock{margin:-22px 0 26px;text-align:center}
#print .dpaper .toplogo-row{display:grid;grid-template-columns:1fr 68px 1fr;align-items:end;gap:10px}
#print .dpaper .redline{height:2px;border-top:2px solid #b40009;position:relative;margin-bottom:5px}
#print .dpaper .redline:before,#print .dpaper .redline:after{content:"";position:absolute;width:0;height:0;border:4px solid #b40009;border-radius:50%;top:-5px}
#print .dpaper .redline:before{left:0}#print .dpaper .redline:after{right:0}
#print .dpaper .toplogo{height:70px;display:grid;place-items:center}
#print .dpaper .topcrest{width:54px;height:66px;background:#9d1735;color:#fff;border:2px solid #d5a62f;border-radius:2px 2px 50% 50%;display:flex;flex-direction:column;justify-content:flex-start;align-items:center;padding-top:5px;line-height:1;font:700 11px Arial!important;box-sizing:border-box}
#print .dpaper .topcrest b{font:700 15px Arial!important;color:#fff}
#print .dpaper .duty-title{font-family:"HY헤드라인M","HY헤드라인 M","Malgun Gothic",sans-serif!important;font-size:20pt!important;font-weight:700!important;text-align:center;margin:27px 0 0;letter-spacing:-1px}
#print .dpaper .duty-submit{text-align:right;font-weight:700;margin:-4mm 0 2mm}
#print .dpaper .duty-info{line-height:1.8;margin-bottom:9mm}
#print .dpaper .duty-info div{display:grid;grid-template-columns:max-content minmax(0,1fr);align-items:baseline;column-gap:6px}
#print .dpaper .duty-info b{font-weight:700;white-space:nowrap}
#print .dpaper .duty-info span{white-space:pre-wrap;word-break:keep-all;overflow-wrap:break-word}
#print .dpaper table{width:100%;border-collapse:collapse;table-layout:fixed}
#print .dpaper th,#print .dpaper td{border:1px solid #555;text-align:center;padding:5px;vertical-align:middle}
#print .dpaper th{background:#e6e6e6;font-weight:700;height:9mm}
#print .dpaper td{height:15mm}
#print .dpaper th:nth-child(1),#print .dpaper td:nth-child(1){width:34%}
#print .dpaper th:nth-child(n+2),#print .dpaper td:nth-child(n+2){width:22%}
#print .dpaper td img{max-height:12mm;max-width:100%}
#print .dpaper .duty-signline{position:absolute;left:14mm;right:14mm;bottom:33mm;display:grid;grid-template-columns:repeat(3,1fr);column-gap:16px}
#print .dpaper .duty-signline div{display:flex;align-items:center;gap:5px;position:relative}
#print .dpaper .duty-signline>div:nth-child(1){justify-content:flex-start}
#print .dpaper .duty-signline>div:nth-child(2){justify-content:center}
#print .dpaper .duty-signline>div:nth-child(3){justify-content:flex-end}
#print .dpaper .duty-signline b{font-weight:700;white-space:pre}
#print .dpaper .duty-signline strong{font-weight:700}
#print .dpaper .duty-signline span{color:rgba(0,0,0,.5);margin-left:3px;position:relative}
#print .dpaper .duty-signline span{display:inline-block;min-width:16mm;text-align:center}
#print .dpaper .duty-signline .appok-all{grid-column:1/-1;margin:3mm 0 0;text-align:center;font-size:9pt;color:#333}
#print .dpaper .duty-signline span img{position:absolute;left:50%;top:50%;transform:translate(-50%,-55%);height:11mm;max-width:20mm;object-fit:contain}
#print .dpaper .note{bottom:26mm!important}
#print .dpaper footer{position:absolute;left:10mm;right:10mm;bottom:9mm;display:flex;align-items:center;font-weight:700}
#print .dpaper footer .logo{display:inline-grid;place-items:center;width:18px;height:21px;background:#981c39;color:#fff;margin-right:7px;font-weight:700}
#print .dpaper .note{position:absolute;left:14mm;right:14mm;bottom:22mm;font-size:10px!important;color:#666}
@media print{@page{size:A4 portrait;margin:0}#print .dpaper{margin:0}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}}`;
// 이미지(로고·서명)가 다 그려진 뒤에 인쇄해야 빈 칸으로 나오지 않음
const FORM_IMGS = ['form-top.png', 'form-bottom.jpg'];
FORM_IMGS.forEach((u) => { const im = new Image(); im.src = u; });
const ROWS_PER_PAGE = 9;
// sel: 출력할 근무변경들, all: 서명을 찾아볼 전체 목록 (해당 건에 서명이 없으면 그 사람이 앱에서 한 가장 최근 서명)
function printSwaps(sel, all, signs) {
  sel = (sel || []).filter(Boolean);
  if (!sel.length) return;
  // 결재 서명(부팀장·기사장이 앱에 등록한 것)을 먼저 불러옴
  if (!signs) {
    rpc('get_approval_signs').then((r) => printSwaps(sel, all, Object.fromEntries((r || []).map((x) => [x.staff_id, x.sign]))))
      .catch(() => printSwaps(sel, all, {}));
    return;
  }
  all = (all && all.length ? all : sel).slice().sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  const cf = formConf();
  const DAYS = ['일', '월', '화', '수', '목', '금', '토'];
  const dLong = (v) => { if (!v) return ''; const d = new Date(v + 'T00:00:00'); return `${d.getFullYear()}년 ${String(d.getMonth() + 1).padStart(2, '0')}월 ${String(d.getDate()).padStart(2, '0')}일 (${DAYS[d.getDay()]})`; };
  const spaced = (v) => String(v || '').replace(/\s+/g, '').split('').join('  ');
  const ymd = (t) => { const d = t ? new Date(t) : new Date(); return { y: d.getFullYear(), m: String(d.getMonth() + 1).padStart(2, '0'), d: String(d.getDate()).padStart(2, '0') }; };
  const img = (src) => (src ? `<img src="${src}" alt="서명">` : '');
  const staffOf = (id) => S.staff.find((s) => s.id === id) || {};
  const roleName = (role) => (S.staff.find((x) => x.active && x.role === role) || {}).name || '';
  const idByName = (nm) => (S.staff.find((x) => x.name === nm) || {}).id;
  // 직원 서명: 이 건의 서명 → 없으면 앱에서 한 가장 최근 서명
  const staffSign = (r, id) => {
    const own = id === r.target_id ? r.target_sign : id === r.requester_id ? r.requester_sign : '';
    if (own) return own;
    for (const x of all) {
      if (x.target_id === id && x.target_sign) return x.target_sign;
      if (x.requester_id === id && x.requester_sign) return x.requester_sign;
    }
    return '';
  };
  const apprSign = (id) => {
    if (!id) return '';
    for (const x of all) {
      if (x.approve1_by === id && x.approve1_sign) return x.approve1_sign;
      if (x.approve2_by === id && x.approve2_sign) return x.approve2_sign;
    }
    return '';
  };
  // 프로그램에서 넘어온 맞교환은 날짜마다 따로 저장됨 → 짝(서로 반대, 같은 등록일)을 찾아 1건으로 함께 출력
  const day = (t) => String(t || '').slice(0, 10);
  const ids = new Set(sel.map((r) => r.id));
  const mateIds = new Set();
  sel.slice().forEach((r) => {
    if (!r.source || r.take_date) return;
    const mates = all.filter((x) => x.source && !x.take_date && !ids.has(x.id) && x.requester_id === r.target_id && x.target_id === r.requester_id
      && day(x.created_at) === day(r.created_at) && !['canceled', 'rejected_target', 'rejected_admin'].includes(x.status));
    if (!mates.length) return;
    const m = mates.sort((a, b) => Math.abs(new Date(a.give_date) - new Date(r.give_date)) - Math.abs(new Date(b.give_date) - new Date(r.give_date)))[0];
    ids.add(m.id); mateIds.add(m.id); sel.push(m);
  });
  // 표의 줄: 근무변경 1건 = 1줄, 맞교환은 1건이 2줄 (넘긴 날 + 받은 날), 날짜순
  const rows = [];
  sel.forEach((r) => {
    rows.push({ date: r.give_date, before: r.kind === 'add' ? null : r.requester_id, after: r.target_id, r });
    if (r.take_date) rows.push({ date: r.take_date, before: r.target_id, after: r.requester_id, r });
  });
  rows.sort((a, b) => a.date.localeCompare(b.date));
  // 신청자: 첫 신청자 이름(사번) 외 N명
  const reqIds = [...new Set(sel.filter((r) => !mateIds.has(r.id)).sort((a, b) => a.give_date.localeCompare(b.give_date)).map((r) => r.requester_id))];
  const first = staffOf(reqIds[0]);
  const applicant = `${first.name || ''}${first.emp_no ? `(${first.emp_no})` : ''}${reqIds.length > 1 ? ` 외 ${reqIds.length - 1}명` : ''}`;
  // 사유: 모두 같으면 한 줄, 다르면 신청자별로 나열
  const realReason = (r) => { const x = String(r.reason || '').trim(); return x && !/^(근무변경|맞교환)$/.test(x) ? x : ''; };
  const main = sel.filter((r) => !mateIds.has(r.id)).sort((a, b) => a.give_date.localeCompare(b.give_date));
  const uniq = [...new Set(main.map(realReason).filter(Boolean))];
  const reason = uniq.length <= 1 ? (uniq[0] || '')
    : main.filter((r) => realReason(r)).map((r) => `· ${kd(r.give_date)} ${nameOf(r.requester_id)} : ${realReason(r)}`).join('\n');
  const submit = ymd(); // 제출일자·문서번호 = 인쇄하는 날짜
  const docNo = cf.docno.replace(/yy/g, String(submit.y).slice(-2)).replace(/mm/g, submit.m).replace(/dd/g, submit.d);
  // 결재: 선택한 건을 승인한 사람 (여럿이면 가장 최근), 없으면 현재 부팀장·기사장
  const latest = (k) => (sel.filter((r) => r[k]).sort((a, b) => String(b[k + '_at'] || b.decided_at || '').localeCompare(String(a[k + '_at'] || a.decided_at || '')))[0] || {})[k];
  const a1id = latest('approve1_by') || idByName(roleName('approver1'));
  const a2id = latest('approve2_by') || idByName(roleName('approver2'));
  const sl = [
    { role: '부팀장', name: a1id ? nameOf(a1id) : cf.a1Name, sign: '', app: main.filter((r) => r.approve1_by) },
    { role: '기사장', name: a2id ? nameOf(a2id) : cf.a2Name, sign: '', app: main.filter((r) => r.approve2_by) },
    ...(cf.chiefOn ? [{ role: cf.chiefRole, name: cf.chiefName, sign: '' }] : []),
  ];
  // 결재란: 부팀장·기사장이 앱에 등록한 결재 서명 (없으면 빈칸 → 자필)
  sl[0].sign = (a1id && signs[a1id]) || '';
  sl[1].sign = (a2id && signs[a2id]) || '';
  const pending = sel.filter((r) => r.status !== 'approved');
  const note = pending.length ? `※ 승인 전 건 포함: ${pending.map((r) => `${kd(r.give_date)} ${nameOf(r.requester_id)}(${STATUS[r.status] || r.status})`).join(', ')}` : '';
  const pages = [];
  for (let k = 0; k < rows.length; k += ROWS_PER_PAGE) pages.push(rows.slice(k, k + ROWS_PER_PAGE));
  $('#print').innerHTML = `<style>${FORM_CSS}</style>${pages.map((pr, pi) => {
    const filled = pr.slice();
    // 빈 줄 없이 실제 건수만 (증원·한쪽 변경은 1줄, 맞교환은 2줄)
    return `<article class="dpaper"><div class="pageno">${esc(cf.page)}${pages.length > 1 ? `-${pi + 1}` : ''}</div><div class="docno">${esc(docNo)}</div>
      <div class="titleblock"><div class="toplogo-row"><span class="redline"></span><span class="toplogo"><img src="form-top.png" alt=""></span><span class="redline"></span></div>
        <h1 class="duty-title">당직 변경 신청서</h1></div>
      <div class="duty-submit">제출일자 : ${submit.y}. ${submit.m}. ${submit.d}</div>
      <div class="duty-info"><div><b>당직 변경 신청 :</b><span>${esc(applicant)}</span></div>
        <div><b>당직 변경 사유 :</b><span>${esc(reason)}</span></div></div>
      <table><thead><tr><th>당직 일자</th><th>변경 전 당직자</th><th>변경 후 당직자</th><th>서명</th></tr></thead>
        <tbody>${filled.map((x) => x ? `<tr><td>${dLong(x.date)}</td><td>${x.before ? esc(spaced(nameOf(x.before))) : '(증원)'}</td><td>${esc(spaced(nameOf(x.after)))}</td><td>${img(staffSign(x.r, x.after))}</td></tr>` : '<tr><td></td><td></td><td></td><td></td></tr>').join('')}</tbody></table>
      ${note && pi === pages.length - 1 ? `<div class="note">${esc(note)}</div>` : ''}
      ${pi === pages.length - 1 ? `<div class="duty-signline">${sl.map((x) => `<div><b>${esc(x.role)} :</b><strong>${esc(x.name || '')}</strong><span>(서명)${img(x.sign)}</span></div>`).join('')}${sl.some((x) => x.app && x.app.length) ? '<p class="appok-all">✔ 모든 당직 변경은 앱에서 사전 승인되었습니다.</p>' : ''}</div>` : ''}
      <div class="pgcount">${pi + 1}/${pages.length}</div>
      <footer><img src="form-bottom.jpg" alt="">${cf.dept ? `<span>${esc(cf.dept)}</span>` : ''}</footer></article>`;
  }).join('')}`;
  const imgs = [...document.querySelectorAll('#print img')];
  Promise.all(imgs.map((im) => (im.complete && im.naturalWidth ? Promise.resolve() : new Promise((ok) => { im.onload = im.onerror = ok; }))))
    .then(() => Promise.all(imgs.map((im) => (im.decode ? im.decode().catch(() => {}) : null))))
    .then(() => setTimeout(() => {
      let fired = false;
      const after = () => {
        window.removeEventListener('afterprint', after);
        if (fired) return; fired = true;
        setTimeout(async () => {
          if (!isManager() || !confirm('출력이 완료되었나요?\n완료됐으면 [확인]을 눌러 「출력됨」으로 표시합니다.')) return;
          try { await rpc('mark_swaps_printed', { p_ids: sel.map((r) => r.id), p_done: true }); toast('출력됨으로 표시했습니다'); render(); } catch (e) { toast(errText(e)); }
        }, 300);
      };
      window.addEventListener('afterprint', after);
      window.print();
    }, 100));
}

boot();
