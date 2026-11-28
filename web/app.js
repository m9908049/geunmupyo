/* 근무표 앱 (직원 + 관리자) */
'use strict';
const C = window.APP_CONFIG || {};
const FN = (C.url || '') + '/functions/v1';
const EMAIL = (emp) => `${String(emp).trim().toLowerCase()}@geunmupyo.app`;
const sb = C.url ? window.supabase.createClient(C.url, C.key, { auth: { persistSession: true, storageKey: 'geunmu-auth' } }) : null;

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
const typeOf = (n) => S.types.find((t) => t.name === n) || { color: '#888780', sort: 99, hours: 0 };
const isWeekend = (d) => [0, 6].includes(parse(d).getDay());
const shiftHours = (s) => { const t = typeOf(s.shift_type); return Number((isWeekend(s.work_date) && t.weekend_hours != null ? t.weekend_hours : t.hours) || 0); };
const isAdmin = () => S.me && S.me.role === 'admin';
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const STATUS = {
  pending_target: '상대방 사인 대기', pending_admin: '관리자 승인 대기', approved: '승인·반영됨',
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
  fetch(FN + '/dispatch', { method: 'POST', headers: { Authorization: 'Bearer ' + C.key, apikey: C.key } }).catch(() => {});
}
async function fnCall(name, body) {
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
function mountSig(root, id) {
  const pad = sigPad($('#' + id, root));
  $(`[data-clear="${id}"]`, root).onclick = () => pad.clear();
  return pad;
}

/* ───── 데이터 ───── */
async function loadBase() {
  const [staff, types] = await Promise.all([
    q(sb.from('staff').select('*').order('name')),
    q(sb.from('shift_types').select('*').order('sort')),
  ]);
  S.staff = staff; S.types = types;
}
const getShifts = (from, to, staffId) => {
  let x = sb.from('shifts').select('*').gte('work_date', from).lte('work_date', to).order('work_date');
  if (staffId) x = x.eq('staff_id', staffId);
  return q(x);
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
  S.counts.admin = isAdmin() ? sw.filter((r) => r.status === 'pending_admin').length : 0;
  renderTabs();
}

/* ───── 시작 ───── */
async function boot() {
  if (!sb) { $('#view').innerHTML = '<div class="card">서버 설정 전입니다. 관리자에게 문의하세요.</div>'; return; }
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
    navigator.serviceWorker.addEventListener('message', (e) => {
      if (e.data && e.data.type === 'navigate') { location.hash = new URL(e.data.url).hash; route(); }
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
  $('#who').textContent = `${S.me.name}${isAdmin() ? ' · 관리자' : ''}`;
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
  S.tab = ['home', 'all', 'leave', 'swap', 'admin'].includes(h) && (h !== 'admin' || isAdmin()) ? h : 'home';
  renderTabs(); render();
}

function renderTabs() {
  if (!S.me) { $('#tabs').innerHTML = ''; return; }
  const tabs = [['home', '내 근무'], ['all', '전체 근무'], ['leave', '휴가'], ['swap', '근무변경']];
  if (isAdmin()) tabs.push(['admin', '관리']);
  $('#tabs').innerHTML = tabs.map(([k, l]) => {
    const n = k === 'swap' ? S.counts.swap : k === 'admin' ? S.counts.admin : 0;
    return `<button class="${S.tab === k ? 'on' : ''}" data-tab="${k}">${l}${n ? `<span class="dot">${n}</span>` : ''}</button>`;
  }).join('');
  $$('#tabs button').forEach((b) => b.onclick = () => { location.hash = '#' + b.dataset.tab; });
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
  await q(sb.from('push_subs').upsert({
    staff_id: S.me.id, endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, user_agent: navigator.userAgent.slice(0, 200),
  }, { onConflict: 'endpoint' }));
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
  await saveSub(sub);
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
  const [shifts, leaves, ps] = await Promise.all([getShifts(from, to, S.me.id), getLeaves(from, to, S.me.id), pushState()]);
  const items = [
    ...shifts.map((s) => ({ d: s.work_date, h: `<span class="chip" style="background:${typeOf(s.shift_type).color}">${esc(s.shift_type)}</span>${s.original_staff_id ? '<span class="muted">변경 반영</span>' : ''}` })),
    ...leaves.map((l) => ({ d: l.leave_date, h: `<span class="chip leave">휴가 · ${esc(l.kind)}</span>` })),
  ].sort((a, b) => a.d.localeCompare(b.d));

  let notice = '';
  if (isIOS() && !standalone()) {
    notice = `<div class="notice"><b>아이폰 알림 받는 법</b><br>사파리 아래쪽 <b>공유 버튼(□↑)</b> → <b>홈 화면에 추가</b> → 홈 화면의 <b>근무표</b> 아이콘으로 다시 열고 로그인 → <b>알림 켜기</b>를 누르세요.</div>`;
  } else if (ps === 'off') {
    notice = `<div class="notice">근무변경 요청·근무 알림을 받으려면 알림을 켜주세요.<button class="b full" id="pushOn">알림 켜기</button></div>`;
  } else if (ps === 'denied') {
    notice = `<div class="notice">알림이 차단되어 있습니다. 휴대폰 설정 → 근무표(또는 브라우저) → 알림을 허용해 주세요.</div>`;
  } else if (ps === 'on') {
    notice = `<div class="notice ok">알림이 켜져 있습니다. <button class="b sec sm" id="pushTest">테스트 알림 보내기</button></div>`;
  }

  return {
    html: `${notice}
    <div class="card"><h3>내 근무 전체 (${items.length}건)</h3>
      ${items.length ? items.map((i, k) => `${k === 0 || monthOf(items[k - 1].d) !== monthOf(i.d) ? `<div class="muted" style="margin-top:10px;font-weight:600">${Number(monthOf(i.d).slice(0, 4))}년 ${Number(i.d.slice(5, 7))}월</div>` : ''}
        <div class="day${i.d === today() ? ' today' : ''}" style="${i.d < today() ? 'opacity:.45' : ''}"><div class="d">${kd(i.d)}</div><div>${i.h}</div></div>`).join('') : '<p class="muted">입력된 근무가 없습니다.</p>'}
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
  return `<div class="monthbar"><button class="b sec sm" data-m="-1" id="${id}p">◀ 이전</button><b>${y}년 ${Number(m)}월</b><button class="b sec sm" data-m="1" id="${id}n">다음 ▶</button></div>`;
}
function bindMonthBar(v, id) {
  $(`#${id}p`, v).onclick = () => { S.month = shiftMonth(S.month, -1); render(); };
  $(`#${id}n`, v).onclick = () => { S.month = shiftMonth(S.month, 1); render(); };
}
function daysOf(month) {
  const [from, to] = monthRange(month); const out = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}
function dayClass(d) { const w = parse(d).getDay(); return w === 0 ? 'sun' : w === 6 ? 'sat' : ''; }

async function vAll() {
  const [from, to] = monthRange(S.month);
  const [shifts, leaves] = await Promise.all([getShifts(from, to), getLeaves(from, to)]);
  const rows = daysOf(S.month).map((d) => {
    let ss = shifts.filter((s) => s.work_date === d).sort((a, b) => typeOf(a.shift_type).sort - typeOf(b.shift_type).sort);
    let ls = leaves.filter((l) => l.leave_date === d);
    if (S.myOnly) { ss = ss.filter((s) => s.staff_id === S.me.id); ls = ls.filter((l) => l.staff_id === S.me.id); }
    if (!ss.length && !ls.length) return '';
    const blood = ss.filter((s) => typeOf(s.shift_type).is_blood);
    ss = ss.filter((s) => !typeOf(s.shift_type).is_blood);
    return `<div class="day${d === today() ? ' today' : ''}"><div class="d ${dayClass(d)}">${kd(d)}</div><div>
      ${ss.map((s) => `<span class="chip${s.staff_id === S.me.id ? ' me' : ''}" style="background:${typeOf(s.shift_type).color}">${esc(s.shift_type)} ${esc(nameOf(s.staff_id))}</span>`).join('')}
      ${blood.length ? `<div class="muted" style="margin-top:2px"><span class="chip" style="background:${typeOf(blood[0].shift_type).color}">${esc(blood[0].shift_type)}</span>${blood.map((s) => s.staff_id === S.me.id ? `<b>${esc(nameOf(s.staff_id))}</b>` : esc(nameOf(s.staff_id))).join(', ')}</div>` : ''}
      ${ls.map((l) => `<span class="chip leave">휴가 ${esc(nameOf(l.staff_id))}</span>`).join('')}</div></div>`;
  }).join('');
  return {
    html: `<div class="card">${monthBar('am')}
      <label style="display:flex;gap:8px;align-items:center;margin:0 0 6px"><input type="checkbox" id="myOnly" style="width:auto" ${S.myOnly ? 'checked' : ''}> 내 근무만 보기</label>
      ${rows || '<p class="muted">이 달에 등록된 근무가 없습니다.</p>'}</div>`,
    mount: (v) => { bindMonthBar(v, 'am'); $('#myOnly', v).onchange = (e) => { S.myOnly = e.target.checked; render(); }; },
  };
}

/* ───── 화면: 휴가 ───── */
const LEAVE_KINDS = ['연차', '반차(오전)', '반차(오후)', '공가', '병가', '경조', '기타'];
async function vLeave() {
  const [from, to] = monthRange(S.month);
  const [mine, all] = await Promise.all([
    getLeaves(addDays(today(), -30), addDays(today(), 365), S.me.id),
    getLeaves(from, to),
  ]);
  return {
    html: `<div class="card"><h3>휴가 등록</h3><form id="lvf">
      <label>날짜</label><input type="date" id="ld" required min="${today()}" value="${today()}">
      <label>종류</label><select id="lk">${LEAVE_KINDS.map((k) => `<option>${k}</option>`).join('')}</select>
      <label>메모 (선택)</label><input id="ln" maxlength="100">
      <p class="muted">채혈 근무일에 휴가를 넣으면 다음 순번 대기자에게 자동으로 대체 알림이 갑니다. 야간·주말 근무일은 근무변경을 먼저 신청하세요.</p>
      <button class="b full">휴가 등록</button></form></div>
    <div class="card"><h3>내 휴가</h3>
      ${mine.length ? mine.map((l) => `<div class="item row"><div class="grow"><b>${kd(l.leave_date)}</b> ${esc(l.kind)}
        ${l.sub_staff_id ? `<span class="muted"> · 채혈 대체 ${esc(nameOf(l.sub_staff_id))}</span>` : ''}${l.note ? `<div class="muted">${esc(l.note)}</div>` : ''}</div>
        ${l.leave_date >= today() ? `<button class="b sec sm" data-del="${l.id}">취소</button>` : ''}</div>`).join('') : '<p class="muted">등록된 휴가가 없습니다.</p>'}
    </div>
    <div class="card">${monthBar('lm')}<h3>이 달 휴가자</h3>
      ${all.length ? all.map((l) => `<div class="day"><div class="d ${dayClass(l.leave_date)}">${kd(l.leave_date)}</div><div>${esc(nameOf(l.staff_id))} · ${esc(l.kind)}</div></div>`).join('') : '<p class="muted">없음</p>'}
    </div>`,
    mount: (v) => {
      bindMonthBar(v, 'lm');
      $('#lvf', v).onsubmit = async (e) => {
        e.preventDefault(); const btn = $('#lvf button', v); busy(btn, true);
        try { await rpc('add_leave', { p_date: $('#ld', v).value, p_kind: $('#lk', v).value, p_note: $('#ln', v).value, p_staff: null }); ping(); toast('휴가가 등록되었습니다'); render(); }
        catch (err) { toast(errText(err)); busy(btn, false); }
      };
      $$('[data-del]', v).forEach((b) => b.onclick = async () => {
        if (!confirm('이 휴가를 취소할까요?')) return;
        try { await rpc('delete_leave', { p_id: Number(b.dataset.del) }); ping(); toast('취소했습니다'); render(); } catch (err) { toast(errText(err)); }
      });
    },
  };
}

/* ───── 화면: 근무변경 ───── */
function swapLine(r) {
  return `<b>${kd(r.give_date)} ${esc(r.give_type)}</b>: ${esc(nameOf(r.requester_id))} → ${esc(nameOf(r.target_id))}
    ${r.take_date ? `<br><b>${kd(r.take_date)} ${esc(r.take_type)}</b>: ${esc(nameOf(r.target_id))} → ${esc(nameOf(r.requester_id))} (맞교환)` : ''}`;
}
async function vSwap() {
  const list = await getSwaps(400);
  const toSign = list.filter((r) => r.target_id === S.me.id && r.status === 'pending_target');
  const mine = list.filter((r) => r.requester_id === S.me.id);
  const others = list.filter((r) => r.target_id === S.me.id && r.status !== 'pending_target');
  const card = (r, btns) => `<div class="item"><div>${swapLine(r)}</div>
    <div class="row" style="margin-top:6px"><span class="badge s-${r.status}">${STATUS[r.status]}</span>
    <span class="muted">${new Date(r.created_at).toLocaleDateString('ko-KR')} ${r.source ? `· ${esc(r.source)}` : '신청'}</span><span class="grow"></span>${btns || ''}</div>
    ${r.reason ? `<div class="muted">사유: ${esc(r.reason)}</div>` : ''}</div>`;
  return {
    html: `<button class="b full" id="newSwap" style="margin:0 0 12px">+ 근무변경 신청</button>
    ${toSign.length ? `<div class="card" style="border-color:#EF9F27"><h3>내가 사인할 요청 (${toSign.length})</h3>${toSign.map((r) => card(r, `<button class="b sm" data-sign="${r.id}">확인·사인</button>`)).join('')}</div>` : ''}
    <div class="card"><h3>내 신청</h3>${mine.length ? mine.map((r) => card(r, ['pending_target', 'pending_admin'].includes(r.status) ? `<button class="b sec sm" data-cancel="${r.id}">신청 취소</button>` : '')).join('') : '<p class="muted">신청 내역이 없습니다.</p>'}</div>
    ${others.length ? `<div class="card"><h3>받은 요청 내역</h3>${others.map((r) => card(r)).join('')}</div>` : ''}`,
    mount: (v) => {
      $('#newSwap', v).onclick = newSwapSheet;
      $$('[data-sign]', v).forEach((b) => b.onclick = () => signSheet(list.find((r) => r.id === Number(b.dataset.sign))));
      $$('[data-cancel]', v).forEach((b) => b.onclick = async () => {
        if (!confirm('이 근무변경 신청을 취소할까요?')) return;
        try { await rpc('cancel_swap', { p_id: Number(b.dataset.cancel) }); ping(); toast('취소했습니다'); render(); } catch (e) { toast(errText(e)); }
      });
    },
  };
}

async function newSwapSheet() {
  const mineShifts = await getShifts(today(), addDays(today(), 120), S.me.id).catch((e) => { toast(errText(e)); return null; });
  if (!mineShifts) return;
  if (!mineShifts.length) return toast('변경할 수 있는 예정 근무가 없습니다');
  const others = S.staff.filter((s) => s.active && s.id !== S.me.id);
  openSheet(`<h3>근무변경 신청</h3><form id="sf">
    <label>내 근무 (넘길 근무)</label>
    <select id="give" required>${mineShifts.map((s) => `<option value="${s.id}">${kd(s.work_date)} ${esc(s.shift_type)}</option>`).join('')}</select>
    <label>상대방</label>
    <select id="tgt" required><option value="">선택하세요</option>${others.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select>
    <label>맞교환 (상대방 근무를 내가 대신 할 때)</label>
    <select id="take"><option value="">맞교환 없음 (근무만 넘김)</option></select>
    <label>사유 (선택)</label><input id="rsn" maxlength="200">
    ${sigBlock('sg1')}
    <button class="b full">신청하기</button><button class="b sec full" type="button" data-close>닫기</button></form>`,
  (el) => {
    const pad = mountSig(el, 'sg1');
    $('#tgt', el).onchange = async (e) => {
      const sel = $('#take', el); sel.innerHTML = '<option value="">맞교환 없음 (근무만 넘김)</option>';
      if (!e.target.value) return;
      const ts = await getShifts(today(), addDays(today(), 120), e.target.value).catch(() => []);
      sel.innerHTML += ts.map((s) => `<option value="${s.id}">${kd(s.work_date)} ${esc(s.shift_type)}</option>`).join('');
    };
    $('#sf', el).onsubmit = async (e) => {
      e.preventDefault();
      if (!$('#tgt', el).value) return toast('상대방을 선택하세요');
      if (pad.isEmpty()) return toast('사인을 해주세요');
      const btn = $('#sf button.b:not(.sec)', el); busy(btn, true);
      try {
        await rpc('request_swap', {
          p_give_shift: Number($('#give', el).value), p_target: $('#tgt', el).value,
          p_take_shift: $('#take', el).value ? Number($('#take', el).value) : null, p_reason: $('#rsn', el).value, p_sign: pad.data(),
        });
        ping(); closeSheet(); toast('신청했습니다. 상대방에게 알림이 갔습니다'); render();
      } catch (err) { toast(errText(err)); busy(btn, false); }
    };
  });
}

function signSheet(r) {
  if (!r) return;
  openSheet(`<h3>근무변경 확인</h3>
    <div class="card">${swapLine(r)}${r.reason ? `<div class="muted" style="margin-top:6px">사유: ${esc(r.reason)}</div>` : ''}
      <div class="muted" style="margin-top:8px">신청자 사인</div><img class="sigimg" src="${r.requester_sign}" alt="신청자 사인"></div>
    <p class="muted">동의하면 아래에 사인하고 [동의·사인]을 누르세요. 관리자가 승인하면 근무표에 반영됩니다.</p>
    ${sigBlock('sg2')}
    <div class="row" style="margin-top:10px"><button class="b ok grow" id="acc">동의·사인</button><button class="b bad grow" id="rej">거절</button></div>
    <button class="b sec full" data-close>닫기</button>`,
  (el) => {
    const pad = mountSig(el, 'sg2');
    $('#acc', el).onclick = async (e) => {
      if (pad.isEmpty()) return toast('사인을 해주세요');
      busy(e.target, true);
      try { await rpc('sign_swap', { p_id: r.id, p_accept: true, p_sign: pad.data() }); ping(); closeSheet(); toast('사인했습니다. 관리자 승인 대기 중입니다'); refreshCounts(); render(); }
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
async function vAdmin() {
  const tabs = [['pending', '승인 대기'], ['roster', '근무 등록'], ['staff', '직원'], ['types', '근무유형'], ['report', '이력·출력'], ['import', '기존 데이터']];
  const head = `<div class="row" style="margin-bottom:10px">${tabs.map(([k, l]) => `<button class="b sm ${S.adminTab === k ? '' : 'sec'}" data-at="${k}">${l}${k === 'pending' && S.counts.admin ? ` (${S.counts.admin})` : ''}</button>`).join('')}</div>`;
  const body = await ({ pending: aPending, roster: aRoster, staff: aStaff, types: aTypes, report: aReport, import: aImport }[S.adminTab])();
  return {
    html: head + body.html,
    mount: (v) => { $$('[data-at]', v).forEach((b) => b.onclick = () => { S.adminTab = b.dataset.at; render(); }); body.mount && body.mount(v); },
  };
}

async function aPending() {
  const list = await getSwaps(120);
  const pend = list.filter((r) => r.status === 'pending_admin');
  const wait = list.filter((r) => r.status === 'pending_target');
  return {
    html: `<div class="card"><h3>승인 대기 (${pend.length})</h3>
      ${pend.length ? pend.map((r) => `<div class="item"><div>${swapLine(r)}</div>
        ${r.reason ? `<div class="muted">사유: ${esc(r.reason)}</div>` : ''}
        <div class="row" style="margin:6px 0"><img class="sigimg" src="${r.requester_sign}" alt=""><img class="sigimg" src="${r.target_sign}" alt=""></div>
        <div class="row"><button class="b sec sm" data-print="${r.id}">신청서 출력</button><span class="grow"></span>
          <button class="b ok sm" data-ok="${r.id}">승인·반영</button><button class="b bad sm" data-no="${r.id}">반려</button></div></div>`).join('') : '<p class="muted">승인 대기 중인 근무변경이 없습니다.</p>'}</div>
      <div class="card"><h3>상대방 사인 대기 (${wait.length})</h3>
      ${wait.length ? wait.map((r) => `<div class="item">${swapLine(r)} <button class="b sec sm" data-cx="${r.id}">대신 취소</button></div>`).join('') : '<p class="muted">없음</p>'}</div>`,
    mount: (v) => {
      $$('[data-print]', v).forEach((b) => b.onclick = () => printSwaps([list.find((r) => r.id === Number(b.dataset.print))]));
      $$('[data-ok]', v).forEach((b) => b.onclick = async () => {
        if (!confirm('승인하면 근무표에 바로 반영됩니다. 승인할까요?')) return;
        try { await rpc('decide_swap', { p_id: Number(b.dataset.ok), p_approve: true, p_note: null }); ping(); toast('승인·반영했습니다'); refreshCounts(); render(); } catch (e) { toast(errText(e)); }
      });
      $$('[data-no]', v).forEach((b) => b.onclick = async () => {
        const note = prompt('반려 사유 (선택)'); if (note === null) return;
        try { await rpc('decide_swap', { p_id: Number(b.dataset.no), p_approve: false, p_note: note }); ping(); toast('반려했습니다'); refreshCounts(); render(); } catch (e) { toast(errText(e)); }
      });
      $$('[data-cx]', v).forEach((b) => b.onclick = async () => {
        if (!confirm('이 신청을 취소할까요?')) return;
        try { await rpc('cancel_swap', { p_id: Number(b.dataset.cx) }); ping(); toast('취소했습니다'); render(); } catch (e) { toast(errText(e)); }
      });
    },
  };
}

function findStaff(key) {
  const k = String(key).trim();
  return S.staff.find((s) => s.emp_no === k) || S.staff.find((s) => s.name === k);
}
async function aRoster() {
  const [from, to] = monthRange(S.month);
  const [shifts, leaves, queue] = await Promise.all([getShifts(from, to), getLeaves(from, to),
    q(sb.from('blood_queue').select('*').gte('work_date', from).lte('work_date', to).order('pos'))]);
  const rows = daysOf(S.month).map((d) => {
    const ss = shifts.filter((s) => s.work_date === d).sort((a, b) => typeOf(a.shift_type).sort - typeOf(b.shift_type).sort);
    const ls = leaves.filter((l) => l.leave_date === d);
    return `<div class="day${d === today() ? ' today' : ''}"><div class="d ${dayClass(d)}">${kd(d)}</div><div class="grow">
      ${ss.map((s) => `<span class="chip" style="background:${typeOf(s.shift_type).color}">${esc(s.shift_type)} ${esc(nameOf(s.staff_id))} <a href="#" data-rm="${s.id}" style="color:#fff;text-decoration:none">✕</a></span>`).join('')}
      ${ls.map((l) => `<span class="chip leave">휴가 ${esc(nameOf(l.staff_id))} <a href="#" data-rml="${l.id}" style="color:#444;text-decoration:none">✕</a></span>`).join('')}
      <button class="b sec sm" data-add="${d}">+</button>
      ${(() => { const busyIds = new Set(ss.filter((s) => typeOf(s.shift_type).is_blood).map((s) => s.staff_id)); const leaveIds = new Set(ls.map((l) => l.staff_id));
        const wait = queue.filter((x) => x.work_date === d && !busyIds.has(x.staff_id) && !leaveIds.has(x.staff_id));
        return wait.length ? `<div class="muted">병동채혈 대기 순번: ${wait.map((x, i) => `${i + 1}.${esc(nameOf(x.staff_id))}`).join(' ')}</div>` : ''; })()}</div></div>`;
  }).join('');
  return {
    html: `<div class="card">${monthBar('rm')}${rows}</div>
    <div class="card"><h3>한꺼번에 붙여넣기</h3>
      <p class="muted">한 줄에 하나씩: <b>날짜, 근무유형, 사번 또는 이름</b> (쉼표·탭 구분). 엑셀에서 세 칸을 복사해 붙여넣어도 됩니다.<br>예) 2026-12-01, 야간, 홍길동</p>
      <textarea id="bulk" rows="6" placeholder="2026-12-01, 야간, 홍길동"></textarea>
      <button class="b full" id="bulkGo">등록</button></div>
    <div class="card"><h3>다른 직원 휴가 대신 등록</h3>
      <div class="row"><input type="date" id="alD" class="grow" value="${today()}"><select id="alS" class="grow">${S.staff.filter((s) => s.active).map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select>
      <select id="alK" class="grow">${LEAVE_KINDS.map((k) => `<option>${k}</option>`).join('')}</select><button class="b" id="alGo">등록</button></div></div>
    <div class="card"><h3>이 달 근무 전체 삭제</h3><p class="muted">근무표를 다시 만들 때만 사용하세요. 휴가는 지워지지 않습니다.</p><button class="b bad" id="wipe">${S.month} 근무 전체 삭제</button></div>`,
    mount: (v) => {
      bindMonthBar(v, 'rm');
      $$('[data-rm]', v).forEach((a) => a.onclick = async (e) => {
        e.preventDefault(); if (!confirm('이 근무를 삭제할까요?')) return;
        try { await q(sb.from('shifts').delete().eq('id', Number(a.dataset.rm))); render(); } catch (err) { toast(errText(err)); }
      });
      $$('[data-rml]', v).forEach((a) => a.onclick = async (e) => {
        e.preventDefault(); if (!confirm('이 휴가를 삭제할까요? (채혈 대체도 원래대로 돌아갑니다)')) return;
        try { await rpc('delete_leave', { p_id: Number(a.dataset.rml) }); ping(); render(); } catch (err) { toast(errText(err)); }
      });
      $$('[data-add]', v).forEach((b) => b.onclick = () => addShiftSheet(b.dataset.add));
      $('#bulkGo', v).onclick = async () => {
        const lines = $('#bulk', v).value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        const rows = []; const bad = [];
        for (const l of lines) {
          const [d, t, who] = l.split(/\s*[,\t]\s*/);
          const st = findStaff(who || '');
          const date = /^\d{4}-\d{1,2}-\d{1,2}$/.test(d || '') ? ymd(parse(d)) : null;
          if (!date || !S.types.find((x) => x.name === t) || !st) { bad.push(l); continue; }
          rows.push({ work_date: date, shift_type: t, staff_id: st.id });
        }
        if (bad.length) return toast(`확인 필요한 줄 ${bad.length}개: ${bad[0]}`);
        if (!rows.length) return toast('입력된 내용이 없습니다');
        try {
          await q(sb.from('shifts').upsert(rows, { onConflict: 'work_date,shift_type,staff_id', ignoreDuplicates: true }));
          toast(`${rows.length}건 등록했습니다`); render();
        } catch (err) { toast(errText(err)); }
      };
      $('#alGo', v).onclick = async () => {
        try { await rpc('add_leave', { p_date: $('#alD', v).value, p_kind: $('#alK', v).value, p_note: '관리자 등록', p_staff: $('#alS', v).value }); ping(); toast('등록했습니다'); render(); }
        catch (err) { toast(errText(err)); }
      };
      $('#wipe', v).onclick = async () => {
        if (prompt(`${S.month} 근무를 모두 삭제합니다. 확인하려면 "삭제"라고 입력하세요`) !== '삭제') return;
        const [f, t] = monthRange(S.month);
        try { await q(sb.from('shifts').delete().gte('work_date', f).lte('work_date', t)); toast('삭제했습니다'); render(); } catch (err) { toast(errText(err)); }
      };
    },
  };
}

function addShiftSheet(d) {
  openSheet(`<h3>${kd(d)} 근무 추가</h3><form id="af">
    <label>근무유형</label><select id="at">${S.types.map((t) => `<option>${esc(t.name)}</option>`).join('')}</select>
    <label>근무자</label><select id="as">${S.staff.filter((s) => s.active).map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select>
    <button class="b full">추가</button><button class="b sec full" type="button" data-close>닫기</button></form>`,
  (el) => {
    $('#af', el).onsubmit = async (e) => {
      e.preventDefault();
      try { await q(sb.from('shifts').insert({ work_date: d, shift_type: $('#at', el).value, staff_id: $('#as', el).value })); closeSheet(); toast('추가했습니다'); render(); }
      catch (err) { toast(/duplicate/.test(errText(err)) ? '이미 같은 근무가 있습니다' : errText(err)); }
    };
  });
}

async function aStaff() {
  await loadBase();
  return {
    html: `<div class="card"><h3>직원 추가</h3><form id="nf">
      <div class="row"><div class="grow"><label>이름</label><input id="nn" required></div><div class="grow"><label>사번</label><input id="ne" required autocapitalize="off"></div></div>
      <div class="row"><div class="grow"><label>처음 PIN (숫자 6자리)</label><input id="np" inputmode="numeric" maxlength="6" required></div>
      <div class="grow"><label>채혈 순번 (채혈팀만)</label><input id="no" type="number" min="1"></div>
      <div class="grow"><label>권한</label><select id="nr"><option value="staff">직원</option><option value="admin">관리자</option></select></div></div>
      <button class="b full">추가</button></form></div>
    <div class="card"><h3>직원 목록</h3><div style="overflow-x:auto"><table class="t">
      <tr><th>이름</th><th>사번</th><th>권한</th><th>채혈순번</th><th>사용</th><th></th></tr>
      ${S.staff.map((s) => `<tr><td>${esc(s.name)}</td><td>${esc(s.emp_no)}</td>
        <td><select data-role="${s.id}" ${s.id === S.me.id ? 'disabled' : ''}><option value="staff" ${s.role === 'staff' ? 'selected' : ''}>직원</option><option value="admin" ${s.role === 'admin' ? 'selected' : ''}>관리자</option></select></td>
        <td><input type="number" min="1" style="width:70px" data-order="${s.id}" value="${s.blood_order ?? ''}"></td>
        <td><input type="checkbox" style="width:auto" data-active="${s.id}" ${s.active ? 'checked' : ''} ${s.id === S.me.id ? 'disabled' : ''}></td>
        <td><button class="b sec sm" data-pin="${s.id}">PIN 초기화</button></td></tr>`).join('')}
    </table></div><p class="muted">채혈 순번: 휴가 시 다음 번호 직원이 자동으로 채혈을 대신합니다. 사용 해제하면 로그인할 수 없습니다.</p></div>`,
    mount: (v) => {
      $('#nf', v).onsubmit = async (e) => {
        e.preventDefault(); const btn = $('#nf button', v); busy(btn, true);
        try {
          await fnCall('admin-users', { action: 'create', name: $('#nn', v).value, emp_no: $('#ne', v).value.trim(), pin: $('#np', v).value, role: $('#nr', v).value, blood_order: $('#no', v).value });
          toast('추가했습니다'); render();
        } catch (err) { toast(errText(err)); busy(btn, false); }
      };
      const upd = async (id, patch) => { try { await q(sb.from('staff').update(patch).eq('id', id)); await loadBase(); toast('저장했습니다'); } catch (err) { toast(errText(err)); } };
      $$('[data-role]', v).forEach((x) => x.onchange = () => upd(x.dataset.role, { role: x.value }));
      $$('[data-order]', v).forEach((x) => x.onchange = () => upd(x.dataset.order, { blood_order: x.value === '' ? null : Number(x.value) }));
      $$('[data-active]', v).forEach((x) => x.onchange = () => upd(x.dataset.active, { active: x.checked }));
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

async function aReport() {
  const [from, to] = monthRange(S.month);
  const [shifts, swaps] = await Promise.all([getShifts(from, to), getSwaps(400)]);
  const monthSwaps = swaps.filter((r) => r.status === 'approved' && ((r.give_date >= from && r.give_date <= to) || (r.take_date && r.take_date >= from && r.take_date <= to)));
  const types = S.types;
  const per = S.staff.map((s) => {
    const mine = shifts.filter((x) => x.staff_id === s.id);
    const counts = types.map((t) => mine.filter((x) => x.shift_type === t.name).length);
    const hours = mine.reduce((a, x) => a + shiftHours(x), 0);
    return { s, counts, hours, total: mine.length };
  }).filter((r) => r.total);
  const table = `<table class="t" id="sumTable"><tr><th>이름</th>${types.map((t) => `<th>${esc(t.name)}</th>`).join('')}<th>합계</th><th>시간</th></tr>
    ${per.map((r) => `<tr><td>${esc(r.s.name)}</td>${r.counts.map((c) => `<td>${c || ''}</td>`).join('')}<td>${r.total}</td><td>${r.hours}</td></tr>`).join('')}</table>`;
  return {
    html: `<div class="card">${monthBar('pm')}<h3>월별 근무 집계</h3><div style="overflow-x:auto">${per.length ? table : '<p class="muted">근무 없음</p>'}</div>
      <button class="b sec full" id="prSum">집계표 출력</button></div>
    <div class="card"><h3>이 달 승인된 근무변경 (${monthSwaps.length})</h3>
      ${monthSwaps.map((r) => `<div class="item row"><div class="grow">${swapLine(r)}</div><button class="b sec sm" data-print="${r.id}">출력</button></div>`).join('') || '<p class="muted">없음</p>'}
      ${monthSwaps.length ? '<button class="b full" id="prAll">이 달 신청서 모두 출력</button>' : ''}</div>`,
    mount: (v) => {
      bindMonthBar(v, 'pm');
      $$('[data-print]', v).forEach((b) => b.onclick = () => printSwaps([swaps.find((r) => r.id === Number(b.dataset.print))]));
      const all = $('#prAll', v); if (all) all.onclick = () => printSwaps(monthSwaps);
      $('#prSum', v).onclick = () => {
        const [y, m] = S.month.split('-');
        $('#print').innerHTML = `<div class="form"><h1>${y}년 ${Number(m)}월 근무 집계</h1>${per.length ? table.replace('class="t"', '') : ''}
          <table class="appr"><tr><th>작성</th><th>검토</th><th>책임자</th></tr><tr><td></td><td></td><td></td></tr></table></div>`;
        window.print();
      };
    },
  };
}

/* 기존 근무표 프로그램(KUMC 근무표 통합관리) 데이터 가져오기 */
function parseLegacy(text) {
  const d = JSON.parse(text);
  const s = typeof d.state === 'string' ? JSON.parse(d.state) : (d.state || d);
  const ver = (s.scheduleVersions || []).find((v) => v.id === s.activeScheduleId);
  const sv = (ver && ver.schedule) || s.schedule;
  if (!sv || !sv.activeDutyMap) throw new Error('근무표가 들어있지 않은 파일입니다');
  const staff = (s.staff || []).map((x) => ({ emp_no: String(x.id).trim(), name: String(x.name).trim(), active: x.active !== false }));
  const empByName = new Map(staff.map((x) => [x.name, x.emp_no]));
  const shifts = []; const counts = {};
  const add = (date, code, emp) => { shifts.push({ date, code, emp_no: emp }); counts[code] = (counts[code] || 0) + 1; };
  for (const [name, m] of Object.entries(sv.activeDutyMap)) {
    const emp = empByName.get(name); if (!emp) continue;
    for (const [date, codes] of Object.entries(m)) for (const c of (codes || [])) if (c && c !== 'D') add(date, c, emp);
  }
  const r = s.rules || {};
  const capMT = Number(r.wardPhlebotomyMonThu || 10), capTWF = Number(r.wardPhlebotomyTueWedFri || 8);
  const queues = [];
  for (const [date, list] of Object.entries(sv.wardPhlebotomy || {})) {
    if (!list || !list.length) continue;
    const emps = list.map((n) => empByName.get(n)).filter(Boolean);
    queues.push({ date, list: emps });
    const w = parse(date).getDay();
    emps.slice(0, (w === 1 || w === 4) ? capMT : capTWF).forEach((e) => add(date, '병동채혈', e));
  }
  const changes = (s.changes || []).filter((c) => !c.preChange && c.applied !== false && c.exclude && c.include)
    .map((c) => ({ id: c.id, date: c.date, duty: c.duty, exclude: c.exclude, include: c.include, reason: c.reason || '', createdAt: c.createdAt || '' }));
  return { staff, shifts, queues, counts, changes, from: sv.startDate, to: sv.endDate, savedAt: d.savedAt || '' };
}

async function aImport() {
  return {
    html: `<div class="card"><h3>기존 근무표 프로그램에서 가져오기</h3>
      <p class="muted">기존 프로그램의 <b>근무표 데이터 (자동저장).json</b> 파일을 선택하세요. 직원 계정, 근무(N1·N2·A~P·F1·F2·H·J), 병동채혈 순번이 한 번에 들어옵니다. 같은 기간의 기존 근무는 지우고 다시 넣습니다.</p>
      <input type="file" id="lf" accept=".json,application/json">
      <div id="lprev"></div></div>`,
    mount: (v) => {
      $('#lf', v).onchange = async (e) => {
        const f = e.target.files[0]; if (!f) return;
        let data;
        try { data = parseLegacy(await f.text()); } catch (err) { $('#lprev', v).innerHTML = `<p class="notice">읽을 수 없는 파일입니다: ${esc(errText(err))}</p>`; return; }
        const known = new Set(S.types.map((t) => t.name));
        const unknown = Object.keys(data.counts).filter((c) => !known.has(c));
        const newStaff = data.staff.filter((x) => !S.staff.find((s) => s.emp_no === x.emp_no));
        $('#lprev', v).innerHTML = `<div class="notice ok" style="margin-top:12px">
          기간 <b>${esc(data.from)} ~ ${esc(data.to)}</b> (저장 ${esc(data.savedAt)})<br>
          직원 ${data.staff.length}명 (새로 만들 계정 ${newStaff.length}명)<br>
          근무 ${data.shifts.length}건: ${Object.entries(data.counts).map(([k, n]) => `${esc(k)} ${n}`).join(', ')}<br>
          병동채혈 순번 ${data.queues.length}일<br>
          근무변경 ${data.changes.length}건 (사전변경 제외 → 근무변경 목록에 승인 이력으로 들어갑니다)</div>
          ${unknown.length ? `<p class="notice">근무유형에 없는 코드: <b>${unknown.map(esc).join(', ')}</b> — 관리 → 근무유형에서 먼저 추가하세요. (추가하지 않으면 해당 근무는 빠집니다)</p>` : ''}
          <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="lemp" style="width:auto" checked> 처음 PIN = 0 + 사번 (예: 사번 01580 → 001580)</label>
          <label>또는 모두 같은 처음 PIN (숫자 6자리)</label>
          <input id="lpin" inputmode="numeric" maxlength="6" placeholder="위 체크를 끄면 입력">
          <p class="muted">어느 쪽이든 첫 로그인 때 본인 PIN으로 바꾸게 됩니다.</p>
          <button class="b full" id="lgo">가져오기</button>`;
        $('#lgo', v).onclick = async (ev) => {
          const pin = $('#lpin', v).value;
          const fromEmp = $('#lemp', v).checked;
          if (!fromEmp && !/^\d{6}$/.test(pin)) return toast('처음 PIN은 숫자 6자리입니다');
          if (!confirm(`${data.from} ~ ${data.to} 근무를 새로 넣습니다. 진행할까요?`)) return;
          busy(ev.target, true);
          try {
            const res = await fnCall('admin-users', { action: 'import', pin, pin_from_emp: fromEmp, staff: data.staff, shifts: data.shifts, queues: data.queues, from: data.from, to: data.to });
            await loadBase();
            const ch = data.changes.length ? await rpc('import_legacy_changes', { p: data.changes }) : { added: 0, skipped: [] };
            $('#lprev', v).innerHTML = `<div class="notice ok">완료: 계정 ${res.created}명 생성, 근무 ${res.shifts}건, 병동채혈 순번 ${res.queue}건, 근무변경 ${ch.added}건
              ${ch.skipped.length ? `<br>근무변경 건너뜀: ${ch.skipped.map(esc).join(', ')}` : ''}
              ${res.failed.length ? `<br>계정 실패: ${res.failed.map(esc).join(', ')}` : ''}${res.unknown.length ? `<br>빠진 코드: ${res.unknown.map(esc).join(', ')}` : ''}</div>`;
          } catch (err) { toast(errText(err)); busy(ev.target, false); }
        };
      };
    },
  };
}

function printSwaps(list) {
  list = list.filter(Boolean);
  if (!list.length) return;
  $('#print').innerHTML = `<div class="form">${list.map((r) => {
    const req = S.staff.find((s) => s.id === r.requester_id) || {};
    const tgt = S.staff.find((s) => s.id === r.target_id) || {};
    return `<div class="page"><h1>근무변경신청서</h1>
      <table>
        <tr><th>신청일</th><td>${new Date(r.created_at).toLocaleDateString('ko-KR')}</td><th>상태</th><td>${STATUS[r.status]}${r.decided_at && r.status === 'approved' ? ` (${new Date(r.decided_at).toLocaleDateString('ko-KR')})` : ''}</td></tr>
        <tr><th>신청자</th><td>${esc(req.name)} (${esc(req.emp_no)})</td><th>상대자</th><td>${esc(tgt.name)} (${esc(tgt.emp_no)})</td></tr>
        <tr><th>변경 내용</th><td colspan="3">${kd(r.give_date)} ${esc(r.give_type)} : ${esc(req.name)} → ${esc(tgt.name)}
          ${r.take_date ? `<br>${kd(r.take_date)} ${esc(r.take_type)} : ${esc(tgt.name)} → ${esc(req.name)} (맞교환)` : ''}</td></tr>
        <tr><th>사유</th><td colspan="3">${esc(r.reason || '')}</td></tr>
        ${r.source ? `<tr><th>비고</th><td colspan="3">${esc(r.source)}에서 처리된 근무변경 (전자서명 없음)</td></tr>` : ''}
        <tr class="sign"><th>신청자 서명</th><td>${r.requester_sign ? `<img src="${r.requester_sign}">` : ''}</td><th>상대자 서명</th><td>${r.target_sign ? `<img src="${r.target_sign}">` : ''}</td></tr>
        ${r.admin_note ? `<tr><th>관리자 메모</th><td colspan="3">${esc(r.admin_note)}</td></tr>` : ''}
      </table>
      <table class="appr"><tr><th>담당</th><th>책임자</th><th>실장</th></tr><tr><td></td><td></td><td></td></tr></table></div>`;
  }).join('')}</div>`;
  setTimeout(() => window.print(), 150);
}

boot();
