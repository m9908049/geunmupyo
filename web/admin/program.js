(() => {
'use strict';

const APP_VERSION = '2.2.0';
const STORAGE_KEY = 'kumc-duty-scheduler-v1';
const DAY_NAMES = ['일','월','화','수','목','금','토'];
const DUTY_ORDER = ['N1','N2','A','B1','B2','C1','C2','G','I1','I2','K','L','P','F1','F2','H','J'];
// 증원 코드: 토요일 미생물은 K, L 다음 K2, L2, K3, L3 …  휴일 당직은 F1, F2 다음 F3, F4 …
const isMicroCode=d=>/^[KL]\d*$/.test(String(d||'').trim());
const isHolFCode=d=>/^F\d+$/.test(String(d||'').trim());
const isExtraCode=d=>/^[KL]\d+$/.test(String(d||'').trim())||/^F([3-9]|\d{2,})$/.test(String(d||'').trim());
function microCodeAt(i){return (i%2?'L':'K')+(i>=2?String(Math.floor(i/2)+1):'')}
function microIndex(d){const m=String(d||'').match(/^([KL])(\d*)$/);if(!m)return -1;const n=m[2]?Number(m[2]):1;return (n-1)*2+(m[1]==='L'?1:0)}
// 정렬 순서: 기본 순서에 증원 코드를 같은 계열 뒤에 끼워 넣음
function dutyRank(d){d=String(d||'').trim();const i=DUTY_ORDER.indexOf(d);if(i>=0)return i;
  if(isMicroCode(d))return DUTY_ORDER.indexOf('L')+microIndex(d)/100;
  if(isHolFCode(d))return DUTY_ORDER.indexOf('F2')+Number(d.slice(1))/100;return 999}
function sortDuties(list){return [...new Set(list)].sort((a,b)=>dutyRank(a)-dutyRank(b))}
// 근무표 기간에 실제로 쓰인 증원 코드
function extraCodesUsed(sc=state.schedule){const out=new Set();Object.values(sc?.duties||{}).forEach(m=>Object.values(m||{}).forEach(d=>{if(isExtraCode(d))out.add(d)}));return out}
// 그날 다음 증원 코드 (미생물: K2→L2→K3…, 휴일: F3→F4…)
function nextExtraCode(dateKey,family,sc=state.schedule){
  const used=Object.values(sc?.duties||{}).map(m=>m?.[dateKey]).filter(Boolean);
  if(family==='micro'){let i=2;while(used.includes(microCodeAt(i)))i++;return microCodeAt(i)}
  let n=3;while(used.includes('F'+n))n++;return 'F'+n;
}
const DEFAULT_RULES = {
  nightNextDayOff:true,
  weekendConflictCheck:true,
  excludeMicroSaturday:true,
  excludeMicroSunday:true,
  excludeEmergencySaturday:true,
  excludeEmergencySunday:true,
  enableNightGroup:true,
  enableExceptionGroup:true,
  enableEmergencyPartGroup:true,
  enablePhlebotomyRoomGroup:true,
  enableTransportGroup:true,
  enableMicroGroup:true,
  enableHolidayPartGroup:true,
  wardPhlebotomyMax:15,
  wardPhlebotomyMonThu:10,
  wardPhlebotomyTueWedFri:7,
  wardPhlebotomyTueWedFriNoLeave:8,
  approvalBodyFontSize:9,
  approvalSignFontSize:12,
  approvalMarginTop:8,
  approvalMarginRight:8,
  approvalMarginBottom:8,
  approvalMarginLeft:8,
  nightApprovalNoteEnabled:false,
  nightApprovalNote:'N1·N2는 2인 1조 순환 배치입니다. 근무 다음 날 휴무 여부는 편성 로직 설정을 반영합니다.',
  holidayApprovalNoteEnabled:true,
  holidayApprovalNote:'토요일과 일요일·휴일 근무를 설정된 조 순서에 따라 배치했습니다. 자동 배제·대체 내역은 별도 보고서와 엑셀 시트에서 확인할 수 있습니다.',
  nightGuideEnabled:true,
  nightGuideText:'[ 야간근무 안내 ]\nN1·N2는 2인 1조 순환 배치입니다.\n근무 다음 날 휴무 여부는 편성 로직 설정을 반영합니다.',
  holidayGuideEnabled:true,
  holidayGuideText:'[ 토요일 근무 설명 ]\nA, B1, B2 : 응급검사실 오후 근무 (08:30 ~ 19:30)\nC1, C2, P : 응급검사실 오전 근무 (08:30 ~ 13:00)\nG, I1, I2 : 외래검사실 오전 근무 (07:00 ~ 13:00)\nK, L : 미생물 오후 근무 (08:30 ~ 13:00)\n\n[ 일요일, 휴일 근무 설명 ]\nF1, F2, H : 응급검사실 오후 근무 (08:30 ~ 19:30)\n\n# 근무 변경시 주당 52시간이 넘지 않도록 주의해주세요.',
  phlebotomyApprovalNoteEnabled:false,
  phlebotomyApprovalNote:'',
  attendanceBodyFontSize:9,
  attendanceSignFontSize:12,
  attendanceMarginTop:8,
  attendanceMarginRight:8,
  attendanceMarginBottom:8,
  attendanceMarginLeft:8,
  attendanceNoteEnabled:false,
  attendanceNote:'※ 상기 당직근태 내역을 확인합니다.',
  attendanceCodeWeekdayNight:'N',
  attendanceCodeWeekendNight:'WN',
  attendanceCodeHolidayNight:'N2',
  attendanceCodeSaturdaySpecial:'H',
  attendanceCodeWeekendDay:'WD',
  attendanceCodeHolidayDay:'D',
  attendanceLegendHolidayDay:'임상병리(당직) / 평일(공휴일) / 8:30~17:30',
  attendanceLegendWeekdayNight:'임상병리(대직당직) / 평일야간 / 17:30~익일08:30',
  attendanceLegendSaturdaySpecial:'공통(토요당직-신) / 토요일 / 8:30~13:00',
  attendanceLegendHolidayNight:'임상병리과(평일,토요일) / 평일(공휴일)야간 / 17:30~익일08:30',
  attendanceLegendWeekendDay:'진단검사(토,일) / 토요일,일요일 / 08:30~19:30',
  attendanceLegendWeekendNight:'진단검사(토,일야간) / 토요일,일요일 야간 / 19:30~익일8:30',
  nightDocLeft:'문서서류번호',nightDocBase:'00000-0000-0000-000',nightDocCycle:'yyYmm',nightDocDay:1,
  holidayDocLeft:'문서서류번호',holidayDocBase:'00000-0000-0000-000',holidayDocCycle:'yyYmm',holidayDocDay:1,
  attendanceDocLeft:'문서서류번호',attendanceDocBase:'00000-0000-0000-000',attendanceDocCycle:'yyYmm',attendanceDocDay:1
};
const GROUP_META = [
  ['열외조','열외조 (A·C1·C2)',3,true],
  ['나이트조','나이트조 (N1·N2)',2,true],
  ['미생물조','미생물조 (K·L)',2,true],
  ['미생물(나이트)조','미생물(나이트) 배제',1,false],
  ['응급파트조','응급파트조 (G)',1,true],
  ['채혈실조','채혈실조 (I1·I2)',2,true],
  ['검체이송조','검체이송조 (P)',1,true],
  ['근무배제조','평일 근무배제 대상',1,false],
  ['휴직조','휴직자',1,false],
  ['휴일파트조','휴일파트조 (H·J)',1,true],
  ['일요일대체_혈액은행','주말 대체 - 혈액은행',1,true],
  ['일요일대체_응급검사실','주말 대체 - 응급검사실',1,true],
  ['병동채혈조','병동채혈 가능자',1,true],
  ['혈액은행근무자','혈액은행 소속',1,false],
  ['응급검사실근무자','응급검사실 소속',1,false]
].map(([key,label,step,rotates]) => ({key,label,step,rotates}));

const STAFF_ROWS = [];

const SEED_GROUPS = {
 '열외조':[],
 '나이트조':[],
 '미생물조':[],
 '미생물(나이트)조':[],
 '응급파트조':[],
 '채혈실조':[],
 '검체이송조':[],
 '근무배제조':[],
 '휴직조':[],
 '휴일파트조':[],
 '일요일대체_혈액은행':[],
 '일요일대체_응급검사실':[],
 '병동채혈조':[],
 '혈액은행근무자':[],
 '응급검사실근무자':[]
};

const SEED_CHANGES = [
].map((r,i)=>({id:'C'+(i+1),date:r[0],duty:r[1],exclude:r[2],include:r[3],reason:r[4],applied:true,createdAt:'2026-08-27'}));

function seedState(){
  const contract = {};
  const groups={}; GROUP_META.forEach(g=>groups[g.key]=[...(SEED_GROUPS[g.key]||[])]);
  const offsets={}; GROUP_META.forEach(g=>offsets[g.key]=0);
  return {
    version:APP_VERSION,
    settings:{department:'고려대학교 안산병원 진단검사의학과',startDate:'2026-09-01',endDate:'2026-11-30',round:0,approvers:{deputy:'',chief:'',manager:''}},
    staff:STAFF_ROWS.map(([id,name])=>({id,name,contractEnd:contract[name]||'',active:true})),
    groups,offsets,rules:structuredClone(DEFAULT_RULES),
    holidays:['2026-09-24','2026-09-25','2026-09-26','2026-10-03','2026-10-05','2026-10-09'],
    changes:structuredClone(SEED_CHANGES),
    leaves:[],
    attendanceEdits:{},
    scheduleVersions:[],
    activeScheduleId:'',
    schedule:null,
    audit:[{at:new Date().toISOString(),type:'초기화',message:'제공된 기본정보와 변경요청을 초기값으로 등록'}],
    ui:{view:'dashboard',selectedGroup:'나이트조',attendanceMonth:'2026-09'}
  };
}

(function injectCustomStyles(){
  let style=document.getElementById('kumc-custom-patch-styles');
  if(!style){
    style=document.createElement('style');
    style.id='kumc-custom-patch-styles';
    document.head.appendChild(style);
  }
  style.textContent=`
    /* 1. 등록 휴일 연두색 음영 최우선 적용 (결재문서 & 당직근태) */
    .approval-table tr.registered-holiday td,
    .approval-table td.registered-holiday,
    .night-sheet tr.registered-holiday td,
    .holiday-sheet tr.registered-holiday td,
    .phlebotomy-sheet tr.registered-holiday td,
    .attendance-table th.registered-holiday,
    .attendance-table td.registered-holiday {
      background: #d9f2d0 !important;
      color: #111 !important;
    }
    .attendance-table td.attendance-editable.registered-holiday:focus {
      background: #fff !important;
    }

    /* 2. 대직 로직 투입 인원 진한 파란색 표기 */
    .sub-person {
      color: #0038a8 !important;
      font-weight: 900 !important;
    }
    .data-table td.sub-duty {
      color: #0038a8 !important;
      font-weight: 900 !important;
    }
    .legend span.sub-duty {
      color: #0038a8;
      font-weight: 900;
      border-color: #9bb8e8;
      background: #eef4ff;
    }

    /* 3. 휴일근무표 안내문 잘림 방지 및 좌우 높이 자동 균형 */
    .holiday-sheet {
      display: flex !important;
      flex-direction: column !important;
      height: 210mm !important;
      max-height: 210mm !important;
      overflow: hidden !important;
    }
    .holiday-sheet .approval-title {
      margin: 0.5mm 0 1.2mm !important;
      flex-shrink: 0;
    }
    .holiday-sheet .approval-meta {
      margin-bottom: 1.2mm !important;
      flex-shrink: 0;
    }
    .holiday-sheet .holiday-body-grid {
      display: grid;
      grid-template-columns: 1.45fr .75fr;
      gap: 5mm;
      height: var(--holiday-content-h, 146mm);
      max-height: var(--holiday-content-h, 146mm);
      flex: 0 0 var(--holiday-content-h, 146mm);
      min-height: 0;
      align-items: stretch;
    }
    .holiday-sheet .holiday-col {
      display: flex;
      flex-direction: column;
      height: 100%;
      min-height: 0;
    }
    .holiday-sheet .holiday-col h3 {
      margin: 0 0 1mm !important;
      font-size: 9.5pt;
      text-align: center;
      flex-shrink: 0;
    }
    .holiday-sheet .holiday-guide-box {
      margin-top: 1.8mm !important;
      height: auto !important;
      min-height: 0 !important;
      max-height: none !important;
      overflow: visible !important;
      padding: 2mm 2.8mm !important;
      line-height: 1.32 !important;
      font-size: 7.8pt !important;
      flex: 0 0 auto !important;
      box-sizing: border-box;
    }
    .holiday-sheet .holiday-guide-box .guide-line {
      margin-bottom: 0.4mm !important;
      min-height: 1.25em !important;
    }
    .holiday-sheet .holiday-guide-box .guide-line.red {
      padding-bottom: 0.8mm !important;
      margin-bottom: 1mm !important;
    }
    .holiday-sheet .approval-table.sat-table,
    .holiday-sheet .approval-table.sun-table {
      width: 100%;
      flex: 1 1 auto;
      height: 100%;
      min-height: 0;
    }
    .holiday-sheet .approval-table.sat-table th,
    .holiday-sheet .approval-table.sat-table td,
    .holiday-sheet .approval-table.sun-table th,
    .holiday-sheet .approval-table.sun-table td {
      padding: 0 2px !important;
      line-height: 1.1 !important;
      height: auto !important;
      min-height: 0 !important;
    }
    .holiday-sheet.with-footer .approval-footer {
      margin-top: auto !important;
      padding-top: 1.5mm !important;
      padding-bottom: 0.5mm !important;
      flex-shrink: 0;
    }

    /* 4. 06 근무변경 & 07 근무표 52시간 초과 붉은색 음영 */
    .data-table td.change-num-error,
    .data-table td.over52-sun,
    .data-table td.over52-name {
      background: #f8b4b4 !important;
      color: #7a0c0c !important;
      font-weight: 900 !important;
      box-shadow: inset 0 0 0 2px #d9383a;
    }
    .legend span.over52-legend {
      background: #f8b4b4;
      color: #7a0c0c;
      font-weight: 900;
      border-color: #d9383a;
    }
    .change-status-cell {
      text-align: left !important;
      font-size: 12px;
      line-height: 1.45;
      white-space: normal !important;
      min-width: 210px;
    }
    .change-status-ok { color: #17664f; font-weight: 700; }
    .change-status-err { color: #b33a3a; font-weight: 800; }
    .change-hours-tag {
      display: inline-block; margin-left: 6px; padding: 2px 6px;
      border-radius: 4px; background: #edf3f8; color: #2b465f;
      font-size: 11px; font-weight: 700;
    }
    .change-hours-tag.over {
      background: #fcecec; color: #b33a3a; border: 1px solid #e6bcbc;
    }

    /* 5. 근무할 근무자 컴팩트 콤보박스 (표 스크롤 틀을 깨뜨리지 않는 fixed 드롭다운) */
    .person-combo {
      position: relative;
      display: inline-flex;
      align-items: center;
      width: 104px;
      max-width: 100%;
      vertical-align: middle;
    }
    .modal .person-combo {
      width: 100%;
    }
    .person-combo input[data-change-field="include"],
    .person-combo input[name="include"] {
      width: 100% !important;
      min-width: 0 !important;
      height: 30px !important;
      padding: 4px 22px 4px 8px !important;
      font-size: 12.5px !important;
      border: 1px solid #cbd5e1 !important;
      border-radius: 6px !important;
      background: #fff !important;
      color: #172534 !important;
      box-sizing: border-box !important;
    }
    .person-combo input[data-change-field="include"]:focus,
    .person-combo input[name="include"]:focus {
      outline: none !important;
      border-color: #2b6cb0 !important;
      box-shadow: 0 0 0 2px rgba(43,108,176,.15) !important;
    }
    .person-combo input.invalid-person {
      border-color: #d9383a !important;
      background: #fff5f5 !important;
      color: #9e1c1c !important;
      font-weight: 700;
    }
    .person-combo-btn {
      position: absolute !important;
      right: 2px !important;
      top: 2px !important;
      bottom: 2px !important;
      width: 20px !important;
      min-width: 20px !important;
      padding: 0 !important;
      margin: 0 !important;
      border: 0 !important;
      background: transparent !important;
      color: #64748b !important;
      cursor: pointer;
      font-size: 9px !important;
      line-height: 1 !important;
      display: flex;
      align-items: center;
      justify-content: center;
      border-radius: 4px;
      box-shadow: none !important;
    }
    .person-combo-btn:hover {
      background: #f1f5f9 !important;
      color: #15385b !important;
    }
    .person-combo-menu {
      position: fixed;
      min-width: 172px;
      max-height: 224px;
      overflow-y: auto;
      background: #ffffff;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      box-shadow: 0 12px 28px -4px rgba(15, 23, 42, 0.22), 0 4px 10px -2px rgba(15, 23, 42, 0.1);
      z-index: 99999;
      margin: 0;
      padding: 5px;
      list-style: none;
      text-align: left;
    }
    .person-combo-menu::-webkit-scrollbar { width: 6px; }
    .person-combo-menu::-webkit-scrollbar-track { background: #f8fafc; border-radius: 6px; }
    .person-combo-menu::-webkit-scrollbar-thumb { background: #cbd5e1; border-radius: 6px; }
    .person-combo-menu::-webkit-scrollbar-thumb:hover { background: #94a3b8; }
    .person-combo-menu li {
      padding: 6px 9px;
      font-size: 12.5px;
      color: #1e293b;
      cursor: pointer;
      border-radius: 6px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
    }
    .person-combo-menu li + li { margin-top: 1px; }
    .person-combo-menu li:hover,
    .person-combo-menu li.kb-focus {
      background: #eff6ff;
      color: #1d4ed8;
      font-weight: 700;
    }
    .person-combo-menu li.active {
      background: #dbeafe;
      color: #1e40af;
      font-weight: 700;
    }
    .person-combo-menu li.clear-item {
      color: #64748b;
      border-bottom: 1px dashed #e2e8f0;
      border-radius: 4px 4px 0 0;
      margin-bottom: 3px;
      padding-bottom: 6px;
      font-size: 11.5px;
    }
    .person-combo-menu li.empty-item {
      color: #94a3b8;
      font-size: 11.5px;
      padding: 8px 9px;
      cursor: default;
    }
    .person-combo-menu mark.combo-hl {
      background: #fef08a;
      color: #854d0e;
      font-weight: 800;
      padding: 0 1px;
      border-radius: 2px;
    }
    .person-combo-menu .combo-sub {
      font-size: 10.5px;
      color: #64748b;
      background: #f1f5f9;
      padding: 1px 6px;
      border-radius: 999px;
      font-weight: 600;
      flex-shrink: 0;
    }
    .person-combo-menu li.active .combo-sub {
      background: #bfdbfe;
      color: #1e3a8a;
    }
  `;
})();

let state = loadState();
const main = document.getElementById('main');
const nav = document.getElementById('nav');

const PARTS=['기사장','사무실','자동화검사실','혈액검사실','혈액은행','진단유전','미생물검사실','외래검사실'];
function normalizeStaffItem(s={}){
  return {
    ...s,
    id: String(s.id ?? ''),
    name: String(s.name ?? ''),
    part: String(s.part ?? ''),
    dutyStart: String(s.dutyStart ?? ''),
    contractEnd: String(s.contractEnd ?? ''),
    active: s.active !== false
  };
}

function migratedRules(sr={}){
  const rules={...DEFAULT_RULES,...sr};
  if('excludeMicroNight' in sr){if(!('excludeMicroSaturday' in sr))rules.excludeMicroSaturday=!!sr.excludeMicroNight;if(!('excludeMicroSunday' in sr))rules.excludeMicroSunday=!!sr.excludeMicroNight}
  if('excludeEmergencyPart' in sr){if(!('excludeEmergencySaturday' in sr))rules.excludeEmergencySaturday=!!sr.excludeEmergencyPart;if(!('excludeEmergencySunday' in sr))rules.excludeEmergencySunday=!!sr.excludeEmergencyPart}
  for(const side of ['Top','Right','Bottom','Left'])if(`printMargin${side}` in sr){if(!(`approvalMargin${side}` in sr))rules[`approvalMargin${side}`]=sr[`printMargin${side}`];if(!(`attendanceMargin${side}` in sr))rules[`attendanceMargin${side}`]=sr[`printMargin${side}`]}
  if(!('approvalBodyFontSize' in sr))rules.approvalSignFontSize=12;
  return rules;
}
function normalizeScheduleVersions(target,hadActiveId=Object.prototype.hasOwnProperty.call(target,'activeScheduleId')){
  target.staff=(target.staff||[]).map(normalizeStaffItem);
  const currentStaff=(target.staff||[]).filter(s=>s.active).map(s=>({...s}));
  const legacyEdits={...(target.attendanceEdits||{})};
  let versions=Array.isArray(target.scheduleVersions)?target.scheduleVersions:[];
  versions=versions.map((record,index)=>{
    const schedule=record?.schedule||record;if(!schedule||!Array.isArray(schedule.dates))return null;
    schedule.staffSnapshot=Array.isArray(schedule.staffSnapshot)&&schedule.staffSnapshot.length?schedule.staffSnapshot.map(normalizeStaffItem):currentStaff.map(s=>({...s}));
    schedule.attendanceEdits={...(schedule.attendanceEdits||(!index?legacyEdits:{}))};
    const id=record.id||schedule.versionId||uid('SV');schedule.versionId=id;
    return {id,createdAt:record.createdAt||schedule.generatedAt||new Date().toISOString(),startDate:record.startDate||schedule.startDate||target.settings?.startDate||'',endDate:record.endDate||schedule.endDate||target.settings?.endDate||'',round:Number.isFinite(Number(record.round))?Number(record.round):Number(schedule.round)||0,schedule};
  }).filter(Boolean);
  if(!versions.length&&target.schedule&&Array.isArray(target.schedule.dates)){
    const schedule=target.schedule,id=schedule.versionId||uid('SV');schedule.versionId=id;
    schedule.staffSnapshot=Array.isArray(schedule.staffSnapshot)&&schedule.staffSnapshot.length?schedule.staffSnapshot.map(normalizeStaffItem):currentStaff.map(s=>({...s}));
    schedule.attendanceEdits={...(schedule.attendanceEdits||legacyEdits)};
    versions.push({id,createdAt:schedule.generatedAt||new Date().toISOString(),startDate:schedule.startDate||target.settings?.startDate||'',endDate:schedule.endDate||target.settings?.endDate||'',round:Number(schedule.round)||0,schedule});
    target.activeScheduleId=id;
  }
  target.scheduleVersions=versions;
  if(!hadActiveId&&versions.length&&!target.activeScheduleId)target.activeScheduleId=versions.at(-1).id;
  if(typeof target.activeScheduleId!=='string')target.activeScheduleId='';
  const active=versions.find(v=>v.id===target.activeScheduleId);
  target.schedule=active?.schedule||null;
  target.attendanceEdits={};
  target.version=APP_VERSION;
  return target;
}
function loadState(){
  try{
    const base=seedState();
    base.staff=(base.staff||[]).map(normalizeStaffItem);
    const raw=localStorage.getItem(STORAGE_KEY); if(!raw) return base;
    const saved=JSON.parse(raw);
    const sr=saved.rules||{},rules=migratedRules(sr);
    return normalizeScheduleVersions({...base,...saved,settings:{...base.settings,...saved.settings,approvers:{...base.settings.approvers,...(saved.settings?.approvers||{})}},rules,attendanceEdits:{...(saved.attendanceEdits||{})},ui:{...base.ui,...(saved.ui||{})}},Object.prototype.hasOwnProperty.call(saved,'activeScheduleId'));
  }catch(e){
    console.warn(e);
    const base=seedState();
    base.staff=(base.staff||[]).map(normalizeStaffItem);
    return base;
  }
}
let saveTimer;
function saveState(message){
  clearTimeout(saveTimer); const el=document.getElementById('saveState'); if(el)el.textContent='저장 중…';
  saveTimer=setTimeout(()=>{try{const payload={...state,schedule:null};localStorage.setItem(STORAGE_KEY,JSON.stringify(payload));if(el)el.textContent='저장됨 · 서버 전송 중';window.dispatchEvent(new Event('kumc-state-saved'));if(message)toast(message)}catch(e){console.error(e);if(el)el.textContent='저장 실패';toast('저장 공간이 부족합니다. 사용하지 않는 근무버전을 삭제하세요.')}},180);
}
function audit(type,message){state.audit.unshift({at:new Date().toISOString(),type,message});state.audit=state.audit.slice(0,300)}
function esc(v){return String(v??'').replace(/[&<>'"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c]))}
function pad(n){return String(n).padStart(2,'0')}
function isoDate(d){return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`}
function todayKey(){return isoDate(new Date())}
function parseDate(s){if(!s)return null; const p=String(s).slice(0,10).split('-').map(Number);if(p.length!==3||p.some(Number.isNaN))return null;return new Date(p[0],p[1]-1,p[2])}
function addDays(s,n){const d=parseDate(s);d.setDate(d.getDate()+n);return isoDate(d)}
function excelDate(v){if(v instanceof Date)return isoDate(v);if(typeof v==='number'){const d=new Date(Date.UTC(1899,11,30)+v*86400000);return d.toISOString().slice(0,10)}if(typeof v==='string'){const d=new Date(v);return Number.isNaN(d.getTime())?'':isoDate(d)}return ''}
function dateLabel(s){const d=parseDate(s);return d?`${d.getFullYear()}.${pad(d.getMonth()+1)}.${pad(d.getDate())} (${DAY_NAMES[d.getDay()]})`:''}
function documentCycleCode(type,ym,day){const [year,month]=String(ym||'').split('-'),m=Number(month)||1,yy=String(year||'').slice(-2);if(type==='yymmdd')return yy+pad(m)+pad(day||1);if(type==='yyYmm')return yy+'Y'+pad(m);if(type==='yyQTn')return yy+'QT'+Math.ceil(m/3);if(type==='yyHAn')return yy+'HA'+(m<=6?1:2);if(type==='yyyyY')return year+'Y';return''}
function documentSettings(kind){const r={...DEFAULT_RULES,...(state.rules||{})};return {left:r[kind+'DocLeft'],base:r[kind+'DocBase'],cycle:r[kind+'DocCycle'],day:r[kind+'DocDay']}}
function documentNumber(kind,ym){
  const d=documentSettings(kind);
  if(!d.cycle||!String(d.cycle).trim())return '';
  const code=documentCycleCode(d.cycle,ym,d.day);
  return `${d.base||''}${code?'-'+code:''}`;
}
function documentHeader(kind,ym){const d=documentSettings(kind);return `<div class="document-number-row"><span>${esc(d.left||'')}</span><span>${esc(documentNumber(kind,ym))}</span></div>`}
function monthLabel(m){const [y,mo]=m.split('-');return `${y}년 ${Number(mo)}월`}
function monthKeys(){const a=parseDate(state.settings.startDate),b=parseDate(state.settings.endDate);if(!a||!b)return[];const out=[];let d=new Date(a.getFullYear(),a.getMonth(),1);const end=new Date(b.getFullYear(),b.getMonth(),1);while(d<=end){out.push(`${d.getFullYear()}-${pad(d.getMonth()+1)}`);d.setMonth(d.getMonth()+1)}return out}
function rotate(arr,n){if(!arr?.length)return[];const k=((n%arr.length)+arr.length)%arr.length;return arr.slice(k).concat(arr.slice(0,k))}
function effectiveGroup(key){return rotate(state.groups[key]||[],state.offsets[key]||0)}
function activeNames(){return state.staff.filter(s=>s.active).map(s=>s.name)}
function staffByName(name){return state.staff.find(s=>s.name===name)}
function scheduleStaffList(){return state.schedule?.staffSnapshot?.length?state.schedule.staffSnapshot:state.staff.filter(s=>s.active)}
function scheduleStaffByName(name){return scheduleStaffList().find(s=>s.name===name)||staffByName(name)}
// 직원명단 정렬: 정규직(당직시작일·계약종료일 없음)은 위에 사번 입사년도·순번 순(97183=1997, 01580=2001, 10A05=2010년 1005번째),
// 계약직(당직시작일 또는 계약종료일 있음)은 아래에 당직시작일 빠른 순
function empKey(id){
  const d=String(id||'').trim();if(!d)return Infinity;
  // 사번 = 입사년도 2자리 + 순번 3자리. 순번 999 다음은 영문 1자 + 숫자 2자리 (A00=1000, A99=1099, B00=1100 …)
  const m=d.match(/^(\d{2})(\d{3}|[A-Za-z]\d{2})$/);
  if(m){const yy=Number(m[1]),q=m[2],seq=/^\d/.test(q)?Number(q):1000+(q.toUpperCase().charCodeAt(0)-65)*100+Number(q.slice(1));return ((yy>=50?1900:2000)+yy)*10000+seq}
  if(/^\d+$/.test(d))return 1e9+Number(d);
  return 2e9;
}
function sortStaffList(){
  const isContract=s=>!!(String(s.dutyStart||'').trim()||String(s.contractEnd||'').trim());
  const ko=(a,b)=>String(a.name||'').localeCompare(String(b.name||''),'ko');
  state.staff.sort((a,b)=>{
    const ca=isContract(a),cb=isContract(b);if(ca!==cb)return ca?1:-1;
    if(ca){const x=String(a.dutyStart||'9999'),y=String(b.dutyStart||'9999');if(x!==y)return x<y?-1:1;const p=String(a.contractEnd||'9999'),q=String(b.contractEnd||'9999');if(p!==q)return p<q?-1:1;return ko(a,b)}
    const ka=empKey(a.id),kb=empKey(b.id);if(ka!==kb)return ka<kb?-1:1;return ko(a,b);
  });
}
function contractEligible(name,date){const s=staffByName(name)||scheduleStaffByName(name);return !!s&&s.active&&(!s.contractEnd||date<=s.contractEnd)}
function eligible(name,date){const s=staffByName(name)||scheduleStaffByName(name);return !!s&&s.active&&(!s.dutyStart||date>=s.dutyStart)&&(!s.contractEnd||date<=s.contractEnd)}
function isRegisteredHoliday(dateInfo){
  if(!dateInfo)return false;
  const key=typeof dateInfo==='string'?dateInfo:dateInfo.key;
  if(Array.isArray(state.holidays)&&state.holidays.includes(key))return true;
  return !!dateInfo.registeredHoliday;
}
function isSubstituteAssignment(name,date,duty){
  const sc=state.schedule;
  if(!sc||!name||!date)return false;
  if(sc.substitutedCells&&sc.substitutedCells[name+'|'+date]){
    const baseDuty=sc.baseDuties?.[name]?.[date];
    if(!baseDuty||!duty||baseDuty===duty)return true;
  }
  if(Array.isArray(sc.backfills)&&sc.backfills.some(b=>b.date===date&&b.replacement===name&&(!duty||b.duty===duty)))return true;
  if(Array.isArray(sc.substitutions)&&sc.substitutions.some(s=>s.date===date&&s.replacement===name))return true;
  return false;
}
function uid(prefix='I'){return prefix+Date.now().toString(36)+Math.random().toString(36).slice(2,6)}
function toast(message){const el=document.getElementById('toast');el.textContent=message;el.classList.add('show');clearTimeout(toast.t);toast.t=setTimeout(()=>el.classList.remove('show'),2600)}
function confirmBox(title,body,okText='확인'){
  return new Promise(resolve=>{const host=document.getElementById('modal');host.hidden=false;host.innerHTML=`<div class="modal"><h2>${esc(title)}</h2><div class="notice warn">${body}</div><div class="modal-actions"><button class="btn" data-modal="cancel">취소</button><button class="btn danger" data-modal="ok">${esc(okText)}</button></div></div>`;host.onclick=e=>{const x=e.target.closest('[data-modal]');if(!x)return;host.hidden=true;resolve(x.dataset.modal==='ok')}})
}
function downloadBlob(blob,name){const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},1000)}
function clearGenerated(reason){if(state.schedule){state.schedule=null;state.activeScheduleId='';audit('현재 근무표 선택 해제',`${reason||'기본정보 변경'} · 저장된 근무버전은 보존`)}}
function scheduleVersionDate(value){return String(value||'').replaceAll('-','.')}
function scheduleVersionCreated(value){const d=new Date(value);return Number.isNaN(d.getTime())?'':d.toLocaleString('ko-KR',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'})}
function registerScheduleVersion(schedule){
  const id=schedule.versionId||uid('SV');schedule.versionId=id;
  const record={id,createdAt:schedule.generatedAt,startDate:schedule.startDate,endDate:schedule.endDate,round:Number(schedule.round)||0,schedule};
  state.scheduleVersions=Array.isArray(state.scheduleVersions)?state.scheduleVersions:[];
  state.scheduleVersions.push(record);state.activeScheduleId=id;state.schedule=schedule;
  return record;
}
function activateScheduleVersion(id,{persist=true,rerender=true}={}){
  const record=(state.scheduleVersions||[]).find(v=>v.id===id);if(!record)return false;
  state.activeScheduleId=record.id;state.schedule=record.schedule;
  state.settings.startDate=record.startDate||record.schedule.startDate||state.settings.startDate;
  state.settings.endDate=record.endDate||record.schedule.endDate||state.settings.endDate;
  state.settings.round=Number.isFinite(Number(record.round))?Number(record.round):Number(record.schedule.round)||0;
  const firstMonth=String(state.settings.startDate||'').slice(0,7);state.ui.scheduleMonth=firstMonth;state.ui.attendanceMonth=firstMonth;
  if(persist)saveState('선택한 근무버전을 불러왔습니다.');if(rerender)render();return true;
}
function removeScheduleVersion(id){
  const versions=state.scheduleVersions||[],index=versions.findIndex(v=>v.id===id);if(index<0)return false;
  const wasActive=state.activeScheduleId===id;versions.splice(index,1);
  if(wasActive){const next=versions.at(-1);if(next)activateScheduleVersion(next.id,{persist:false,rerender:false});else{state.activeScheduleId='';state.schedule=null}}
  audit('근무버전 삭제',`저장 버전 ${id} 삭제`);return true;
}
function appAnnounceBar(){
  const sc=state.schedule;if(!sc||!window.KUMC_HOSTED)return '';
  if(isAppPublished(sc))return `<div class="notice good" style="margin-top:10px">선택한 근무버전(${esc(sc.startDate)} ~ ${esc(sc.endDate)})은 <strong>${esc(appPubLabel(sc.versionId||'v'))}</strong> — 근무변경·휴가·조편성 변경이 바로바로 앱에 연동됩니다.</div>`;
  return `<div class="notice" style="margin-top:10px;display:flex;gap:12px;align-items:center;flex-wrap:wrap"><span>선택한 근무버전(${esc(sc.startDate)} ~ ${esc(sc.endDate)})은 <strong>앱 발표 전</strong>입니다. 작성 중에는 직원 앱에 보이지 않고 알림도 가지 않습니다.</span><button class="btn primary" data-action="app-announce">📢 앱에 발표</button></div>`;
}
function renderScheduleVersionPanel(){
  const versions=state.scheduleVersions||[];
  const items=versions.map((v,index)=>{const active=v.id===state.activeScheduleId;return `<div class="schedule-version-item ${active?'active':''}"><button type="button" class="schedule-version-select" data-action="schedule-version-select" data-version-id="${esc(v.id)}" title="이 근무버전 보기"><strong>${scheduleVersionDate(v.startDate)} ~ ${scheduleVersionDate(v.endDate)}</strong><small>${Number(v.round)+1}차 순환 · 생성 ${esc(scheduleVersionCreated(v.createdAt))} · 버전 ${index+1}</small><small style="color:${appPub()[v.id]?'#15803d':'#b45309'};font-weight:600">${appPub()[v.id]?esc(appPubLabel(v.id)):'앱 발표 전'}</small></button><button type="button" class="schedule-version-delete" data-action="schedule-version-delete" data-version-id="${esc(v.id)}" aria-label="이 근무버전 삭제" title="삭제">×</button></div>`}).join('');
  return `<section class="card no-print schedule-version-card"><div class="schedule-version-head"><div><h2>저장된 근무버전</h2><div class="hint">근무표를 생성할 때마다 날짜 버튼이 추가됩니다. 버튼을 누르면 해당 버전으로 전환됩니다.</div></div><span class="pill">${versions.length}개</span></div><div class="schedule-version-list">${items||'<div class="schedule-version-empty">아직 저장된 근무버전이 없습니다.</div>'}</div>${appAnnounceBar()}</section>`;
}
function dutyHoursPair(duty,dateInfo){
  const du=String(duty||'').trim();
  if(!du)return [0,0];
  if(du==='D'||isMicroCode(du))return [8,0];
  if(['N1','N2'].includes(du)){
    const dow=dateInfo?.dow??parseDate(dateInfo?.key||dateInfo)?.getDay();
    return (dow===0||dow===6)?[8,4]:[8,6];
  }
  if(['A','B1','B2','H','J'].includes(du)||isHolFCode(du))return [8,2];
  if(['C1','C2','P'].includes(du))return [4,0];
  if(['G','I1','I2'].includes(du))return [5,0];
  return [0,0];
}
function getWeekRange(dateKey){
  const d=parseDate(dateKey);if(!d)return null;
  const dow=d.getDay(),mondayOffset=(dow+6)%7;
  const monKey=addDays(dateKey,-mondayOffset);
  return {
    dow,monKey,
    friKey:addDays(monKey,4),satKey:addDays(monKey,5),sunKey:addDays(monKey,6),
    days:[0,1,2,3,4,5,6].map(i=>addDays(monKey,i))
  };
}
function isValidStaffName(name){
  const trimmed=String(name||'').trim();
  if(!trimmed)return true;
  const validSet=new Set([...activeNames(),...scheduleStaffList().map(s=>s.name)]);
  return validSet.has(trimmed);
}
function isDateHolidayOrWeekend(dateKey,schedule=state.schedule){
  const dInfo=(schedule?.dates||[]).find(x=>x.key===dateKey);
  if(dInfo)return Boolean(dInfo.isHoliday||dInfo.dow===0||dInfo.dow===6||isRegisteredHoliday(dInfo));
  const dObj=parseDate(dateKey);
  if(!dObj)return true;
  const dow=dObj.getDay();
  return dow===0||dow===6||isRegisteredHoliday(dateKey);
}
function shouldGetWeekdayD(person,dateKey){
  if(!person||!dateKey)return false;
  const targets=new Set(['열외조','나이트조','미생물조','응급파트조','채혈실조','검체이송조','근무배제조','병동채혈조'].flatMap(k=>state.groups[k]||[]));
  return targets.has(person)&&contractEligible(person,dateKey);
}
function sortChangesList(){
  if(!Array.isArray(state.changes))return;
  state.changes.sort((a,b)=>{
    const addA=a?.isAdd?1:0,addB=b?.isAdd?1:0;
    if(addA!==addB)return addB-addA;
    const dA=String(a?.date||'').trim(),dB=String(b?.date||'').trim();
    if(!dA&&!dB)return 0;
    if(!dA)return 1;
    if(!dB)return -1;
    return dA.localeCompare(dB);
  });
}
function lookupDutyAcrossVersions(person,dKey,schedule=state.schedule){
  if(schedule&&schedule.duties?.[person]&&Object.prototype.hasOwnProperty.call(schedule.duties[person],dKey)){
    const list=schedule.activeDutyMap?.[person]?.[dKey]||(schedule.duties[person][dKey]?[schedule.duties[person][dKey]]:[]);
    const dateInfo=(schedule.dates||[]).find(x=>x.key===dKey);
    return {found:true,list,dateInfo};
  }
  const versions=state.scheduleVersions||[];
  for(let i=versions.length-1;i>=0;i--){
    const sc=versions[i]?.schedule;
    if(!sc||sc===schedule)continue;
    if(sc.duties?.[person]&&Object.prototype.hasOwnProperty.call(sc.duties[person],dKey)){
      const list=sc.activeDutyMap?.[person]?.[dKey]||(sc.duties[person][dKey]?[sc.duties[person][dKey]]:[]);
      const dateInfo=(sc.dates||[]).find(x=>x.key===dKey);
      return {found:true,list,dateInfo};
    }
  }
  return {found:false,list:[],dateInfo:null};
}
function calcPersonWeekHours(person,dateKey,schedule=state.schedule){
  const wk=getWeekRange(dateKey);
  if(!wk||!schedule||!person||!schedule.duties?.[person])return null;
  let regular=0,overtime=0;
  wk.days.forEach(dKey=>{
    const looked=lookupDutyAcrossVersions(person,dKey,schedule);
    if(!looked.found)return;
    const dObj=parseDate(dKey);
    const dateInfo=looked.dateInfo||{key:dKey,dow:dObj?dObj.getDay():0,registeredHoliday:isRegisteredHoliday(dKey)};
    looked.list.forEach(du=>{
      const [r,o]=dutyHoursPair(du,dateInfo);
      regular+=r;overtime+=o;
    });
    if(isRegisteredHoliday(dateInfo)&&dateInfo.dow!==0&&dateInfo.dow!==6){
      regular-=8;
    }
  });
  const total=regular+overtime,overTotal=total>52,overOt=overtime>12;
  return {monKey:wk.monKey,sunKey:wk.sunKey,regular,overtime,total,expr:`${regular}+${overtime}`,overTotal,overOt,has52Error:overTotal||overOt};
}
function buildMonthOver52Report(month,schedule=state.schedule){
  const overSundays={},overNames={},sundayInfo={};
  if(!schedule||!Array.isArray(schedule.dates))return {overSundays,overNames,sundayInfo};
  const monthDates=schedule.dates.filter(x=>x.key.startsWith(month));
  const sundaysInMonth=monthDates.filter(x=>x.dow===0).map(x=>x.key);
  const staff=scheduleStaffList(),names=staff.map(s=>s.name);
  names.forEach(n=>{
    sundaysInMonth.forEach(sunKey=>{
      const info=calcPersonWeekHours(n,sunKey,schedule);
      if(info){
        sundayInfo[n+'|'+sunKey]=info;
        if(info.has52Error){
          overSundays[n+'|'+sunKey]=true;
          overNames[n]=true;
        }
      }
    });
  });
  return {overSundays,overNames,sundayInfo};
}
function evaluateChangeRow(c,schedule=state.schedule){
  const emptyRes={hasError:false,feasibilityErrors:[],hoursErrors:[],hoursInfo:null,allErrors:[]};
  if(!c||!c.applied)return emptyRes;
  const rawInc=String(c.include||'').trim();
  if(rawInc&&!isValidStaffName(rawInc)){
    const msg=`등록되지 않은 직원명입니다 ("${rawInc}")`;
    return {hasError:true,feasibilityErrors:[msg],hoursErrors:[],hoursInfo:null,allErrors:[msg]};
  }
  if(!c.date||!rawInc||!schedule||!schedule.duties)return emptyRes;
  const p=rawInc,dKey=c.date,wk=getWeekRange(dKey);
  if(!wk||!schedule.duties[p]||schedule.duties[p][dKey]===undefined)return emptyRes;
  const duties=schedule.duties[p],activeMap=schedule.activeDutyMap?.[p]||{};
  const getDutyOn=k=>{
    if(Object.prototype.hasOwnProperty.call(duties,k))return duties[k]||'';
    const lk=lookupDutyAcrossVersions(p,k,schedule);
    return lk.found?(lk.list.at(-1)||''):'';
  };
  const currentDutyOnDate=duties[dKey]||'';
  if(!currentDutyOnDate)return emptyRes;
  const effectiveDuty=c.duty||currentDutyOnDate;
  const feasibilityErrors=[],hoursErrors=[];

  if(['N1','N2'].includes(effectiveDuty)){
    const prevKey=addDays(dKey,-1),prevDuty=getDutyOn(prevKey);
    if(['N1','N2'].includes(prevDuty)){
      feasibilityErrors.push(`전날(${prevKey.slice(5)}) ${prevDuty} 연속야간 불가`);
    }
    const nextKey=addDays(dKey,1);
    const nextList=(activeMap[nextKey]||[getDutyOn(nextKey)]).filter(du=>du&&du!=='D');
    if(nextList.length){
      feasibilityErrors.push(`다음날(${nextKey.slice(5)}) 타 근무(${nextList.join(',')}) 존재`);
    }
    if(wk.dow===5||wk.dow===6||wk.dow===0){
      const satDu=getDutyOn(wk.satKey),sunDu=getDutyOn(wk.sunKey);
      if(dKey!==wk.satKey&&satDu){
        feasibilityErrors.push(`토요일(${wk.satKey.slice(5)}) 다른 근무(${satDu}) 존재`);
      }else if(dKey===wk.satKey&&(activeMap[wk.satKey]?.length>1)){
        feasibilityErrors.push(`토요일(${wk.satKey.slice(5)}) 중복 근무(${activeMap[wk.satKey].join(',')})`);
      }
      if(dKey!==wk.sunKey&&sunDu){
        feasibilityErrors.push(`일요일(${wk.sunKey.slice(5)}) 다른 근무(${sunDu}) 존재`);
      }else if(dKey===wk.sunKey&&(activeMap[wk.sunKey]?.length>1)){
        feasibilityErrors.push(`일요일(${wk.sunKey.slice(5)}) 중복 근무(${activeMap[wk.sunKey].join(',')})`);
      }
    }
  }else if(wk.dow===6||wk.dow===0){
    const satDu=getDutyOn(wk.satKey),sunDu=getDutyOn(wk.sunKey),friDu=getDutyOn(wk.friKey);
    if(dKey===wk.satKey){
      if(sunDu)feasibilityErrors.push(`일요일(${wk.sunKey.slice(5)}) 다른 근무(${sunDu}) 존재`);
      if(activeMap[wk.satKey]?.length>1)feasibilityErrors.push(`토요일(${wk.satKey.slice(5)}) 중복 근무(${activeMap[wk.satKey].join(',')})`);
    }
    if(dKey===wk.sunKey){
      if(satDu)feasibilityErrors.push(`토요일(${wk.satKey.slice(5)}) 다른 근무(${satDu}) 존재`);
      if(activeMap[wk.sunKey]?.length>1)feasibilityErrors.push(`일요일(${wk.sunKey.slice(5)}) 중복 근무(${activeMap[wk.sunKey].join(',')})`);
    }
    if(['N1','N2'].includes(friDu)){
      feasibilityErrors.push(`금요일(${wk.friKey.slice(5)}) ${friDu} 야간 후 주말근무 충돌`);
    }
  }

  const hoursInfo=calcPersonWeekHours(p,dKey,schedule);
  if(hoursInfo){
    if(hoursInfo.overTotal)hoursErrors.push(`주 52시간 초과 (${hoursInfo.expr} = 총 ${hoursInfo.total}h)`);
    if(hoursInfo.overOt)hoursErrors.push(`연장 12시간 초과 (${hoursInfo.expr}, 연장 ${hoursInfo.overtime}h)`);
  }
  const allErrors=[...new Set([...feasibilityErrors,...hoursErrors])];
  return {hasError:allErrors.length>0,feasibilityErrors,hoursErrors,hoursInfo,allErrors};
}
function applySingleChangeRecord(c,duties,activeDutyMap,dateSet,schedule=state.schedule,changedCells=null,changeLog=null){
  if(!c||!c.applied||!dateSet.has(c.date))return;
  const rules={...DEFAULT_RULES,...(schedule?.rules||state.rules||{})};
  let removedDuty='';
  if(c.exclude&&duties[c.exclude]){
    const list=activeDutyMap[c.exclude]?.[c.date]||[];
    const old=list.at(-1)||duties[c.exclude][c.date]||'';
    removedDuty=c.duty||old;
    if(c.duty&&list.includes(c.duty))list.splice(list.indexOf(c.duty),1);
    else if(list.length)list.shift();

    // N1, N2에서 제외된 경우: 평일이면 'D'로 표현, 주말이나 등록휴일이면 공란('') 처리
    if(['N1','N2'].includes(removedDuty)&&list.length===0){
      if(!isDateHolidayOrWeekend(c.date,schedule)&&shouldGetWeekdayD(c.exclude,c.date)){
        list.push('D');
      }
      // 원래 N1, N2 때문에 비워졌던 다음 날도 평일이면 'D'로 복원 (주말·휴일은 공란 유지)
      const nextKey=addDays(c.date,1);
      if(rules.nightNextDayOff!==false&&dateSet.has(nextKey)){
        const nextList=activeDutyMap[c.exclude]?.[nextKey]||[];
        if(nextList.length===0&&!isDateHolidayOrWeekend(nextKey,schedule)&&shouldGetWeekdayD(c.exclude,nextKey)){
          nextList.push('D');
          duties[c.exclude][nextKey]='D';
          if(changedCells)changedCells[c.exclude+'|'+nextKey]=true;
        }
      }
    }
    duties[c.exclude][c.date]=list.at(-1)||'';
    if(changedCells)changedCells[c.exclude+'|'+c.date]=true;
    if(changeLog)changeLog.push({...c,person:c.exclude,before:old,after:duties[c.exclude][c.date]});
  }
  const inc=String(c.include||'').trim();
  if(inc&&duties[inc]){
    const list=activeDutyMap[inc]?.[c.date]||[];
    const old=list.at(-1)||duties[inc][c.date]||'';
    const newDuty=c.duty||removedDuty||old;
    if(newDuty){
      if(list.length===1&&list[0]==='D'&&newDuty!=='D')list[0]=newDuty;
      else if(!list.includes(newDuty))list.push(newDuty);
    }
    duties[inc][c.date]=list.at(-1)||'';
    if(changedCells)changedCells[inc+'|'+c.date]=true;
    if(changeLog)changeLog.push({...c,person:inc,before:old,after:duties[inc][c.date]});

    // N1, N2로 새로 배정된 근무자의 다음 날은 Off이므로 'D'를 비워 공란('') 처리
    if(['N1','N2'].includes(newDuty)){
      const nextKey=addDays(c.date,1);
      if(dateSet.has(nextKey)){
        const nextList=activeDutyMap[inc]?.[nextKey]||[];
        const dIdx=nextList.indexOf('D');
        if(dIdx!==-1)nextList.splice(dIdx,1);
        if(duties[inc][nextKey]==='D'||nextList.length===0){
          duties[inc][nextKey]=nextList.at(-1)||'';
          if(changedCells)changedCells[inc+'|'+nextKey]=true;
        }
      }
    }
  }
}
function reapplyChangesToSchedule(){
  const schedule=state.schedule;if(!schedule)return false;
  const base=schedule.baseDuties||schedule.original||schedule.duties;if(!base)return false;
  if(!schedule.baseDuties)schedule.baseDuties=structuredClone(base);
  PRE_DUTIES.delete(schedule);
  const duties=structuredClone(schedule.baseDuties),changedCells={},changeLog=[],dateSet=new Set((schedule.dates||[]).map(x=>x.key));
  const activeDutyMap={};
  Object.keys(duties).forEach(n=>{
    activeDutyMap[n]={};
    Object.keys(duties[n]).forEach(dKey=>{
      const du=duties[n][dKey];
      activeDutyMap[n][dKey]=du?[du]:[];
    });
  });
  const warnings=[...(schedule.baseWarnings||(schedule.warnings||[]).filter(x=>!String(x).startsWith('변경요청 ')))];
  state.changes.filter(c=>c.applied).forEach(c=>{
    if(!dateSet.has(c.date)){warnings.push(`변경요청 ${c.date}가 작성기간 밖임`);return}
    applySingleChangeRecord(c,duties,activeDutyMap,dateSet,schedule,changedCells,changeLog);
  });
  const leaveCells=applyLeavesToDuties(duties,activeDutyMap,schedule.dates||[]);
  const overlap={},saturdays=(schedule.dates||[]).filter(x=>x.dow===6);Object.keys(duties).forEach(n=>saturdays.forEach(x=>{const sun=addDays(x.key,1);if(duties[n][x.key]&&duties[n][sun]){overlap[n+'|'+x.key]=true;overlap[n+'|'+sun]=true}}));
  const rules={...DEFAULT_RULES,...(schedule.rules||state.rules||{})},wardPhlebotomy={};(schedule.dates||[]).forEach(x=>{wardPhlebotomy[x.key]=wardOrderFor(x.key).filter(n=>duties[n]?.[x.key]==='D'&&wardEligible(n,x.key)).slice(0,Math.max(1,Number(rules.wardPhlebotomyMax)||15))});
  schedule.duties=duties;schedule.activeDutyMap=activeDutyMap;schedule.changedCells=changedCells;schedule.changeLog=changeLog;schedule.warnings=warnings;schedule.overlap=overlap;schedule.wardPhlebotomy=wardPhlebotomy;schedule.leaveCells=leaveCells;schedule.updatedAt=new Date().toISOString();
  return true;
}
function viewHeader(title,desc,actions=''){return `<div class="page-head"><div><h1>${title}</h1><p>${desc}</p></div><div class="page-actions">${actions}</div></div>`}
function empty(text){return `<div class="empty">${esc(text)}</div>`}

function navigate(view){state.ui.view=view;saveState();render()}
function render(){
  [...nav.querySelectorAll('.nav-item')].forEach(b=>b.classList.toggle('active',b.dataset.view===state.ui.view));
  const fn={dashboard:renderDashboard,staff:renderStaff,groups:renderGroups,rules:renderRules,holidays:renderHolidays,changes:renderChanges,schedule:renderSchedule,approval:renderApproval,attendance:renderAttendance,history:renderHistory,leaves:renderLeaves,sync:renderSync}[state.ui.view]||renderDashboard;
  // 같은 화면을 다시 그릴 때는 스크롤 위치 유지 (입력하다 맨 위로 튀지 않게)
  const same=render._view===state.ui.view;
  const keep=same?{win:window.scrollY,main:main.scrollTop,boxes:[...main.querySelectorAll('.table-wrap')].map(x=>[x.scrollTop,x.scrollLeft])}:null;
  main.innerHTML=fn(); bindView();
  render._view=state.ui.view;
  if(keep){
    main.scrollTop=keep.main;
    [...main.querySelectorAll('.table-wrap')].forEach((x,k)=>{if(keep.boxes[k]){x.scrollTop=keep.boxes[k][0];x.scrollLeft=keep.boxes[k][1]}});
    window.scrollTo(0,keep.win);
  }
}

function renderDashboard(){
  const issues=validateState(); const scheduled=!!state.schedule;
  return viewHeader('근무표 만들기','기간과 기본정보를 확인한 뒤 근무표를 생성합니다.',`<button class="btn primary" data-action="generate">근무표 생성</button>`)+`
  <div class="grid four">
    <div class="metric"><small>작성 기간</small><strong>${monthKeys().length}개월</strong><em>${dateLabel(state.settings.startDate)} ~ ${dateLabel(state.settings.endDate)}</em></div>
    <div class="metric"><small>재직 직원</small><strong>${state.staff.filter(s=>s.active).length}명</strong><em>총 등록 ${state.staff.length}명</em></div>
    <div class="metric"><small>근무 변경</small><strong>${state.changes.filter(c=>c.applied).length}건</strong><em>생성 시 자동 반영</em></div>
    <div class="metric"><small>현재 순환 차수</small><strong>${state.settings.round+1}차</strong><em>${scheduled?'근무표 생성됨':'생성 전'}</em></div>
  </div>
  <div class="rotation-banner"><div><strong>다음 근무표 순번</strong><small>근무 조의 시작 순번을 한 단계 이동합니다. 현재 목록 자체는 보존됩니다.</small></div><button class="btn" data-action="advance-rotation">다음 순번으로 이동</button></div>
  <div class="grid two">
    <section class="card"><h2>작성 설정</h2><div class="grid two">
      <div class="field"><label>시작일</label><input class="input" type="date" data-setting="startDate" value="${state.settings.startDate}"></div>
      <div class="field"><label>종료일</label><input class="input" type="date" data-setting="endDate" value="${state.settings.endDate}"></div>
    </div><div class="field" style="margin-top:12px"><label>부서명</label><input class="input" data-setting="department" value="${esc(state.settings.department)}"></div>
    <div class="notice good" style="margin-top:14px">기본정보, 변경요청, 결재자 정보는 입력 즉시 자동 저장됩니다. 다음 실행 시에도 그대로 남습니다.</div></section>
    <section class="card"><h2>준비 상태</h2><div class="status-list">
      <div class="status-row"><span>날짜 범위</span><strong>${state.settings.startDate&&state.settings.endDate?'확인':'필요'}</strong></div>
      <div class="status-row"><span>직원 명단</span><strong>${state.staff.length}명</strong></div>
      <div class="status-row"><span>필수 근무조</span><strong>${issues.length?'점검 필요':'정상'}</strong></div>
      <div class="status-row"><span>휴일 등록</span><strong>${state.holidays.length}일</strong></div>
      <div class="status-row"><span>마지막 생성</span><strong>${state.schedule?.generatedAt?new Date(state.schedule.generatedAt).toLocaleString('ko-KR'):'없음'}</strong></div>
    </div>${issues.length?`<div class="notice error" style="margin-top:12px">${issues.map(esc).join('<br>')}</div>`:''}</section>
  </div>
  <section class="card"><h2>기존 엑셀 자료 불러오기</h2><div class="grid three">
    <div class="mini-card"><strong>기본정보.xls</strong><span class="hint">기간, 조 편성, 휴일, 사번, 계약정보를 읽습니다.</span><div style="margin-top:10px"><label class="btn small file-btn">파일 선택<input type="file" accept=".xls,.xlsx,.xlsm" data-import="basic"></label></div></div>
    <div class="mini-card"><strong>변경요청.xls</strong><span class="hint">근무일·근무형태·제외자·근무자를 읽어 변경 목록에 추가합니다.</span><div style="margin-top:10px"><label class="btn small file-btn">파일 선택<input type="file" accept=".xls,.xlsx" data-import="changes"></label></div></div>
    <div class="mini-card"><strong>데이터 보관</strong><span class="hint">PC 교체 전에 JSON 백업을 저장하고 새 PC에서 다시 불러오세요.</span><div style="margin-top:10px"><button class="btn small" data-action="export-backup">JSON 백업</button></div></div>
  </div></section>`;
}

function validateState(){const issues=[],r={...DEFAULT_RULES,...(state.rules||{})};if(!parseDate(state.settings.startDate)||!parseDate(state.settings.endDate)||state.settings.startDate>state.settings.endDate)issues.push('시작일과 종료일을 확인하세요.');[['나이트조',2,'enableNightGroup'],['열외조',3,'enableExceptionGroup'],['응급파트조',1,'enableEmergencyPartGroup'],['채혈실조',2,'enablePhlebotomyRoomGroup'],['검체이송조',1,'enableTransportGroup'],['미생물조',2,'enableMicroGroup'],['휴일파트조',1,'enableHolidayPartGroup']].forEach(([k,n,rule])=>{if(r[rule]&&(state.groups[k]||[]).length<n)issues.push(`${k} 인원이 ${n}명보다 적습니다.`)});return issues}

function renderStaff(){
  sortStaffList();
  const rows=state.staff.map((s,i)=>`<tr data-staff-row="${i}"><td>${i+1}</td><td><input data-staff-field="id" value="${esc(s.id)}"></td><td><input data-staff-field="name" value="${esc(s.name)}"></td><td><select data-staff-field="part"><option value="">선택</option>${[...PARTS,...(s.part&&!PARTS.includes(s.part)?[s.part]:[])].map(x=>`<option value="${esc(x)}" ${s.part===x?'selected':''}>${esc(x)}</option>`).join('')}</select></td><td><input type="date" data-staff-field="dutyStart" value="${s.dutyStart||''}"></td><td><input type="date" data-staff-field="contractEnd" value="${s.contractEnd||''}"></td><td><select data-staff-field="active"><option value="true" ${s.active?'selected':''}>재직</option><option value="false" ${!s.active?'selected':''}>제외</option></select></td><td><div class="row-actions"><button class="btn icon" title="위로" data-action="staff-up">↑</button><button class="btn icon" title="아래로" data-action="staff-down">↓</button><button class="btn icon danger" title="삭제" data-action="staff-delete">×</button></div></td></tr>`).join('');
  return viewHeader('직원 명단','사번, 이름, 소속파트, 당직시작일, 계약 종료일, 재직 상태를 관리합니다.',`<button class="btn" data-action="roster-sync">앱에 지금 반영</button><button class="btn primary" data-action="staff-add">직원 추가</button>`)+`
  <section class="card"><div class="toolbar"><div class="toolbar-left"><span class="pill green">재직 ${state.staff.filter(s=>s.active).length}명</span><span class="pill">당직시작일 지정 ${state.staff.filter(s=>s.dutyStart).length}명</span><span class="pill">계약직 ${state.staff.filter(s=>s.contractEnd).length}명</span></div><div class="hint"><span class="kbd">Alt</span> + <span class="kbd">↑/↓</span> 로 선택 행 이동</div></div>
  <div class="table-wrap"><table class="data-table"><thead><tr><th style="width:48px">순번</th><th>사번</th><th>이름</th><th>소속파트</th><th>당직시작일</th><th>계약 종료일</th><th>상태</th><th style="width:130px">이동/삭제</th></tr></thead><tbody>${rows}</tbody></table></div>
  <p class="hint">이름 수정 시 조 편성 및 변경요청에 적힌 동일 이름도 함께 바뀝니다. 당직시작일이 지정된 경우 해당 날짜 이전에는 평일 주간(D)만 표기되고 당직·순환근무에는 당직시작일 이후부터 투입됩니다.</p></section>`;
}

function traineeWeekdays(a,b){
  if(!a||!b||b<=a)return 0;const hol=new Set(state.holidays||[]);let n=0,g=0;
  for(let d=a;d<b&&g<400;d=addDays(d,1),g++){const w=parseDate(d).getDay();if(w>0&&w<6&&!hol.has(d))n++}
  return n;
}
function traineeCard(){
  const list=state.wardTrainees||[],today=todayKey();
  const opts=activeNames().filter(n=>!list.some(t=>t.name===n)).map(n=>`<option value="${esc(n)}">${esc(n)}</option>`).join('');
  const rows=list.map((t,i)=>{
    const st=!t.official?'<span class="pill">교육 중 (정식 시작일 미정)</span>':today<t.start?'<span class="pill">교육 예정</span>':today<t.official?'<span class="pill" style="background:#FFF3C4;color:#7A5B00">교육 중 · 추가 인원</span>':'<span class="pill green">병동채혈 1번</span>';
    return `<tr data-trainee-row="${i}"><td><strong>${esc(t.name)}</strong></td><td><input type="date" value="${esc(t.start||'')}" data-trainee-field="start"></td><td><input type="date" value="${esc(t.official||'')}" data-trainee-field="official"></td><td>${t.official?`평일 ${traineeWeekdays(t.start,t.official)}일`:'-'}</td><td>${st}</td><td style="white-space:nowrap"><button class="btn small" data-action="trainee-bake" data-i="${i}" title="병동채혈조 순서에 1번으로 고정하고 교육생 목록에서 뺍니다">조 순서에 넣기</button> <button class="btn small danger" data-action="trainee-del" data-i="${i}">삭제</button></td></tr>`;
  }).join('');
  return `<section class="card" style="margin-top:14px"><h2 style="margin:0 0 6px">신규 병동채혈 교육생</h2>
  <p class="hint">교육 시작일부터 정식 시작일 전날까지는 정원(월·목 10명, 화·수·금 8/7명) 밖의 <b>추가 인원</b>으로 병동채혈에 들어가고, 앱에 '이름(교육생)'으로 표시되고 채혈 인원·채혈 변동에는 들어가지 않습니다(휴가·야간·오프인 날은 빠짐, 휴가 대체에는 안 쓰임). <b>정식 시작일부터 병동채혈 순서 1번</b>이 되고 기존 인원은 한 칸씩 뒤로 밀립니다. 저장하면 앱에 바로 반영됩니다. 다음 분기 근무표를 만들 때 순서를 고정하려면 [조 순서에 넣기]를 누르세요.</p>
  <table class="table"><thead><tr><th>이름</th><th>교육 시작일</th><th>정식 시작일(1번)</th><th>교육 기간</th><th>상태</th><th></th></tr></thead><tbody>${rows||'<tr><td colspan="6" class="empty">등록된 교육생이 없습니다.</td></tr>'}</tbody></table>
  <div class="group-foot" style="margin-top:8px;flex-wrap:wrap;gap:6px"><select data-trainee-new="name"><option value="">이름 선택</option>${opts}</select><label>교육 시작일 <input type="date" data-trainee-new="start"></label><label>정식 시작일 <input type="date" data-trainee-new="official"></label><button class="btn small primary" data-action="trainee-add">교육생 등록</button></div></section>`;
}
function traineeChanged(msg){if(state.schedule)reapplyChangesToSchedule();saveState(msg);render()}
function renderGroups(){
  const options=activeNames().map(n=>`<option value="${esc(n)}">${esc(n)}</option>`).join('');
  const cards=GROUP_META.map(meta=>{
    const list=effectiveGroup(meta.key); const base=state.groups[meta.key]||[]; const offset=state.offsets[meta.key]||0;
    const rows=list.map((name,effectiveIndex)=>{
      const baseIndex=base.indexOf(name);
      // 나이트조: 1·2번 한 조, 3·4번 한 조 … (보기만 묶음)
      const night=meta.key==='나이트조',pair=Math.floor(effectiveIndex/2)+1,firstOfPair=effectiveIndex%2===0;
      const npCls=night?` np ${firstOfPair?'np-first':'np-second'} ${pair%2?'np-odd':'np-even'}`:'';
      const badge=night?`<span class="np-badge"${firstOfPair?'':' style="visibility:hidden"'}>${pair}조</span>`:'';
      return `<li class="group-row${npCls}" data-group="${esc(meta.key)}" data-index="${baseIndex}" tabindex="0"><span class="drag-handle" draggable="true" data-group="${esc(meta.key)}" data-index="${baseIndex}" role="button" tabindex="0" aria-label="${esc(name)} 순서 끌어서 이동" title="잡아서 원하는 위치로 이동">⋮⋮</span><span class="order">${effectiveIndex+1}</span><strong class="group-person" title="${esc(name)}">${night?badge:''}${esc(name)}</strong><span class="row-actions"><button class="btn small danger" data-action="group-remove" title="조에서 삭제">삭제</button></span></li>`;
    }).join('');
    return `<section class="group-card"><div class="group-title"><div><strong>${esc(meta.label)}</strong><small> ${list.length}명${meta.key==='나이트조'?` · ${Math.ceil(list.length/2)}개 조`:''}</small></div><div style="display:flex;align-items:center;gap:5px">${meta.key==='나이트조'?'<button class="btn small" data-action="night-pair-edit">나이트조 편성 변경</button>':''}${meta.rotates?`<span class="pill green">시작 +${offset}</span>`:'<span class="pill">참조조</span>'}</div></div><ol class="group-list">${rows||'<li class="empty">등록된 인원이 없습니다.</li>'}</ol><div class="group-foot"><select data-new-group="${esc(meta.key)}"><option value="">이름 선택</option>${options}</select><button class="btn small" data-action="group-add" data-group="${esc(meta.key)}">추가</button>${meta.rotates?`<button class="btn small" data-action="group-offset" data-group="${esc(meta.key)}">다음</button>`:''}</div></section>`;
  }).join('');
  return viewHeader('조 편성·순서','하단에서 이름을 추가하고, 등록된 이름은 끌어서 순서 이동하거나 삭제합니다.',`<button class="btn" data-action="rotation-undo">이전 순번</button><button class="btn primary" data-action="advance-rotation">전체 다음 순번</button>`)+`
  <div class="rotation-banner"><div><strong>${state.settings.round+1}차 순환 순서</strong><small>넓은 화면에서는 조 카드 5개가 한 줄에 표시됩니다. 왼쪽 점 손잡이로 순서를 옮기세요.</small></div><span class="pill">이름 선택 추가 · 드래그 이동 · 삭제</span></div>
  <style>
  .group-row.np{border-bottom:0;border-left:4px solid #7F77DD;padding-left:4px}
  .group-row.np-odd{background:#EEEDFE}.group-row.np-even{background:#F6F5FD;border-left-color:#AFA9EC}
  .group-row.np-first{border-radius:8px 8px 0 0;margin-top:7px}
  .group-row.np-first:first-child{margin-top:0}
  .group-row.np-second{border-radius:0 0 8px 8px;border-top:1px dashed #CECBF6}
  .np-badge{display:inline-block;min-width:30px;margin-right:6px;padding:0 5px;border-radius:999px;background:#534AB7;color:#fff;font-size:10px;font-weight:700;line-height:17px;text-align:center;vertical-align:1px}
  .group-row.np-even .np-badge{background:#7F77DD}
  </style>
  <div class="group-grid">${cards}</div>${traineeCard()}`;
}

function renderRules(){
  const r={...DEFAULT_RULES,...(state.rules||{})};
  const toggle=(key,label,desc)=>`<div class="rule-card"><h3>${label}</h3><label><input type="checkbox" data-rule="${key}" ${r[key]?'checked':''}> 사용</label><p class="hint">${desc}</p></div>`;
  const number=(key,label,min,max,desc)=>`<div class="rule-card"><h3>${label}</h3><input class="input" type="number" min="${min}" max="${max}" data-rule="${key}" value="${esc(r[key])}"><p class="hint">${desc}</p></div>`;
  const code=(key,label,desc)=>`<div class="field"><label>${label}</label><input class="input" maxlength="8" data-rule="${key}" value="${esc(r[key])}"><span class="hint">${desc}</span></div>`;
  const legendText=(key,label)=>`<div class="field"><label>${label}</label><input class="input" maxlength="120" data-rule="${key}" value="${esc(r[key])}"></div>`;
  const note=(enabledKey,textKey,label,desc,editorClass='')=>`<div class="rule-card"><h3>${label}</h3><label><input type="checkbox" data-rule="${enabledKey}" ${r[enabledKey]?'checked':''}> 반영 <span class="hint">(해제하면 미반영)</span></label><textarea class="${editorClass}" data-rule="${textKey}" style="margin-top:8px">${esc(r[textKey])}</textarea><p class="hint">${desc}</p></div>`;
  const docCard=(kind,label)=>{const cycleKey=kind+'DocCycle',ym=kind==='attendance'?(state.ui.attendanceMonth||state.settings.startDate.slice(0,7)):state.settings.startDate.slice(0,7),curCycle=String(r[cycleKey]??'');return `<div class="rule-card doc-settings-card"><h3>${label}</h3><div class="field"><label>좌측 문서서류번호</label><input class="input" data-rule="${kind}DocLeft" value="${esc(r[kind+'DocLeft'])}"></div><div class="field" style="margin-top:8px"><label>우측 문서관리 기본번호</label><input class="input" data-rule="${kind}DocBase" value="${esc(r[kind+'DocBase'])}"></div><div class="grid two" style="margin-top:8px"><div class="field"><label>번호 주기</label><select data-rule="${cycleKey}">${[['','    '],['yymmdd','일자'],['yyYmm','월'],['yyQTn','분기'],['yyHAn','반기'],['yyyyY','년']].map(([v,t])=>`<option value="${v}" ${curCycle===v?'selected':''}>${t}</option>`).join('')}</select></div>${curCycle==='yymmdd'?`<div class="field"><label>기준 일자</label><input class="input" type="number" min="1" max="31" data-rule="${kind}DocDay" value="${esc(r[kind+'DocDay'])}"></div>`:'<div></div>'}</div><div class="doc-preview">현재 번호: <strong>${esc(documentNumber(kind,ym))}</strong></div></div>`};
  return viewHeader('편성 로직','조별 자동편성, 토·일 배제, 결재문서와 근태표 표시를 설정합니다.',`<button class="btn" data-action="rules-reset">기본값 복원</button><button class="btn primary" data-action="generate">설정으로 근무표 생성</button>`)+`
  <section class="card"><h2>야간 대체배정</h2><div class="grid three">${toggle('excludeMicroSaturday','미생물조 토요일 자동배제','토요일 B1·B2 근무에서 미생물(나이트)조를 배제합니다.')}${toggle('excludeMicroSunday','미생물조 일요일 자동배제','일요일 F1·F2 근무에서 미생물(나이트)조를 배제합니다.')}${toggle('excludeEmergencySaturday','응급파트조 토요일 자동배제','토요일 B1·B2에서 응급파트조를 배제하고, 금·토·일 N1·N2 근무 시 G에서 배제 후 차순위 대체·보정합니다.')}${toggle('excludeEmergencySunday','응급파트조 일요일 자동배제','일요일 F1·F2 근무에서 응급파트조를 배제합니다.')}${toggle('nightNextDayOff','야간근무 다음 날 휴무','N1·N2 근무자의 다음 날 기본근무를 비웁니다.')}${toggle('weekendConflictCheck','주말 연속근무 충돌 검사','금요일 야간·토요일·일요일 연속근무 후보를 후순위로 넘깁니다.')}</div></section>
  <section class="card"><h2>조별 자동편성 사용</h2><div class="grid four">${toggle('enableNightGroup','나이트조','N1·N2 야간근무를 자동 배정합니다.')}${toggle('enableExceptionGroup','열외조','토요일 A·C1·C2를 자동 배정합니다.')}${toggle('enableEmergencyPartGroup','응급파트조','N1·N2 편성 후 금·토·일 야간근무자를 제외하고 순번·횟수를 보정하여 토요일 G를 배정합니다.')}${toggle('enablePhlebotomyRoomGroup','채혈실조','토요일 I1·I2를 자동 배정합니다.')}${toggle('enableTransportGroup','검체이송조','토요일 P를 자동 배정합니다.')}${toggle('enableMicroGroup','미생물조','토요일 K·L을 자동 배정합니다.')}${toggle('enableHolidayPartGroup','휴일파트조','일요일·휴일 H·J를 자동 배정합니다.')}</div></section>
  <section class="card"><h2>결재문서 설정</h2><div class="grid three">${number('approvalBodyFontSize','본문·표 글자 크기',7,14,'야간·휴일·채혈 결재문서의 본문과 표 글자 크기(pt)입니다.')}${number('approvalSignFontSize','결재란 글자 크기',8,20,'부팀장·기사장·과장과 (서명)의 글자 크기(pt)입니다.')}${number('approvalMarginTop','위 여백',0,25,'결재문서 위쪽 여백(mm)입니다.')}${number('approvalMarginRight','오른쪽 여백',0,25,'결재문서 오른쪽 여백(mm)입니다.')}${number('approvalMarginBottom','아래 여백',0,25,'결재문서 아래쪽 여백(mm)입니다.')}${number('approvalMarginLeft','왼쪽 여백',0,25,'결재문서 왼쪽 여백(mm)입니다.')}</div><div class="grid three" style="margin-top:16px">${note('nightGuideEnabled','nightGuideText','야간근무표 안내문','3개월 표 오른쪽의 한 달 너비 안내 상자에 표시됩니다.','night-guide-editor')}${note('holidayGuideEnabled','holidayGuideText','휴일근무표 안내문','토요일 근무표 바로 아래의 박스에 표시됩니다.','holiday-guide-editor')}${note('phlebotomyApprovalNoteEnabled','phlebotomyApprovalNote','채혈근무표 하단 멘트','기본값은 미반영입니다.')}</div></section>
  <section class="card"><h2>문서서류번호·문서관리번호</h2><div class="notice" style="margin-bottom:16px">각 문서의 기본번호와 주기를 따로 저장합니다. 번호 주기를 빈칸으로 선택하면 현재 번호 및 출력물 우측 번호가 공란으로 비워집니다.</div><div class="grid three">${docCard('night','야간근무표')}${docCard('holiday','휴일근무표')}${docCard('attendance','당직근태보고서')}</div></section>
  <section class="card"><h2>당직근태보고서 설정</h2><div class="grid three">${number('attendanceBodyFontSize','본문·표 글자 크기',7,12,'당직근태 표와 근무코드 글자 크기(pt)입니다.')}${number('attendanceSignFontSize','결재란 글자 크기',8,20,'마지막 장 결재란과 (서명)의 글자 크기(pt)입니다.')}${number('attendanceMarginTop','위 여백',0,25,'당직근태보고서 위쪽 여백(mm)입니다.')}${number('attendanceMarginRight','오른쪽 여백',0,25,'당직근태보고서 오른쪽 여백(mm)입니다.')}${number('attendanceMarginBottom','아래 여백',0,25,'당직근태보고서 아래쪽 여백(mm)입니다.')}${number('attendanceMarginLeft','왼쪽 여백',0,25,'당직근태보고서 왼쪽 여백(mm)입니다.')}</div><div class="grid three" style="margin-top:16px">${note('attendanceNoteEnabled','attendanceNote','당직근태보고서 하단 멘트','마지막 장에만 표시되며, 기본값은 미반영입니다.')}</div></section>
  <section class="card"><h2>당직근태 근무코드·설명</h2><div class="grid three">${code('attendanceCodeHolidayDay','평일·공휴일 주간 코드','기본 D')}${code('attendanceCodeWeekdayNight','평일야간 코드','기본 N')}${code('attendanceCodeSaturdaySpecial','토요일 코드','기본 H')}${code('attendanceCodeHolidayNight','평일·공휴일 야간 코드','기본 N2')}${code('attendanceCodeWeekendDay','토·일 주간 코드','기본 WD')}${code('attendanceCodeWeekendNight','토·일 야간 코드','기본 WN')}</div><div class="grid two" style="margin-top:16px">${legendText('attendanceLegendHolidayDay','D 설명·시간')}${legendText('attendanceLegendWeekdayNight','N 설명·시간')}${legendText('attendanceLegendSaturdaySpecial','H 설명·시간')}${legendText('attendanceLegendHolidayNight','N2 설명·시간')}${legendText('attendanceLegendWeekendDay','WD 설명·시간')}${legendText('attendanceLegendWeekendNight','WN 설명·시간')}</div><p class="hint">코드와 설명·근무시간을 각각 수정할 수 있으며, 당직근태보고서와 엑셀에 함께 반영됩니다.</p></section>
  <section class="card"><h2>병동채혈 표시 인원</h2><div class="grid three">${number('wardPhlebotomyMax','일별 최대 표시 인원',1,30,'채혈근무표 한 날짜에 기록할 최대 인원입니다.')}${number('wardPhlebotomyMonThu','월·목 채혈 인원',0,30,'월요일과 목요일 병동채혈 인원입니다. 휴가자가 있으면 다음 순번이 채웁니다.')}${number('wardPhlebotomyTueWedFriNoLeave','화·수·금 (채혈조 휴가자 없을 때)',0,30,'화·수·금요일에 병동채혈조 휴가자가 없으면 이 인원으로 채혈합니다.')}${number('wardPhlebotomyTueWedFri','화·수·금 (채혈조 휴가자 있을 때)',0,30,'화·수·금요일에 병동채혈조 휴가자가 1명이라도 있으면 이 인원으로 채혈합니다 (대체 없이 줄임).')}</div></section>`;
}

function renderHolidays(){
  const holidayRows=state.holidays.slice().sort().map((d,i)=>`<tr data-holiday-row="${i}"><td>${i+1}</td><td><input type="date" data-holiday-index="${i}" value="${d}"></td><td>${dateLabel(d)}</td><td><button class="btn small danger" data-action="holiday-delete">삭제</button></td></tr>`).join('');
  const a=state.settings.approvers;
  return viewHeader('휴일·결재자','법정공휴일과 결재문서에 표시할 결재자를 관리합니다.',`<button class="btn primary" data-action="holiday-add">휴일 추가</button>`)+`
  <div class="grid two"><section class="card"><h2>휴일 등록</h2><div class="table-wrap" style="max-height:520px"><table class="data-table"><thead><tr><th>순번</th><th>날짜</th><th>표시</th><th>삭제</th></tr></thead><tbody>${holidayRows||'<tr><td colspan="4">등록된 휴일이 없습니다.</td></tr>'}</tbody></table></div><p class="hint">토요일·일요일은 자동으로 휴일 처리됩니다. 여기에 법정공휴일과 대체공휴일만 추가하세요.</p></section>
  <section class="card"><h2>결재자</h2><div class="grid two"><div class="field"><label>부팀장</label><input class="input" data-approver="deputy" value="${esc(a.deputy)}"></div><div class="field"><label>기사장</label><input class="input" data-approver="chief" value="${esc(a.chief)}"></div><div class="field"><label>과장</label><input class="input" data-approver="manager" value="${esc(a.manager)}"></div></div><div class="notice" style="margin-top:16px">야간·휴일 결재문서와 당직근태보고서 마지막 장에 부팀장·기사장·과장과 (서명)이 표시됩니다.</div></section></div>`;
}

function personOptions(selected='',blankLabel='선택 안 함'){return `<option value="">${blankLabel}</option>`+activeNames().map(n=>`<option value="${esc(n)}" ${n===selected?'selected':''}>${esc(n)}</option>`).join('')}
function formatChangeValidationHtml(c){
  if(!state.schedule&&isValidStaffName(c?.include))return `<span class="hint">근무표 생성 후 자동 검증</span>`;
  if(!c.applied)return `<span class="hint">미적용</span>`;
  const rawInc=String(c.include||'').trim();
  if(rawInc&&!isValidStaffName(rawInc)){
    return `<div class="change-status-err">⚠️ 등록되지 않은 직원명입니다 ("${esc(rawInc)}")</div>`;
  }
  if(!c.date||!rawInc)return `<span class="hint">제외 처리 또는 입력 대기</span>`;
  const v=evaluateChangeRow(c);
  const hTag=v.hoursInfo?`<span class="change-hours-tag ${v.hoursInfo.has52Error?'over':''}" title="해당 주(${v.hoursInfo.monKey} ~ ${v.hoursInfo.sunKey}) 상시+연장 합계">${esc(v.hoursInfo.expr)} (${v.hoursInfo.total}h)</span>`:'';
  if(v.hasError)return `<div class="change-status-err">⚠️ ${v.allErrors.map(esc).join('<br>⚠️ ')}${hTag}</div>`;
  return `<div class="change-status-ok">✔ 변경 가능${hTag}</div>`;
}
function findScheduleForDateKey(dateKey){
  if(!dateKey)return state.schedule||null;
  if(state.schedule&&(state.schedule.dates||[]).some(x=>x.key===dateKey))return state.schedule;
  const versions=state.scheduleVersions||[];
  for(let i=versions.length-1;i>=0;i--){
    const sc=versions[i]?.schedule;
    if(sc&&(sc.dates||[]).some(x=>x.key===dateKey))return sc;
  }
  return state.schedule||null;
}
function getDutiesStateBeforeChange(rowIndex,targetSchedule=state.schedule){
  const sc=targetSchedule||state.schedule;
  if(!sc)return null;
  const base=sc.baseDuties||sc.duties;
  if(!base)return null;
  const duties=structuredClone(base);
  const activeDutyMap={};
  Object.keys(duties).forEach(n=>{
    activeDutyMap[n]={};
    Object.keys(duties[n]).forEach(dKey=>{
      const du=duties[n][dKey];
      activeDutyMap[n][dKey]=du?[du]:[];
    });
  });
  const dateSet=new Set((sc.dates||[]).map(x=>x.key));
  const limit=typeof rowIndex==='number'?rowIndex:state.changes.length;
  for(let i=0;i<limit;i++){
    const c=state.changes[i];
    applySingleChangeRecord(c,duties,activeDutyMap,dateSet,sc,null,null);
  }
  return duties;
}
function getExpectedDutyTypesForDate(dateKey,schedule=state.schedule){
  if(!dateKey)return [];
  const dObj=parseDate(dateKey);
  if(!dObj)return [];
  const dow=dObj.getDay();
  const dateInfo=(schedule?.dates||[]).find(x=>x.key===dateKey);
  const regHol=isRegisteredHoliday(dateInfo||dateKey);
  const rules={...DEFAULT_RULES,...(schedule?.rules||state.rules||{})};
  const expected=[];
  if(rules.enableNightGroup!==false)expected.push('N1','N2');
  if(dow===6&&!regHol){
    if(rules.enableExceptionGroup!==false)expected.push('A','C1','C2');
    expected.push('B1','B2');
    if(rules.enableEmergencyPartGroup!==false)expected.push('G');
    if(rules.enablePhlebotomyRoomGroup!==false)expected.push('I1','I2');
    if(rules.enableMicroGroup!==false)expected.push('K','L');
    if(rules.enableTransportGroup!==false)expected.push('P');
  }else if(dow===0||regHol){
    if(dow===0&&!regHol)expected.push('F1','F2');
    if(rules.enableHolidayPartGroup!==false){
      expected.push('H');
      if(dow===1&&regHol)expected.push('J');
    }
  }
  return expected;
}
function buildDutyExcludeOptionsHtml(dateKey,selectedDuty='',selectedExclude='',rowIndex=null,isAdd=false){
  const curDuty=String(selectedDuty||'').trim(),curEx=String(selectedExclude||'').trim();
  if(isAdd){
    const scX=findScheduleForDateKey(dateKey);
    const allDuties=[...sortDuties(['N1','N2','A','B1','B2','C1','C2','G','I1','I2','K','L','P','F1','F2','H','J',...(dateKey?[nextExtraCode(dateKey,'micro',scX),nextExtraCode(dateKey,'hol',scX)]:[])]),'D'];
    if(curDuty&&!allDuties.includes(curDuty))allDuties.unshift(curDuty);
    const curVal=curDuty?`${curDuty}|`:'';
    const options=[{value:'',label:'추가할 근무형태 선택'}];
    allDuties.forEach(du=>{
      options.push({value:`${du}|`,label:du});
    });
    return options.map(o=>`<option value="${esc(o.value)}" ${o.value===curVal?'selected':''}>${esc(o.label)}</option>`).join('');
  }

  const curVal=(curDuty&&curDuty!=='D')?`${curDuty}|${curEx}`:'';
  if(!dateKey){
    return `<option value="">근무일을 먼저 선택하세요</option>`;
  }
  const targetSc=findScheduleForDateKey(dateKey);
  const dutiesMap=getDutiesStateBeforeChange(rowIndex,targetSc)||targetSc?.duties||null;
  const expected=getExpectedDutyTypesForDate(dateKey,targetSc);
  const staffList=targetSc?.staffSnapshot?.length?targetSc.staffSnapshot:scheduleStaffList();
  const staffNames=staffList.map(s=>s.name);
  if(dutiesMap){
    Object.keys(dutiesMap).forEach(n=>{if(!staffNames.includes(n))staffNames.push(n)});
  }

  const presentDuties=new Set(expected);
  if(dutiesMap){
    staffNames.forEach(n=>{
      const du=dutiesMap[n]?.[dateKey];
      if(du&&du!=='D')presentDuties.add(du);
    });
  }

  const activeDuties=sortDuties([...presentDuties].filter(du=>du&&du!=='D'));
  const options=[{value:'',label:'근무형태 / 제외근무자 선택'}];
  const seenValues=new Set(['']);

  activeDuties.forEach(du=>{
    const holders=dutiesMap?staffNames.filter(n=>dutiesMap[n]?.[dateKey]===du):[];
    if(holders.length){
      holders.forEach(n=>{
        const val=`${du}|${n}`;
        if(!seenValues.has(val)){
          seenValues.add(val);
          options.push({value:val,label:`${du} / ${n}`});
        }
      });
    }else{
      const val=`${du}|`;
      if(!seenValues.has(val)){
        seenValues.add(val);
        options.push({value:val,label:du});
      }
    }
  });

  const matchedVal=seenValues.has(curVal)?curVal:'';
  return options.map(o=>`<option value="${esc(o.value)}" ${o.value===matchedVal?'selected':''}>${esc(o.label)}</option>`).join('');
}
function renderPersonComboHtml(selected='',fieldAttr='data-change-field="include"',placeholder='이름 입력 또는 선택'){
  const val=String(selected||'').trim();
  const invalid=val&&!isValidStaffName(val);
  return `<div class="person-combo" data-person-combo>
    <input class="input ${invalid?'invalid-person':''}" type="text" ${fieldAttr} value="${esc(val)}" placeholder="${esc(placeholder)}" autocomplete="off" spellcheck="false">
    <button type="button" class="person-combo-btn" data-person-combo-toggle tabindex="-1" title="클릭하여 직원 목록 열기">▼</button>
    <ul class="person-combo-menu" data-person-combo-menu hidden></ul>
  </div>`;
}
function renderChanges(){
  if(!renderChanges.hasSortedOnce){
    sortChangesList();
    renderChanges.hasSortedOnce=true;
  }
  if(state.schedule)reapplyChangesToSchedule();
  const rows=state.changes.map((c,i)=>{
    const isAdd=Boolean(c.isAdd);
    const v=c.applied?evaluateChangeRow(c):{hasError:false,allErrors:[]};
    const errTitle=v.hasError?`변경 점검 필요: ${v.allErrors.join(' / ')}`:'정상';
    return `<tr data-change-row="${i}"><td class="${v.hasError?'change-num-error':''}" data-change-num title="${esc(errTitle)}">${i+1}</td><td><input type="checkbox" data-change-field="isAdd" ${isAdd?'checked':''} title="체크 시 모든 근무형태가 하나씩 표시됩니다 (메뉴 재조회 시 상단 정렬)"></td><td><input type="date" data-change-field="date" min="${todayKey()}" value="${c.date||''}"></td><td><select data-change-field="dutyExclude">${buildDutyExcludeOptionsHtml(c.date,c.duty,c.exclude,i,isAdd)}</select></td><td>${renderPersonComboHtml(c.include,'data-change-field="include"','이름 입력')}</td><td class="change-status-cell" data-change-status>${formatChangeValidationHtml(c)}</td><td><input data-change-field="reason" value="${esc(c.reason||'')}"></td><td><input type="checkbox" data-change-field="applied" ${c.applied?'checked':''}></td><td><input type="checkbox" data-change-field="preChange" ${c.preChange?'checked':''} title="체크 시 대체·변경 이력 구분에 '사전변경'으로 표시됩니다"></td><td><button class="btn small danger" data-action="change-delete">삭제</button></td></tr>`;
  }).join('');
  return viewHeader('근무 변경','생성된 원편성을 유지하면서 이후 변경을 누적해 최종 근무표와 월말 보고서에 반영합니다.',`<label class="btn file-btn">변경요청 불러오기<input type="file" accept=".xls,.xlsx" data-import="changes"></label><button class="btn primary" data-action="change-add">변경 추가</button>`)+`
  <section class="card"><div class="notice">1. 목록은 '06. 근무 변경' 메뉴를 다시 클릭해 조회할 때 <strong>① '추가' 체크 항목 우선 → ② '근무일' 순서</strong>로 자동 정렬됩니다 (입력 도중에는 행이 이동하지 않습니다).<br>2. <strong>N1·N2 변경 시</strong> 새로 투입된 근무자의 다음 날은 Off(공란) 처리되며, 기존 N1·N2에서 빠진 근무자의 자리(및 다음 날)는 평일이면 'D', 주말·휴일이면 공란으로 자동 전환됩니다.<br>3. <strong>근무할 근무자</strong>는 우측 <strong>▼ 버튼으로 드롭다운 선택</strong>하거나 <strong>키보드로 직접 타이핑(방향키 ↑·↓·Enter 지원)</strong>할 수 있습니다.</div><div class="table-wrap" style="margin-top:14px"><table class="data-table"><thead><tr><th style="width:48px">번호</th><th style="width:48px">추가</th><th style="width:132px">근무일</th><th>근무형태 / 제외근무자</th><th style="width:116px">근무할 근무자</th><th>변경가능 여부 · 주간시간(상시+연장)</th><th>사유</th><th style="width:48px">적용</th><th style="width:64px">사전변경</th><th style="width:60px">삭제</th></tr></thead><tbody>${rows||'<tr><td colspan="10">변경 내역이 없습니다.</td></tr>'}</tbody></table></div></section>
  <section class="card"><h2>검증 및 시간 계산 기준</h2><div class="grid three"><div class="mini-card"><strong>1. 근무변경 가능여부</strong><span>야간(N1·N2) 변경 시 전날 야간 수행 여부, 다음날 'D' 외 타 근무 유무, 금·토·일 변경 시 주말 타 근무 중복 및 이름 오타 여부를 확인합니다.</span></div><div class="mini-card"><strong>2. 주간 52시간 · 연장 12시간</strong><span>월~일 기준 총 52시간(상시40+연장12) 및 연장 12시간 초과 여부를 검증합니다. (추가 변경으로 해소 시 붉은 음영 자동 해제)</span></div><div class="mini-card"><strong>3. 상시+연장 시간표</strong><span>D·K·L(8+0), 평일 N1·N2(8+6), 토·일 N1·N2(8+4), A·B1·B2·F1·F2·H(8+2), C1·C2·P(4+0), G·I1·I2(5+0), 평일휴일(-8), 공란(0)</span></div></div></section>`;
}

function generateSchedule(){
  const issues=validateState(); if(issues.length){toast(issues[0]);return false}
  const rules={...DEFAULT_RULES,...(state.rules||{})};
  const holidaySet=new Set(state.holidays); const dates=[];let d=parseDate(state.settings.startDate),end=parseDate(state.settings.endDate);
  while(d<=end){const key=isoDate(d),dow=d.getDay();dates.push({key,date:key,day:d.getDate(),dow,dayName:DAY_NAMES[dow],registeredHoliday:holidaySet.has(key),isHoliday:dow===0||dow===6||holidaySet.has(key)});d.setDate(d.getDate()+1)}
  const names=activeNames();const duties={};names.forEach(n=>{duties[n]={};dates.forEach(x=>duties[n][x.key]='')});
  const warnings=[],substitutions=[],backfills=[],substitutedCells={};
  const assign=(name,date,duty,overwrite=true)=>{if(!name||!duties[name]||duties[name][date]===undefined||!eligible(name,date))return false;if(!overwrite&&duties[name][date])return false;duties[name][date]=duty;return true};
  const dateSet=new Set(dates.map(x=>x.key));
  const targets=new Set(['열외조','나이트조','미생물조','응급파트조','채혈실조','검체이송조','근무배제조','병동채혈조'].flatMap(k=>state.groups[k]||[]));
  names.forEach(n=>dates.forEach(x=>{if(targets.has(n)&&!x.isHoliday&&contractEligible(n,x.key))duties[n][x.key]='D'}));

  // 2.1 중심이 되는 N1, N2 야간근무 최우선 편성
  const night=effectiveGroup('나이트조'); const pairCount=Math.floor(night.length/2);
  if(rules.enableNightGroup&&pairCount) dates.forEach((x,i)=>{
    const p=i%pairCount,a=night[p*2],b=night[p*2+1];
    const okA=assign(a,x.key,'N1');
    const okB=assign(b,x.key,'N2');
    if(rules.nightNextDayOff&&i+1<dates.length){
      if(okA&&duties[a])duties[a][dates[i+1].key]='';
      if(okB&&duties[b])duties[b][dates[i+1].key]='';
    }
  });

  const saturdays=dates.filter(x=>x.dow===6&&!x.registeredHoliday);
  function linearAssign(group,dutyCount,dutyNames){
    const list=effectiveGroup(group);let idx=0;
    saturdays.forEach(x=>{
      const used=new Set();
      for(let z=0;z<dutyCount;z++){
        let found=false,checked=0;
        while(!found&&checked<list.length){
          const n=list[idx%list.length];idx++;checked++;
          if(!used.has(n)&&eligible(n,x.key)&&!duties[n]?.[x.key]){
            assign(n,x.key,dutyNames[z],false);used.add(n);found=true;
          }
        }
        if(!found)warnings.push(`${x.key} ${dutyNames[z]} 배정 후보 없음`);
      }
    });
  }

  // 2.2 & 2.3 응급파트조 G 배정: 금·토·일 N1,N2 근무자 배제 + 차순위 우선 배치 및 총 근무 횟수 보정
  const emGroup=effectiveGroup('응급파트조');let emIdx=0,emQueue=[];
  const emNightConflict=(n,sat)=>{
    const fri=addDays(sat,-1),sun=addDays(sat,1);
    return ['N1','N2'].includes(duties[n]?.[fri])||['N1','N2'].includes(duties[n]?.[sat])||['N1','N2'].includes(duties[n]?.[sun])||Boolean(duties[n]?.[sat]);
  };
  if(rules.enableEmergencyPartGroup&&emGroup.length){
    saturdays.forEach(x=>{
      let selected='';
      let skippedOnThisDate=[];
      // 이전에 야간근무 충돌로 미뤄진 대기 순번(emQueue)을 최우선 확인 (1번 -> 2번 대체 시 다음 주 1번 우선 투입)
      for(let q=0;q<emQueue.length;q++){
        const cand=emQueue[q];
        if(!eligible(cand,x.key)){
          emQueue.splice(q,1);q--;continue;
        }
        if(!emNightConflict(cand,x.key)){
          selected=cand;
          emQueue.splice(q,1);
          break;
        }else{
          skippedOnThisDate.push(cand);
        }
      }
      // 대기열에서 배정 가능한 인원이 없으면 정규 순번(emGroup)에서 확인
      let checked=0;
      while(!selected&&checked<emGroup.length){
        const n=emGroup[emIdx%emGroup.length];emIdx++;checked++;
        if(!eligible(n,x.key))continue;
        if(!emNightConflict(n,x.key)){
          selected=n;
        }else{
          // 이번 순번이 금·토·일 N1,N2로 배제되면 대기열에 추가하여 총 근무 횟수 보정
          emQueue.push(n);
          skippedOnThisDate.push(n);
        }
      }
      if(selected){
        assign(selected,x.key,'G',false);
        if(skippedOnThisDate.length){
          substitutedCells[selected+'|'+x.key]=true;
          skippedOnThisDate.forEach(orig=>{
            substitutions.push({date:x.key,duty:'G',name:orig,replacement:selected,reason:'금·토·일 N1·N2 야간근무 배제 (차순위 대직 및 순번 보정)'});
          });
        }
      }else{
        warnings.push(`${x.key} G 배정 후보 없음`);
      }
    });
  }

  if(rules.enablePhlebotomyRoomGroup)linearAssign('채혈실조',2,['I1','I2']);
  if(rules.enableTransportGroup)linearAssign('검체이송조',1,['P']);

  const exception=effectiveGroup('열외조');const triplets=Math.floor(exception.length/3);
  if(rules.enableExceptionGroup&&triplets)saturdays.forEach((x,t)=>{const g=t%triplets,r=Math.floor(t/triplets)%3,base=g*3;const [a,b,c]=exception.slice(base,base+3);const ordered=r===0?[a,b,c]:r===1?[b,a,c]:[c,a,b];ordered.forEach((n,i)=>assign(n,x.key,['A','C1','C2'][i],false))});

  const micro=effectiveGroup('미생물조');let microIdx=0,microQueue=[];
  const microEligible=(n,sat)=>{const fri=addDays(sat,-1),sun=addDays(sat,1),basic=eligible(n,sat)&&!duties[n]?.[sat];return basic&&(!rules.weekendConflictCheck||(!['N1','N2'].includes(duties[n]?.[fri])&&!duties[n]?.[sun]))};
  if(rules.enableMicroGroup)saturdays.forEach(x=>{
    const chosen=[],chosenSubFlags=[],next=[],skippedNames=[];
    for(const n of microQueue){
      if(!eligible(n,x.key))continue;
      if(chosen.length<2&&microEligible(n,x.key)&&!chosen.includes(n)){
        chosen.push(n);
        chosenSubFlags.push(skippedNames.length>0);
      }else{
        next.push(n);
        if(chosen.length<2)skippedNames.push(n);
      }
    }
    let checked=0;
    while(chosen.length<2&&checked<micro.length){
      const n=micro[microIdx%micro.length];microIdx++;checked++;
      if(chosen.includes(n)||microQueue.includes(n)||next.includes(n))continue;
      if(!eligible(n,x.key))continue;
      if(microEligible(n,x.key)){
        const isSub=skippedNames.length>0;
        chosen.push(n);
        chosenSubFlags.push(isSub);
      }else{
        next.push(n);
        skippedNames.push(n);
      }
    }
    microQueue=[...new Set(next)];
    const subChosen=[];
    chosen.forEach((n,i)=>{
      const du=['K','L'][i];
      assign(n,x.key,du,false);
      if(chosenSubFlags[i]){
        substitutedCells[n+'|'+x.key]=true;
        subChosen.push(n);
      }
    });
    skippedNames.forEach(orig=>{
      substitutions.push({date:x.key,duty:'K/L',name:orig,replacement:subChosen.join(', ')||chosen.join(', '),reason:'금·토 야간 또는 일요일 근무 충돌'});
    });
    if(chosen.length<2)warnings.push(`${x.key} 미생물 K/L 인원 부족`);
  });

  const nMicro=new Set(state.groups['미생물(나이트)조']||[]),emergencyPart=new Set(state.groups['응급파트조']||[]),bbMembers=new Set(state.groups['혈액은행근무자']||[]),emMembers=new Set(state.groups['응급검사실근무자']||[]);
  const route=n=>bbMembers.has(n)?'BB':emMembers.has(n)?'EM':'NONE';
  const needSeen=new Set();
  dates.forEach(x=>{let sat='';if(x.dow===5)sat=addDays(x.key,8);else if(x.dow===2)sat=addDays(x.key,-3);if(!sat||!dateSet.has(sat)||holidaySet.has(sat))return;const pair=night.filter(n=>['N1','N2'].includes(duties[n]?.[x.key]));const n1=pair.find(n=>duties[n][x.key]==='N1'),n2=pair.find(n=>duties[n][x.key]==='N2');[[n1,'B1'],[n2,'B2']].forEach(([n,du])=>{if(!n)return;const microBlocked=rules.excludeMicroSaturday&&nMicro.has(n),emergencyBlocked=rules.excludeEmergencySaturday&&emergencyPart.has(n),startBlocked=!eligible(n,sat);if(microBlocked||emergencyBlocked||startBlocked){const k=sat+'|'+du;if(!needSeen.has(k)){needSeen.add(k);backfills.push({date:sat,dayKind:'토',duty:du,type:route(n),original:n});substitutions.push({date:sat,duty:du,name:n,reason:microBlocked?'미생물(나이트)조 토요일 배제':emergencyBlocked?'응급파트조 토요일 배제':'당직시작일 미도래 또는 계약종료 배제'})}}else assign(n,sat,du,false)})});

  dates.forEach(x=>{let sun='';if(x.dow===4)sun=addDays(x.key,10);else if(x.dow===1)sun=addDays(x.key,-1);if(!sun||!dateSet.has(sun)||holidaySet.has(sun))return;const pair=night.filter(n=>['N1','N2'].includes(duties[n]?.[x.key]));const n1=pair.find(n=>duties[n][x.key]==='N1'),n2=pair.find(n=>duties[n][x.key]==='N2');[[n1,'F1'],[n2,'F2']].forEach(([n,du])=>{if(!n)return;if(!eligible(n,sun)){const k=sun+'|'+du;if(!needSeen.has(k)){needSeen.add(k);backfills.push({date:sun,dayKind:'일',duty:du,type:route(n),original:n});substitutions.push({date:sun,duty:du,name:n,reason:'당직시작일 미도래 또는 계약종료 배제'})}}else assign(n,sun,du,false)})});
  dates.filter(x=>x.dow===0&&!x.registeredHoliday).forEach(x=>{const excluded=new Set([...(rules.excludeMicroSunday?nMicro:[]),...(rules.excludeEmergencySunday?emergencyPart:[])]);for(const n of excluded){const du=duties[n]?.[x.key];if(du==='F1'||du==='F2'){duties[n][x.key]='';const k=x.key+'|'+du;if(!needSeen.has(k)){needSeen.add(k);const microBlocked=rules.excludeMicroSunday&&nMicro.has(n);backfills.push({date:x.key,dayKind:'일',duty:du,type:route(n),original:n});substitutions.push({date:x.key,duty:du,name:n,reason:microBlocked?'미생물(나이트)조 일요일 배제':'응급파트조 일요일 배제'})}}}});

  const pools={BB:effectiveGroup('일요일대체_혈액은행'),EM:effectiveGroup('일요일대체_응급검사실')},poolIdx={BB:0,EM:0},queues={BB:[],EM:[]};
  const backupEligible=(n,need)=>{if(!duties[n]||duties[n][need.date]!==''||!eligible(n,need.date))return false;if(!rules.weekendConflictCheck)return true;const fri=need.dayKind==='토'?addDays(need.date,-1):addDays(need.date,-2),sat=need.dayKind==='토'?need.date:addDays(need.date,-1),sun=need.dayKind==='일'?need.date:addDays(need.date,1);return !['N1','N2'].includes(duties[n][fri])&&!duties[n][sat]&&!duties[n][sun]};
  backfills.sort((a,b)=>a.date.localeCompare(b.date)||a.duty.localeCompare(b.duty)).forEach(need=>{if(need.type==='NONE')return;const pool=pools[need.type],next=[];let selected='';for(const n of queues[need.type]){if(!selected&&backupEligible(n,need))selected=n;else if(eligible(n,need.date))next.push(n)}let checked=0;while(!selected&&checked<pool.length){const n=pool[poolIdx[need.type]%pool.length];poolIdx[need.type]++;checked++;if(queues[need.type].includes(n)||next.includes(n))continue;if(!eligible(n,need.date))continue;if(backupEligible(n,need))selected=n;else next.push(n)}queues[need.type]=[...new Set(next)];if(selected){assign(selected,need.date,need.duty,false);need.replacement=selected;substitutedCells[selected+'|'+need.date]=true}else warnings.push(`${need.date} ${need.duty} 대체근무자 없음`)});

  const holidayPart=effectiveGroup('휴일파트조');let hpIdx=0,hpQueue=[];
  if(rules.enableHolidayPartGroup)dates.filter(x=>x.dow===0||x.registeredHoliday).forEach(x=>{
    const need=x.dow===1&&x.registeredHoliday?['H','J']:['H'];
    const assigned=new Set(),next=[];
    for(const du of need){
      let selected='',skippedHp=[];
      for(const n of hpQueue){
        const prevSat=x.dow===0?addDays(x.key,-1):'';
        const ok=!assigned.has(n)&&eligible(n,x.key)&&!duties[n]?.[x.key]&&(!prevSat||!duties[n]?.[prevSat]);
        if(!selected&&ok)selected=n;
        else if(eligible(n,x.key)){next.push(n);if(!selected)skippedHp.push(n)}
      }
      let checked=0;
      while(!selected&&checked<holidayPart.length){
        const n=holidayPart[hpIdx%holidayPart.length];hpIdx++;checked++;
        const prevSat=x.dow===0?addDays(x.key,-1):'';
        if(assigned.has(n)||hpQueue.includes(n)||next.includes(n))continue;
        if(!eligible(n,x.key))continue;
        if(!duties[n]?.[x.key]&&(!prevSat||!duties[n]?.[prevSat]))selected=n;
        else{next.push(n);skippedHp.push(n)}
      }
      if(selected){
        assign(selected,x.key,du,false);
        assigned.add(selected);
        if(skippedHp.length){
          substitutedCells[selected+'|'+x.key]=true;
          skippedHp.forEach(orig=>{
            substitutions.push({date:x.key,duty:du,name:orig,replacement:selected,reason:'전일 토요일 또는 당일 근무 충돌'});
          });
        }
      }else warnings.push(`${x.key} ${du} 휴일파트 배정 후보 없음`);
    }
    hpQueue=[...new Set(next)];
  });

  const baseWarnings=structuredClone(warnings),baseDuties=structuredClone(duties),changeLog=[],changedCells={};
  state.changes.filter(c=>c.applied).forEach(c=>{if(!dateSet.has(c.date)){warnings.push(`변경요청 ${c.date}가 작성기간 밖임`);return}if(c.exclude&&duties[c.exclude]){const old=duties[c.exclude][c.date];duties[c.exclude][c.date]='';changedCells[c.exclude+'|'+c.date]=true;changeLog.push({...c,person:c.exclude,before:old,after:''})}if(c.include&&duties[c.include]){const old=duties[c.include][c.date];duties[c.include][c.date]=c.duty||old;changedCells[c.include+'|'+c.date]=true;changeLog.push({...c,person:c.include,before:old,after:c.duty||old})}});
  const leaveCells=applyLeavesToDuties(duties,null,dates);
  const overlap={};names.forEach(n=>saturdays.forEach(x=>{const sun=addDays(x.key,1);if(duties[n][x.key]&&duties[n][sun]){overlap[n+'|'+x.key]=true;overlap[n+'|'+sun]=true}}));
  const wardPhlebotomy={};dates.forEach(x=>{wardPhlebotomy[x.key]=wardOrderFor(x.key).filter(n=>duties[n]?.[x.key]==='D'&&wardEligible(n,x.key)).slice(0,Math.max(1,Number(rules.wardPhlebotomyMax)||15))});
  state.schedule={generatedAt:new Date().toISOString(),startDate:state.settings.startDate,endDate:state.settings.endDate,round:state.settings.round,rules:structuredClone(rules),staffSnapshot:state.staff.filter(s=>s.active).map(s=>({...s})),attendanceEdits:{},dates,duties,baseDuties,baseWarnings,changedCells,substitutedCells,changeLog,substitutions,backfills,warnings,overlap,wardPhlebotomy,leaveCells};
  registerScheduleVersion(state.schedule);state.ui.scheduleMonth=state.settings.startDate.slice(0,7);state.ui.attendanceMonth=state.settings.startDate.slice(0,7);
  audit('근무표 생성',`${state.settings.startDate}~${state.settings.endDate}, ${state.settings.round+1}차 순환, 변경 ${state.changes.filter(c=>c.applied).length}건 반영`);saveState('근무표를 생성했습니다.');return true;
}

function advanceRotation(direction=1){GROUP_META.filter(g=>g.rotates).forEach(g=>{const len=(state.groups[g.key]||[]).length;if(len)state.offsets[g.key]=((state.offsets[g.key]||0)+direction*g.step+len)%len});state.settings.round=Math.max(0,state.settings.round+direction);audit('순환 이동',`${state.settings.round+1}차 순번으로 이동 · 저장된 근무버전 보존`);saveState(direction>0?'다음 순번으로 이동했습니다. 기존 근무버전은 그대로 보존됩니다.':'이전 순번으로 돌아갔습니다. 기존 근무버전은 그대로 보존됩니다.');render()}

function dutyClass(name,key,duty,dateInfo){return [isRegisteredHoliday(dateInfo)?'holiday':dateInfo?.dow===0||dateInfo?.dow===6?'weekend':'',state.schedule?.changedCells?.[name+'|'+key]?'changed':'',isSubstituteAssignment(name,key,duty)?'sub-duty':'',['N1','N2'].includes(duty)?'night':'',state.schedule?.overlap?.[name+'|'+key]?'overlap':''].filter(Boolean).join(' ')}
function scheduleMonth(){const keys=monthKeys();let m=state.ui.scheduleMonth||keys[0];if(!keys.includes(m))m=keys[0];state.ui.scheduleMonth=m;return m}
function renderSchedule(){
  const versionPanel=renderScheduleVersionPanel();
  if(!state.schedule)return viewHeader('근무표','생성 결과를 날짜별 저장 버전으로 보관하고 다시 열 수 있습니다.',`<button class="btn primary" data-action="generate">근무표 생성</button>`)+versionPanel+`<section class="card">${empty((state.scheduleVersions||[]).length?'저장된 날짜 버튼을 선택하거나 새 근무표를 생성하세요.':'아직 생성된 근무표가 없습니다. 시작 화면에서 기간을 확인한 뒤 생성하세요.')}</section>`;
  if(!state.schedule.activeDutyMap)reapplyChangesToSchedule();
  const m=scheduleMonth(),dates=state.schedule.dates.filter(x=>x.key.startsWith(m));const staff=scheduleStaffList(),names=staff.map(s=>s.name);
  const overReport=buildMonthOver52Report(m,state.schedule);
  const overPersonCount=Object.keys(overReport.overNames).length;
  const head=dates.map(x=>`<th class="${isRegisteredHoliday(x)?'holiday':x.dow===0||x.dow===6?'weekend':''}">${x.day}<br>${x.dayName}</th>`).join('');
  const rows=names.map((n,i)=>{
    const nameOver=overReport.overNames[n];
    return `<tr><td>${i+1}</td><td>${esc(scheduleStaffByName(n)?.id||'')}</td><td class="left ${nameOver?'over52-name':''}" title="${nameOver?'해당 월 52시간(또는 연장 12시간) 초과 주가 있습니다':''}"><strong>${esc(n)}</strong></td>${dates.map(x=>{
      const du=state.schedule.duties[n]?.[x.key]||'';
      const sunOver=x.dow===0&&overReport.overSundays[n+'|'+x.key];
      const sunInfo=x.dow===0?overReport.sundayInfo[n+'|'+x.key]:null;
      const cellTitle=sunInfo?`주간 근무시간(${sunInfo.monKey} ~ ${sunInfo.sunKey}): ${sunInfo.expr} = 총 ${sunInfo.total}h${sunOver?' [52시간/연장12시간 초과!]':''} · 더블클릭하여 변경`:"더블클릭하여 변경";
      return `<td class="${dutyClass(n,x.key,du,x)}${sunOver?' over52-sun':''}${state.schedule.leaveCells?.[n+'|'+x.key]?' leave-cell':''}" data-duty-cell data-name="${esc(n)}" data-date="${x.key}" data-duty="${du}" title="${esc(cellTitle+leaveTitle(n,x.key))}">${leaveMark(n,x.key,du)}</td>`;
    }).join('')}</tr>`;
  }).join('');
  return viewHeader('근무표',`${monthLabel(m)} · ${state.schedule.round+1}차 순환 · 변경 ${state.schedule.changeLog.length}셀`, `<button class="btn" data-action="export-schedule">엑셀 내보내기</button><button class="btn" data-action="generate">다시 생성</button><button class="btn primary" data-view-link="approval">결재문서 보기</button>`)+`
  ${versionPanel}<section class="card"><div class="toolbar"><div class="toolbar-left"><label>조회 월</label><select data-ui="scheduleMonth">${monthKeys().map(k=>`<option value="${k}" ${k===m?'selected':''}>${monthLabel(k)}</option>`).join('')}</select><span class="pill green">자동배치 완료</span>${overPersonCount?`<span class="pill red">52시간 초과 ${overPersonCount}명</span>`:''}${state.schedule.warnings.length?`<span class="pill red">점검 ${state.schedule.warnings.length}건</span>`:''}</div><div class="hint">셀을 더블클릭하면 변경 행을 바로 만들 수 있습니다. (일요일 셀에 마우스를 올리면 해당 주 상시+연장 시간이 표시됩니다)</div></div><div class="table-wrap"><table class="data-table" style="font-size:11px"><thead><tr><th>#</th><th>사번</th><th class="left">이름</th>${head}</tr></thead><tbody>${rows}</tbody></table></div><div class="legend"><span class="night">N 야간</span><span class="weekend">주말</span><span class="holiday">휴일</span><span class="sub-duty">대직투입(진한 파랑)</span><span class="changed">변경반영</span><span class="overlap">토·일 연속</span><span class="leave-cell">휴가(연·오전·오후 등)</span><span class="over52-legend">52시간 초과(이름·일요일 붉은 음영)</span></div></section>
  ${state.schedule.warnings.length?`<section class="card"><h2>자동배치 점검</h2><div class="notice warn">${state.schedule.warnings.map(esc).join('<br>')}</div></section>`:''}`;
}

function findDutyNames(date,duties){const out={};duties.forEach(du=>{out[du]=scheduleStaffList().map(s=>s.name).filter(n=>state.schedule.duties[n]?.[date]===du).join(', ')});return out}
function formatDutyNamesHtml(date,duty){
  const names=scheduleStaffList().map(s=>s.name).filter(n=>state.schedule.duties[n]?.[date]===duty);
  return names.map(n=>isSubstituteAssignment(n,date,duty)?`<strong class="sub-person">${esc(n)}</strong>`:esc(n)).join(', ');
}
function signLine(includeManager=true,kind='approval'){const a=state.settings.approvers,r={...DEFAULT_RULES,...(state.rules||{})},key=kind==='attendance'?'attendanceSignFontSize':'approvalSignFontSize',size=Math.max(8,Math.min(20,Number(r[key])||12)),signed=label=>`${label} <span class="sign-marker">(서명)</span>`;return `<div class="approval-sign" style="font-size:${size}pt;color:#000"><span>${signed(`부팀장 : ${esc(a.deputy)}`)}</span><span>${signed(`기사장 : ${esc(a.chief)}`)}</span>${includeManager?`<span>${signed(`과장 : ${esc(a.manager)}`)}</span>`:''}</div>`}
function logo(){return `<img src="${window.__KUMC_LOGO__}" alt="병원 로고">`}
function documentStyle(kind='approval'){const r={...DEFAULT_RULES,...(state.rules||{})},mm=v=>Math.max(0,Math.min(25,Number(v)||0)),pt=(v,min,max)=>Math.max(min,Math.min(max,Number(v)||min));if(kind==='attendance')return `padding:${mm(r.attendanceMarginTop)}mm ${mm(r.attendanceMarginRight)}mm ${mm(r.attendanceMarginBottom)}mm ${mm(r.attendanceMarginLeft)}mm;--attendance-body-size:${pt(r.attendanceBodyFontSize,7,12)}pt`;return `padding:${mm(r.approvalMarginTop)}mm ${mm(r.approvalMarginRight)}mm ${mm(r.approvalMarginBottom)}mm ${mm(r.approvalMarginLeft)}mm;--approval-body-size:${pt(r.approvalBodyFontSize,7,14)}pt`}
function pagePadding(kind='approval'){return documentStyle(kind)}
function fixedApprovalStyle(kind){const r={...DEFAULT_RULES,...(state.rules||{})},font=Math.max(7,Number(r.approvalBodyFontSize)||9),max=kind==='night'?8.5:9;return `${documentStyle('approval')};--${kind}-font-size:${Math.min(font,max)}pt`}
function approvalNote(enabledKey,textKey){const r={...DEFAULT_RULES,...(state.rules||{})};return r[enabledKey]&&String(r[textKey]||'').trim()?`<div class="approval-note green">${esc(r[textKey])}</div>`:''}
function guideBox(enabledKey,textKey,className){const r={...DEFAULT_RULES,...(state.rules||{})};if(!r[enabledKey]||!String(r[textKey]||'').trim())return'';const lines=String(r[textKey]).split(/\r?\n/);return `<div class="guide-box ${className}">${lines.map(line=>{const value=line.trim(),red=value.startsWith('[')||value.startsWith('#');return `<div class="guide-line ${red?'red':''}">${line?esc(line):'&nbsp;'}</div>`}).join('')}</div>`}
function nightApprovalSheets(){
  const months=monthKeys();
  return `<article class="approval-sheet with-footer night-sheet" style="${fixedApprovalStyle('night')}">${documentHeader('night',state.settings.startDate.slice(0,7))}<div class="approval-title">야 간 근 무 표</div><div class="approval-meta period-only"><span>기간: ${dateLabel(state.settings.startDate)} ~ ${dateLabel(state.settings.endDate)}</span></div><div class="night-approval-grid" style="grid-template-columns:repeat(${Math.max(1,months.length+1)},minmax(0,1fr))">${months.map(m=>{const ds=state.schedule.dates.filter(x=>x.key.startsWith(m));return `<div><h3>${monthLabel(m)}</h3><table class="approval-table"><colgroup><col style="width:19%"><col style="width:15%"><col style="width:33%"><col style="width:33%"></colgroup><thead><tr><th>일자</th><th>요일</th><th>N1</th><th>N2</th></tr></thead><tbody>${ds.map(x=>{const shade=isRegisteredHoliday(x)?'registered-holiday':x.dow===0?'sun':x.dow===6?'sat':'';return `<tr class="${shade}"><td>${x.day}</td><td>${x.dayName}</td><td>${formatDutyNamesHtml(x.key,'N1')}</td><td>${formatDutyNamesHtml(x.key,'N2')}</td></tr>`}).join('')}</tbody></table></div>`}).join('')}<div class="night-guide-column"><h3 class="guide-spacer">&nbsp;</h3>${guideBox('nightGuideEnabled','nightGuideText','night-guide-box')}</div></div><div class="approval-footer">${logo()}${signLine(true,'approval')}</div></article>`;
}
function holidayApprovalSheets(){
  const satDates=state.schedule.dates.filter(x=>x.dow===6&&!isRegisteredHoliday(x)),sunDates=state.schedule.dates.filter(x=>x.dow===0||isRegisteredHoliday(x));
  const xu=extraCodesUsed(),satD=sortDuties(['A','B1','B2','C1','C2','G','I1','I2','K','L','P',...[...xu].filter(isMicroCode)]),sunD=sortDuties(['F1','F2','H','J',...[...xu].filter(isHolFCode)]);
  const r={...DEFAULT_RULES,...(state.rules||{})};
  const padV=Math.max(0,Math.min(25,Number(r.approvalMarginTop)||0))+Math.max(0,Math.min(25,Number(r.approvalMarginBottom)||0));
  const availH=Math.max(95,(210-padV-38)*0.95);
  const sheetStyle=`${fixedApprovalStyle('holiday')};--holiday-content-h:${availH.toFixed(2)}mm`;
  return `<article class="approval-sheet with-footer holiday-sheet" style="${sheetStyle}">${documentHeader('holiday',state.settings.startDate.slice(0,7))}<div class="approval-title">휴 일 근 무 표</div><div class="approval-meta period-only"><span>기간: ${dateLabel(state.settings.startDate)} ~ ${dateLabel(state.settings.endDate)}</span></div><div class="holiday-body-grid"><div class="holiday-col"><h3>토요일 근무</h3><table class="approval-table sat-table"><thead><tr><th>일자</th>${satD.map(x=>`<th>${x}</th>`).join('')}</tr></thead><tbody>${satDates.map(x=>`<tr class="${isRegisteredHoliday(x)?'registered-holiday':''}"><td>${x.key.slice(5).replace('-','/')}</td>${satD.map(du=>`<td>${formatDutyNamesHtml(x.key,du)}</td>`).join('')}</tr>`).join('')}</tbody></table>${guideBox('holidayGuideEnabled','holidayGuideText','holiday-guide-box')}</div><div class="holiday-col"><h3>일요일·휴일</h3><table class="approval-table sun-table"><thead><tr><th>일자</th>${sunD.map(x=>`<th>${x}</th>`).join('')}</tr></thead><tbody>${sunDates.map(x=>`<tr class="${isRegisteredHoliday(x)?'registered-holiday':''}"><td>${x.key.slice(5).replace('-','/')} ${x.dayName}</td>${sunD.map(du=>`<td>${formatDutyNamesHtml(x.key,du)}</td>`).join('')}</tr>`).join('')}</tbody></table></div></div><div class="approval-footer">${logo()}${signLine(true,'approval')}</div></article>`;
}
function phlebotomyApprovalSheets(){
  const rules={...DEFAULT_RULES,...(state.rules||{})},scheduleRules={...DEFAULT_RULES,...(state.schedule.rules||state.rules||{})},displayCount=Math.max(1,Number(scheduleRules.wardPhlebotomyMax)||15),font=Math.max(7,Math.min(14,Number(rules.approvalBodyFontSize)||9)),top=Math.max(0,Math.min(25,Number(rules.approvalMarginTop)||0)),bottom=Math.max(0,Math.min(25,Number(rules.approvalMarginBottom)||0)),noteSpace=rules.phlebotomyApprovalNoteEnabled&&String(rules.phlebotomyApprovalNote||'').trim()?18:0,datesPerPage=Math.max(8,Math.min(32,Math.floor((210-top-bottom-38-noteSpace)/(5.8*(font/9)))));
  const chunks=[];for(let i=0;i<state.schedule.dates.length;i+=datesPerPage)chunks.push(state.schedule.dates.slice(i,i+datesPerPage));
  return chunks.map((ds,page)=>`<article class="approval-sheet phlebotomy-sheet" style="${documentStyle('approval')}"><div class="approval-title">채 혈 근 무 표</div><div class="approval-meta period-only"><span>${dateLabel(ds[0].key)} ~ ${dateLabel(ds.at(-1).key)}${chunks.length>1?` · ${page+1}/${chunks.length}`:''}</span></div><table class="approval-table"><thead><tr><th style="width:11mm">일자</th><th style="width:8mm">요일</th>${Array.from({length:displayCount},(_,i)=>`<th>${i+1}</th>`).join('')}</tr></thead><tbody>${ds.map(x=>{const raw=state.schedule.wardPhlebotomy[x.key]||[],need=isRegisteredHoliday(x)?0:wardNeed(x,scheduleRules),tr=wardTraineesOn(x),list=[...raw.slice(0,need),...tr.map(n=>({tr:n})),...raw.slice(need)],regHol=isRegisteredHoliday(x),dowClass=regHol?'registered-holiday':x.dow===0?'sun':x.dow===6?'sat':'';return `<tr class="${regHol?'registered-holiday':''}"><td>${x.key.slice(5).replace('-','/')}</td><td class="${dowClass}">${x.dayName}</td>${Array.from({length:displayCount},(_,i)=>{const v=list[i];if(v&&v.tr)return `<td style="background:#FFF3C4;font-weight:700">${esc(v.tr)}<small>(교육생)</small></td>`;return `<td style="${!regHol&&!x.isHoliday&&i<need?'background:#dff1df':''}">${esc(v||'')}</td>`}).join('')}</tr>`}).join('')}</tbody></table>${approvalNote('phlebotomyApprovalNoteEnabled','phlebotomyApprovalNote')}</article>`).join('');
}
function renderApprovalCore(){
  if(!state.schedule)return viewHeader('결재문서','제공된 견본의 야간·휴일·채혈 서식을 화면과 인쇄로 만듭니다.',`<button class="btn primary" data-action="generate">먼저 근무표 생성</button>`)+`<section class="card">${empty('근무표를 먼저 생성하세요.')}</section>`;
  return viewHeader('결재문서','야간근무·휴일근무·채혈근무 결재안을 생성했습니다.',`<button class="btn" data-action="export-approval">엑셀 내보내기</button><button class="btn success" data-action="export-design-excel">디자인 엑셀</button><button class="btn primary" data-action="print">인쇄 / PDF</button>`)+`<section class="card no-print"><div class="notice good">등록된 휴일은 연두색 음영으로 표시되며, 대직 로직으로 투입된 근무자의 이름은 <strong class="sub-person">진한 파란색</strong>으로 표시됩니다. <strong>디자인 엑셀</strong>을 누르면 야간근무표와 휴일근무표가 PDF 양식(음영·배치·색상) 그대로 엑셀 파일로 저장됩니다.</div></section><div class="print-host">${nightApprovalSheets()}${holidayApprovalSheets()}${phlebotomyApprovalSheets()}</div>`;
}

/* ── 발표 기준 결재문서: 사전변경만 반영 + 발표 당시 조편성(병동채혈 순서) ── */
function publishedSnap(create){
  const sc=state.schedule;if(!sc)return null;const vid=sc.versionId||'v';
  state.publishedSnapshot=state.publishedSnapshot||{};
  if(!state.publishedSnapshot[vid]&&create){
    const snapNames=new Set((sc.staffSnapshot||[]).map(x=>x.name));const g0=[...(state.groups['병동채혈조']||[])];
    state.publishedSnapshot[vid]={at:new Date().toISOString(),groups:{'병동채혈조':snapNames.size?g0.filter(n=>snapNames.has(n)):g0},offsets:{'병동채혈조':(state.offsets||{})['병동채혈조']||0},trainees:structuredClone(state.wardTrainees||[]),leaveIds:(state.leaves||[]).map(l=>l.id),ruleV:(typeof appPub==='function'&&appPub()[vid]&&appPub()[vid].legacy)?1:2};
    saveState();
  }
  return state.publishedSnapshot[vid]||null;
}
function withPublished(fn){
  const sc=state.schedule;if(!sc)return fn();
  const snap=publishedSnap(true);
  const saved={schedule:sc,changes:state.changes,leaves:state.leaves,groups:state.groups,offsets:state.offsets,trainees:state.wardTrainees};
  try{
    state.schedule=structuredClone(sc);
    state.changes=(saved.changes||[]).filter(c=>c.preChange);
    const keep=new Set((snap&&snap.leaveIds)||[]);
    state.leaves=(saved.leaves||[]).filter(l=>keep.has(l.id));
    if(snap){state.groups={...saved.groups,...snap.groups};state.offsets={...(saved.offsets||{}),...snap.offsets};state.wardTrainees=snap.trainees||[]}
    WARD_LEGACY=!(snap&&snap.ruleV>=2); // 이 규칙 전에 발표한 결재문서는 예전 인원(화·수·금 7명) 그대로
    reapplyChangesToSchedule();
    return fn();
  }finally{WARD_LEGACY=false;state.schedule=saved.schedule;state.changes=saved.changes;state.leaves=saved.leaves;state.groups=saved.groups;state.offsets=saved.offsets;state.wardTrainees=saved.trainees}
}
function renderApproval(){
  const snap=publishedSnap(false);
  const note=`<section class="card no-print"><div class="notice">이 결재문서는 <strong>발표 기준</strong>입니다 — 사전변경만 반영되고, 병동채혈은 발표 당시 조편성 순서로 고정됩니다. 이후 근무변경·휴가·조편성 변경은 앱과 [근무표]·[당직근태보고서]에만 반영됩니다.${snap?` (발표 기준 저장: ${new Date(snap.at).toLocaleString('ko-KR')})`:''}
    <button class="btn" data-action="reset-published" style="margin-left:8px">현재 조편성으로 발표 기준 다시 저장</button></div></section>`;
  const html=withPublished(renderApprovalCore);
  const i=html.indexOf('<section');return i<0?html+note:html.slice(0,i)+note+html.slice(i);
}
function exportApproval(){return withPublished(exportApprovalCore)}
function reportCode(duty,dateInfo){
  const c={...DEFAULT_RULES,...(state.rules||{})},regHol=isRegisteredHoliday(dateInfo);
  if(['A','B1','B2'].includes(duty))return c.attendanceCodeWeekendDay;
  if(['G','C1','C2','I1','I2','P'].includes(duty)||isMicroCode(duty))return c.attendanceCodeSaturdaySpecial;
  if(dateInfo.dow===6&&!regHol&&['N1','N2'].includes(duty))return c.attendanceCodeWeekendNight;
  if((dateInfo.dow===0||(dateInfo.dow===6&&regHol))&&(['H','J'].includes(duty)||isHolFCode(duty)))return c.attendanceCodeWeekendDay;
  if((dateInfo.dow===0||(dateInfo.dow===6&&regHol))&&['N1','N2'].includes(duty))return c.attendanceCodeWeekendNight;
  if(regHol&&![0,6].includes(dateInfo.dow)&&(['H','J'].includes(duty)||isHolFCode(duty)))return c.attendanceCodeHolidayDay;
  if(regHol&&![0,6].includes(dateInfo.dow)&&['N1','N2'].includes(duty))return c.attendanceCodeHolidayNight;
  if(!dateInfo.isHoliday&&duty==='D')return '';
  if(!dateInfo.isHoliday&&['N1','N2'].includes(duty))return c.attendanceCodeWeekdayNight;
  return duty||'';
}
function attendanceEditKey(name,date){return `${name}|${date}`}
function attendanceCodeFor(name,dateInfo){const key=attendanceEditKey(name,dateInfo.key),edits=state.schedule?.attendanceEdits||{};return Object.prototype.hasOwnProperty.call(edits,key)?edits[key]:reportCode(state.schedule.duties[name]?.[dateInfo.key],dateInfo)}
function attendanceColClass(x){return isRegisteredHoliday(x)?'registered-holiday':(x.dow===0||x.dow===6?'weekend':'')}
function attendanceTable(month,staffSlice){
  const ds=state.schedule.dates.filter(x=>x.key.startsWith(month));
  return `<table class="attendance-table"><colgroup><col style="width:12mm"><col style="width:18mm">${ds.map(()=>'<col style="width:5.6mm">').join('')}<col style="width:24mm"></colgroup><thead><tr><th rowspan="2">사번</th><th rowspan="2">성명</th>${ds.map(x=>`<th class="${attendanceColClass(x)}">${x.day}</th>`).join('')}<th rowspan="2">서명</th></tr><tr>${ds.map(x=>`<th class="${attendanceColClass(x)}">${x.dayName}</th>`).join('')}</tr></thead><tbody>${staffSlice.map(s=>`<tr><td>${esc(s.id)}</td><td>${esc(s.name)}</td>${ds.map(x=>`<td class="attendance-editable ${attendanceColClass(x)}" contenteditable="true" spellcheck="false" data-attendance-edit data-name="${esc(s.name)}" data-date="${x.key}" title="클릭하여 근무코드 직접 수정">${esc(attendanceCodeFor(s.name,x))}</td>`).join('')}<td></td></tr>`).join('')}</tbody></table>`;
}
function attendanceLegend(){const c={...DEFAULT_RULES,...(state.rules||{})},item=(code,text,night=false)=>`<div class="attendance-code-item ${night?'night':''}">* ${esc(code)} : ${esc(text)}</div>`;return `<strong>근무코드:</strong><div class="attendance-code-grid">${item(c.attendanceCodeHolidayDay,c.attendanceLegendHolidayDay)}${item(c.attendanceCodeSaturdaySpecial,c.attendanceLegendSaturdaySpecial)}${item(c.attendanceCodeWeekendDay,c.attendanceLegendWeekendDay)}${item(c.attendanceCodeWeekdayNight,c.attendanceLegendWeekdayNight,true)}${item(c.attendanceCodeHolidayNight,c.attendanceLegendHolidayNight,true)}${item(c.attendanceCodeWeekendNight,c.attendanceLegendWeekendNight,true)}</div>`}
function attendancePage(month,staffSlice,page,total,includeApproval=false){const last=state.schedule.dates.filter(x=>x.key.startsWith(month)).at(-1)?.key||'';return `<article class="attendance-sheet" style="${documentStyle('attendance')}">${documentHeader('attendance',month)}<div class="approval-title attendance-title" style="margin-bottom:2mm"><span>당직근태보고서</span><small>분자 → 혈액 → 자동화 → 혈액은행 → 미생물 → 외래 → 사무실</small></div><div class="approval-meta period-only"><span>기간: ${month}-01 ~ ${last}</span></div>${attendanceTable(month,staffSlice)}<div class="attendance-legend">${attendanceLegend()}</div>${includeApproval?approvalNote('attendanceNoteEnabled','attendanceNote'):''}<div class="approval-footer att-foot">${logo()}<span class="att-right">${includeApproval?signLine(true,'attendance'):''}<span class="att-pg">${page}/${total}</span></span></div></article>`}
function renderAttendance(){
  if(!state.schedule)return viewHeader('당직근태보고서','월별 급여 신청용 최종 근무코드 목록입니다.',`<button class="btn primary" data-action="generate">먼저 근무표 생성</button>`)+`<section class="card">${empty('근무표를 먼저 생성하세요.')}</section>`;
  const months=monthKeys();let m=state.ui.attendanceMonth||months[0];if(!months.includes(m))m=months[0];state.ui.attendanceMonth=m;const active=scheduleStaffList(),split=Math.min(27,active.length);
  return viewHeader('당직근태보고서',`${monthLabel(m)} · A4 가로 2페이지`, `<select data-ui="attendanceMonth">${months.map(k=>`<option value="${k}" ${k===m?'selected':''}>${monthLabel(k)}</option>`).join('')}</select><button class="btn" data-action="export-attendance">엑셀 내보내기</button><button class="btn primary" data-action="print">인쇄 / PDF</button>`)+`<section class="card no-print"><div class="notice">표 안의 근무코드 셀을 클릭해 직접 수정할 수 있으며 입력값은 자동 저장되고 인쇄·엑셀에도 반영됩니다. 등록된 휴일은 연두색 음영으로 최우선 표시됩니다.</div></section><div class="print-host">${attendancePage(m,active.slice(0,split),1,2,false)}${attendancePage(m,active.slice(split),2,2,true)}</div>`;
}

function replacementRows(){
  if(!state.schedule)return[];
  const rows=[],covered=new Set();
  (state.schedule.backfills||[]).forEach(b=>{
    const key=`${b.date}|${b.duty}|${b.original}`,s=(state.schedule.substitutions||[]).find(x=>x.date===b.date&&x.duty===b.duty&&x.name===b.original);
    covered.add(key);
    rows.push({kind:'자동 대체',date:b.date,duty:b.duty,original:b.original||'',replacement:b.replacement||'미배정',reason:s?.reason||'기본 편성조건 배제'});
  });
  (state.schedule.substitutions||[]).forEach(s=>{
    const key=`${s.date}|${s.duty}|${s.name}`;
    if(covered.has(key))return;
    let replacement=s.replacement||'';
    if(!replacement){
      if(s.duty==='K/L'){const n=findDutyNames(s.date,['K','L']);replacement=[n.K,n.L].filter(Boolean).join(', ')||'미배정'}
      else if(s.duty==='G'){const n=findDutyNames(s.date,['G']);replacement=n.G||'미배정'}
      else replacement='후순위 후보 자동배정';
    }
    rows.push({kind:'자동 배제',date:s.date,duty:s.duty,original:s.name||'',replacement,reason:s.reason||'편성조건 충돌'});
  });
  const dateSet=new Set(state.schedule.dates.map(x=>x.key));
  state.changes.filter(c=>c.applied&&dateSet.has(c.date)).forEach(c=>rows.push({kind:c.preChange?'사전변경':'수동 변경',date:c.date,duty:c.duty||'',original:c.exclude||'',replacement:c.include||'',reason:c.reason||'사용자 변경'}));
  const wch=wardChangeSubs(state.schedule);Object.keys(wch).filter(k=>dateSet.has(k)).forEach(k=>wch[k].forEach(x=>rows.push({kind:'근무변경 채혈 대체',date:k,duty:'채혈',original:x.orig,replacement:x.sub||'대체 없음(인원 조정)',reason:'근무변경(야간·오프) · 병동채혈 다음 대기자'})));
  const wsub=wardSubstitutions(state.schedule);Object.keys(wsub).filter(k=>dateSet.has(k)).forEach(k=>wsub[k].forEach(s=>{const lc=state.schedule.leaveCells?.[s.orig+'|'+k];rows.push({kind:'휴가 대체',date:k,duty:'채혈',original:s.orig,replacement:s.sub||'대체 없음(인원 조정)',reason:`${lc?.type||'휴가'} · 병동채혈 다음 대기자`})}));
  return rows.sort((a,b)=>a.date.localeCompare(b.date)||a.kind.localeCompare(b.kind)||a.duty.localeCompare(b.duty));
}
function historySheets(){
  const rows=replacementRows(),chunks=[];
  for(let i=0;i<Math.max(1,rows.length);i+=16)chunks.push(rows.slice(i,i+16));
  return chunks.map((chunk,page)=>`<article class="history-sheet" style="${pagePadding()}"><div class="approval-title">대 체 · 변 경 이 력</div><div class="approval-meta period-only"><span>${dateLabel(state.settings.startDate)} ~ ${dateLabel(state.settings.endDate)} · ${page+1}/${chunks.length}</span></div><table class="history-table"><thead><tr><th style="width:20mm">구분</th><th style="width:25mm">근무일</th><th style="width:18mm">근무</th><th style="width:30mm">기존·배제자</th><th style="width:42mm">대체·변경자</th><th>사유</th></tr></thead><tbody>${chunk.length?chunk.map(x=>`<tr><td>${esc(x.kind)}</td><td>${esc(x.date)}</td><td>${esc(x.duty)}</td><td>${esc(x.original||'-')}</td><td>${!['수동 변경','사전변경'].includes(x.kind)&&x.replacement&&x.replacement!=='미배정'?`<strong class="sub-person">${esc(x.replacement)}</strong>`:esc(x.replacement||'-')}</td><td class="reason">${esc(x.reason)}</td></tr>`).join(''):'<tr><td colspan="6" style="height:40mm">자동 대체 또는 수동 변경 내역이 없습니다.</td></tr>'}</tbody></table>${page===chunks.length-1?`<div class="approval-footer">${logo()}${signLine(true)}</div>`:''}</article>`).join('');
}
function renderHistory(){if(!state.schedule)return viewHeader('대체·변경 이력','자동 배제·대체와 수동 변경을 확인합니다.',`<button class="btn primary" data-action="generate">먼저 근무표 생성</button>`)+`<section class="card">${empty('근무표를 먼저 생성하세요.')}</section>`;const rows=replacementRows();return viewHeader('대체·변경 이력',`자동·수동 변경 ${rows.length}건`, `<button class="btn" data-action="export-history">엑셀 내보내기</button><button class="btn primary" data-action="print">인쇄 / PDF</button>`)+`<section class="card no-print"><div class="notice good">토·일 자동 배제·대체와 적용된 수동 변경을 함께 출력하며, 대직 로직으로 투입된 근무자는 <strong class="sub-person">진한 파란색</strong>으로 표시됩니다.</div></section><div class="print-host">${historySheets()}</div>`}

function aoaSheet(aoa,widths){const ws=XLSX.utils.aoa_to_sheet(aoa);if(widths)ws['!cols']=widths.map(w=>({wch:w}));return ws}
function addChangeSheet(wb){
  const rows=[['근무일','근무형태','기존 근무자','새 근무자','사유','적용','사전변경'],...state.changes.map(c=>[c.date,c.duty,c.exclude,c.include,c.reason,c.applied?'Y':'N',c.preChange?'Y':'N'])];
  XLSX.utils.book_append_sheet(wb,aoaSheet(rows,[12,10,14,14,24,8,10]),'변경이력');
}
function addReplacementSheet(wb){const rows=[['구분','근무일','근무','기존·배제자','대체·변경자','사유'],...replacementRows().map(x=>[x.kind,x.date,x.duty,x.original,x.replacement,x.reason])];XLSX.utils.book_append_sheet(wb,aoaSheet(rows,[12,13,10,16,22,36]),'대체·변경이력')}
function writeWorkbook(wb,name){XLSX.writeFile(wb,name,{compression:true});toast(`${name} 저장을 시작했습니다.`)}
function exportSchedule(){if(!state.schedule)return;const dates=state.schedule.dates,aoa=[['순번','사번','이름',...dates.map(x=>x.key)],['','','요일',...dates.map(x=>x.dayName)]];scheduleStaffList().forEach((s,i)=>aoa.push([i+1,s.id,s.name,...dates.map(x=>state.schedule.duties[s.name]?.[x.key]||'')]));const wb=XLSX.utils.book_new(),ws=aoaSheet(aoa,[6,10,12,...dates.map(()=>5)]);ws['!freeze']={xSplit:3,ySplit:2};XLSX.utils.book_append_sheet(wb,ws,'근무표');addChangeSheet(wb);addReplacementSheet(wb);writeWorkbook(wb,`근무표_${state.schedule.startDate}_${state.schedule.endDate}.xlsx`)}
function exportDesignApprovalExcel(){
  if(!state.schedule)return;
  const xmlEsc=v=>String(v??'').replace(/[&<>'"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&apos;','"':'&quot;'}[c]));
  const months=monthKeys();
  const a=state.settings.approvers||{};
  const r={...DEFAULT_RULES,...(state.rules||{})};

  const formatCellData=(date,duty)=>{
    const names=scheduleStaffList().map(s=>s.name).filter(n=>state.schedule.duties[n]?.[date]===duty);
    if(!names.length)return {text:'',hasSub:false};
    const hasSub=names.some(n=>isSubstituteAssignment(n,date,duty));
    return {text:names.join(', '),hasSub};
  };

  // 1. 야간근무표 시트 구성 (월마다 1열씩 빈칸을 띄워 구분 + 우측 안내문 박스)
  const nightDocNo=documentNumber('night',state.settings.startDate.slice(0,7));
  const nightDocLeft=r.nightDocLeft||'';
  const monthDatesList=months.map(m=>state.schedule.dates.filter(x=>x.key.startsWith(m)));
  const maxMonthRows=Math.max(31,...monthDatesList.map(ds=>ds.length));
  const nightGuideLines=(r.nightGuideEnabled&&String(r.nightGuideText||'').trim())?String(r.nightGuideText).split(/\r?\n/):[];
  // 각 월은 4열(일자,요일,N1,N2) + 빈 구분열 1열 = 5열 간격, 마지막 안내문 1열
  const guideColIdx=months.length*5+1;
  const totalNightCols=guideColIdx;

  let nightRowsXml='';
  // 문서번호 행
  const halfCol=Math.max(1,Math.floor(totalNightCols/2));
  nightRowsXml+=`<Row ss:Height="16"><Cell ss:MergeAcross="${halfCol-1}" ss:StyleID="sDocLeft"><Data ss:Type="String">${xmlEsc(nightDocLeft)}</Data></Cell><Cell ss:Index="${halfCol+1}" ss:MergeAcross="${totalNightCols-halfCol-1}" ss:StyleID="sDocRight"><Data ss:Type="String">${xmlEsc(nightDocNo)}</Data></Cell></Row>`;
  // 제목 행
  nightRowsXml+=`<Row ss:Height="28"><Cell ss:MergeAcross="${totalNightCols-1}" ss:StyleID="sTitle"><Data ss:Type="String">야 간 근 무 표</Data></Cell></Row>`;
  // 기간 행
  nightRowsXml+=`<Row ss:Height="18"><Cell ss:MergeAcross="${totalNightCols-1}" ss:StyleID="sPeriod"><Data ss:Type="String">기간: ${xmlEsc(dateLabel(state.settings.startDate))} ~ ${xmlEsc(dateLabel(state.settings.endDate))}</Data></Cell></Row>`;
  // 월 제목 행 (월마다 5열 간격 배치)
  nightRowsXml+='<Row ss:Height="20">';
  months.forEach((m,mi)=>{
    const startCol=mi*5+1;
    nightRowsXml+=`<Cell ss:Index="${startCol}" ss:MergeAcross="3" ss:StyleID="sSubTitle"><Data ss:Type="String">${xmlEsc(monthLabel(m))}</Data></Cell>`;
  });
  nightRowsXml+=`<Cell ss:Index="${guideColIdx}" ss:StyleID="sSubTitle"><Data ss:Type="String">${nightGuideLines.length?'안내사항':''}</Data></Cell></Row>`;

  // 헤더 행 (일자, 요일, N1, N2 + 월간 1열 공백 + 우측 안내문 시작)
  nightRowsXml+='<Row ss:Height="18">';
  months.forEach((m,mi)=>{
    const startCol=mi*5+1;
    nightRowsXml+=`<Cell ss:Index="${startCol}" ss:StyleID="sTh"><Data ss:Type="String">일자</Data></Cell><Cell ss:StyleID="sTh"><Data ss:Type="String">요일</Data></Cell><Cell ss:StyleID="sTh"><Data ss:Type="String">N1</Data></Cell><Cell ss:StyleID="sTh"><Data ss:Type="String">N2</Data></Cell>`;
  });
  const firstGuideLine=nightGuideLines[0]||'';
  nightRowsXml+=`<Cell ss:Index="${guideColIdx}" ss:StyleID="${firstGuideLine.trim().startsWith('[')||firstGuideLine.trim().startsWith('#')?'sGuideHead':'sGuideLine'}"><Data ss:Type="String">${xmlEsc(firstGuideLine)}</Data></Cell></Row>`;

  // 일별 데이터 행
  for(let rIdx=0;rIdx<maxMonthRows;rIdx++){
    nightRowsXml+='<Row ss:Height="15.5">';
    months.forEach((m,mi)=>{
      const ds=monthDatesList[mi],x=ds[rIdx],startCol=mi*5+1;
      if(x){
        const regHol=isRegisteredHoliday(x);
        const baseStyle=regHol?'sTdHol':x.dow===0?'sTdSun':x.dow===6?'sTdSat':'sTd';
        const subStyle=regHol?'sTdHolSub':x.dow===0?'sTdSunSub':x.dow===6?'sTdSatSub':'sTdSub';
        const n1=formatCellData(x.key,'N1'),n2=formatCellData(x.key,'N2');
        nightRowsXml+=`<Cell ss:Index="${startCol}" ss:StyleID="${baseStyle}"><Data ss:Type="Number">${x.day}</Data></Cell><Cell ss:StyleID="${baseStyle}"><Data ss:Type="String">${xmlEsc(x.dayName)}</Data></Cell><Cell ss:StyleID="${n1.hasSub?subStyle:baseStyle}"><Data ss:Type="String">${xmlEsc(n1.text)}</Data></Cell><Cell ss:StyleID="${n2.hasSub?subStyle:baseStyle}"><Data ss:Type="String">${xmlEsc(n2.text)}</Data></Cell>`;
      }else{
        nightRowsXml+=`<Cell ss:Index="${startCol}" ss:StyleID="sTdEmpty"/><Cell ss:StyleID="sTdEmpty"/><Cell ss:StyleID="sTdEmpty"/><Cell ss:StyleID="sTdEmpty"/>`;
      }
    });
    const gLine=nightGuideLines[rIdx+1]||'';
    const gStyle=gLine.trim().startsWith('[')||gLine.trim().startsWith('#')?'sGuideHead':'sGuideLine';
    nightRowsXml+=`<Cell ss:Index="${guideColIdx}" ss:StyleID="${gStyle}"><Data ss:Type="String">${xmlEsc(gLine)}</Data></Cell></Row>`;
  }
  // 결재란 행
  nightRowsXml+=`<Row ss:Height="10"/><Row ss:Height="22"><Cell ss:MergeAcross="${totalNightCols-1}" ss:StyleID="sSignRow"><Data ss:Type="String">부팀장 : ${xmlEsc(a.deputy||'')} (서명)          기사장 : ${xmlEsc(a.chief||'')} (서명)          과장 : ${xmlEsc(a.manager||'')} (서명)</Data></Cell></Row>`;

  let nightColsXml='';
  months.forEach(()=>{
    nightColsXml+='<Column ss:Width="28"/><Column ss:Width="28"/><Column ss:Width="52"/><Column ss:Width="52"/><Column ss:Width="14"/>';
  });
  nightColsXml+='<Column ss:Width="205"/>';

  // 2. 휴일근무표 시트 구성 (토요일 표와 일요일·휴일 표 모두 월이 바뀔 때마다 1행씩 빈 행 추가하여 월 구분)
  const holDocNo=documentNumber('holiday',state.settings.startDate.slice(0,7));
  const holDocLeft=r.holidayDocLeft||'';
  const satDatesRaw=state.schedule.dates.filter(x=>x.dow===6&&!isRegisteredHoliday(x));
  const sunDatesRaw=state.schedule.dates.filter(x=>x.dow===0||isRegisteredHoliday(x));
  const insertMonthGaps=arr=>{
    const out=[];let prevYm='';
    arr.forEach(x=>{
      const ym=x.key.slice(0,7);
      if(prevYm&&ym!==prevYm)out.push({isMonthGap:true,ym});
      out.push(x);
      prevYm=ym;
    });
    return out;
  };
  const satDates=insertMonthGaps(satDatesRaw);
  const sunDates=insertMonthGaps(sunDatesRaw);

  const xu=extraCodesUsed(),satD=sortDuties(['A','B1','B2','C1','C2','G','I1','I2','K','L','P',...[...xu].filter(isMicroCode)]),sunD=sortDuties(['F1','F2','H','J',...[...xu].filter(isHolFCode)]);
  const holGuideLines=(r.holidayGuideEnabled&&String(r.holidayGuideText||'').trim())?String(r.holidayGuideText).split(/\r?\n/):[];
  const leftTotalRows=satDates.length+(holGuideLines.length?holGuideLines.length+1:0);
  const maxHolRows=Math.max(leftTotalRows,sunDates.length);
  const totalHolCols=18;

  let holRowsXml='';
  holRowsXml+=`<Row ss:Height="16"><Cell ss:MergeAcross="8" ss:StyleID="sDocLeft"><Data ss:Type="String">${xmlEsc(holDocLeft)}</Data></Cell><Cell ss:Index="10" ss:MergeAcross="8" ss:StyleID="sDocRight"><Data ss:Type="String">${xmlEsc(holDocNo)}</Data></Cell></Row>`;
  holRowsXml+=`<Row ss:Height="28"><Cell ss:MergeAcross="${totalHolCols-1}" ss:StyleID="sTitle"><Data ss:Type="String">휴 일 근 무 표</Data></Cell></Row>`;
  holRowsXml+=`<Row ss:Height="18"><Cell ss:MergeAcross="${totalHolCols-1}" ss:StyleID="sPeriod"><Data ss:Type="String">기간: ${xmlEsc(dateLabel(state.settings.startDate))} ~ ${xmlEsc(dateLabel(state.settings.endDate))}</Data></Cell></Row>`;
  holRowsXml+=`<Row ss:Height="20"><Cell ss:Index="1" ss:MergeAcross="11" ss:StyleID="sSubTitle"><Data ss:Type="String">토요일 근무</Data></Cell><Cell ss:Index="14" ss:MergeAcross="4" ss:StyleID="sSubTitle"><Data ss:Type="String">일요일·휴일</Data></Cell></Row>`;
  // 헤더 행
  holRowsXml+='<Row ss:Height="19"><Cell ss:Index="1" ss:StyleID="sTh"><Data ss:Type="String">일자</Data></Cell>';
  satD.forEach(du=>{holRowsXml+=`<Cell ss:StyleID="sTh"><Data ss:Type="String">${du}</Data></Cell>`});
  holRowsXml+='<Cell ss:Index="14" ss:StyleID="sTh"><Data ss:Type="String">일자</Data></Cell>';
  sunD.forEach(du=>{holRowsXml+=`<Cell ss:StyleID="sTh"><Data ss:Type="String">${du}</Data></Cell>`});
  holRowsXml+='</Row>';

  for(let rIdx=0;rIdx<maxHolRows;rIdx++){
    holRowsXml+='<Row ss:Height="17.5">';
    // 좌측: 토요일 데이터(월 구분 빈 행 포함) 또는 안내문 줄
    if(rIdx<satDates.length){
      const x=satDates[rIdx];
      if(x.isMonthGap){
        holRowsXml+='<Cell ss:Index="1" ss:MergeAcross="11" ss:StyleID="sMonthGap"/>';
      }else{
        const regHol=isRegisteredHoliday(x);
        const baseStyle=regHol?'sTdHol':'sTd';
        const subStyle=regHol?'sTdHolSub':'sTdSub';
        holRowsXml+=`<Cell ss:Index="1" ss:StyleID="${baseStyle}"><Data ss:Type="String">${xmlEsc(x.key.slice(5).replace('-','/'))}</Data></Cell>`;
        satD.forEach(du=>{
          const cell=formatCellData(x.key,du);
          holRowsXml+=`<Cell ss:StyleID="${cell.hasSub?subStyle:baseStyle}"><Data ss:Type="String">${xmlEsc(cell.text)}</Data></Cell>`;
        });
      }
    }else if(rIdx===satDates.length&&holGuideLines.length){
      holRowsXml+='<Cell ss:Index="1" ss:MergeAcross="11" ss:StyleID="sDocLeft"/>';
    }else{
      const gIdx=rIdx-satDates.length-1;
      if(gIdx>=0&&gIdx<holGuideLines.length){
        const gLine=holGuideLines[gIdx]||'';
        const gStyle=gLine.trim().startsWith('[')||gLine.trim().startsWith('#')?'sGuideHead':'sGuideLine';
        holRowsXml+=`<Cell ss:Index="1" ss:MergeAcross="11" ss:StyleID="${gStyle}"><Data ss:Type="String">${xmlEsc(gLine)}</Data></Cell>`;
      }
    }
    // 우측: 일요일·휴일 데이터(월 구분 빈 행 포함)
    if(rIdx<sunDates.length){
      const y=sunDates[rIdx];
      if(y.isMonthGap){
        holRowsXml+='<Cell ss:Index="14" ss:MergeAcross="4" ss:StyleID="sMonthGap"/>';
      }else{
        const regHol=isRegisteredHoliday(y);
        const baseStyle=regHol?'sTdHol':'sTd';
        const subStyle=regHol?'sTdHolSub':'sTdSub';
        holRowsXml+=`<Cell ss:Index="14" ss:StyleID="${baseStyle}"><Data ss:Type="String">${xmlEsc(y.key.slice(5).replace('-','/')+' '+y.dayName)}</Data></Cell>`;
        sunD.forEach(du=>{
          const cell=formatCellData(y.key,du);
          holRowsXml+=`<Cell ss:StyleID="${cell.hasSub?subStyle:baseStyle}"><Data ss:Type="String">${xmlEsc(cell.text)}</Data></Cell>`;
        });
      }
    }
    holRowsXml+='</Row>';
  }
  holRowsXml+=`<Row ss:Height="10"/><Row ss:Height="22"><Cell ss:MergeAcross="${totalHolCols-1}" ss:StyleID="sSignRow"><Data ss:Type="String">부팀장 : ${xmlEsc(a.deputy||'')} (서명)          기사장 : ${xmlEsc(a.chief||'')} (서명)          과장 : ${xmlEsc(a.manager||'')} (서명)</Data></Cell></Row>`;

  let holColsXml='<Column ss:Width="44"/>';
  satD.forEach(()=>{holColsXml+='<Column ss:Width="42"/>'});
  holColsXml+='<Column ss:Width="16"/><Column ss:Width="54"/>';
  sunD.forEach(()=>{holColsXml+='<Column ss:Width="48"/>'});

  const borderAll='<Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#111111"/><Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#111111"/><Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#111111"/><Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#111111"/></Borders>';
  const borderGuide='<Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#B7C5B0"/><Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="2" ss:Color="#15385B"/><Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#B7C5B0"/><Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#B7C5B0"/></Borders>';

  const workbookXml=`<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:x="urn:schemas-microsoft-com:office:excel"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Styles>
  <Style ss:ID="Default" ss:Name="Normal">
   <Alignment ss:Vertical="Center"/>
   <Font ss:FontName="맑은 고딕" ss:Size="9" ss:Color="#111111"/>
  </Style>
  <Style ss:ID="sTitle">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
   <Font ss:FontName="맑은 고딕" ss:Size="18" ss:Bold="1" ss:Color="#111111"/>
  </Style>
  <Style ss:ID="sDocLeft">
   <Alignment ss:Horizontal="Left" ss:Vertical="Center"/>
   <Font ss:FontName="맑은 고딕" ss:Size="8" ss:Color="#333333"/>
  </Style>
  <Style ss:ID="sDocRight">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Font ss:FontName="맑은 고딕" ss:Size="8" ss:Color="#333333"/>
  </Style>
  <Style ss:ID="sPeriod">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Font ss:FontName="맑은 고딕" ss:Size="9" ss:Bold="1" ss:Color="#111111"/>
  </Style>
  <Style ss:ID="sSubTitle">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
   <Font ss:FontName="맑은 고딕" ss:Size="10" ss:Bold="1" ss:Color="#15385B"/>
  </Style>
  <Style ss:ID="sTh">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
   ${borderAll}
   <Font ss:FontName="맑은 고딕" ss:Size="9" ss:Bold="1" ss:Color="#111111"/>
   <Interior ss:Color="#F0F0F0" ss:Pattern="Solid"/>
  </Style>
  <Style ss:ID="sTd">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
   ${borderAll}
   <Font ss:FontName="맑은 고딕" ss:Size="9" ss:Color="#111111"/>
  </Style>
  <Style ss:ID="sTdSub">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
   ${borderAll}
   <Font ss:FontName="맑은 고딕" ss:Size="9" ss:Bold="1" ss:Color="#0038A8"/>
  </Style>
  <Style ss:ID="sTdSat">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
   ${borderAll}
   <Font ss:FontName="맑은 고딕" ss:Size="9" ss:Color="#111111"/>
   <Interior ss:Color="#DCECF9" ss:Pattern="Solid"/>
  </Style>
  <Style ss:ID="sTdSatSub">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
   ${borderAll}
   <Font ss:FontName="맑은 고딕" ss:Size="9" ss:Bold="1" ss:Color="#0038A8"/>
   <Interior ss:Color="#DCECF9" ss:Pattern="Solid"/>
  </Style>
  <Style ss:ID="sTdSun">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
   ${borderAll}
   <Font ss:FontName="맑은 고딕" ss:Size="9" ss:Color="#111111"/>
   <Interior ss:Color="#FCE2E2" ss:Pattern="Solid"/>
  </Style>
  <Style ss:ID="sTdSunSub">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
   ${borderAll}
   <Font ss:FontName="맑은 고딕" ss:Size="9" ss:Bold="1" ss:Color="#0038A8"/>
   <Interior ss:Color="#FCE2E2" ss:Pattern="Solid"/>
  </Style>
  <Style ss:ID="sTdHol">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
   ${borderAll}
   <Font ss:FontName="맑은 고딕" ss:Size="9" ss:Color="#111111"/>
   <Interior ss:Color="#D9F2D0" ss:Pattern="Solid"/>
  </Style>
  <Style ss:ID="sTdHolSub">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
   ${borderAll}
   <Font ss:FontName="맑은 고딕" ss:Size="9" ss:Bold="1" ss:Color="#0038A8"/>
   <Interior ss:Color="#D9F2D0" ss:Pattern="Solid"/>
  </Style>
  <Style ss:ID="sTdEmpty">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
   ${borderAll}
  </Style>
  <Style ss:ID="sMonthGap">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
  </Style>
  <Style ss:ID="sGuideHead">
   <Alignment ss:Horizontal="Left" ss:Vertical="Center"/>
   ${borderGuide}
   <Font ss:FontName="맑은 고딕" ss:Size="8.5" ss:Bold="1" ss:Color="#15385B"/>
   <Interior ss:Color="#FBFCFA" ss:Pattern="Solid"/>
  </Style>
  <Style ss:ID="sGuideLine">
   <Alignment ss:Horizontal="Left" ss:Vertical="Center"/>
   ${borderGuide}
   <Font ss:FontName="맑은 고딕" ss:Size="8" ss:Color="#172534"/>
   <Interior ss:Color="#FBFCFA" ss:Pattern="Solid"/>
  </Style>
  <Style ss:ID="sSignRow">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Font ss:FontName="맑은 고딕" ss:Size="11" ss:Bold="1" ss:Color="#000000"/>
  </Style>
 </Styles>
 <Worksheet ss:Name="야간근무표">
  <Table>
   ${nightColsXml}
   ${nightRowsXml}
  </Table>
  <WorksheetOptions xmlns="urn:schemas-microsoft-com:office:excel">
   <PageSetup>
    <Layout x:Orientation="Landscape"/>
    <PageMargins x:Bottom="0.3" x:Left="0.3" x:Right="0.3" x:Top="0.3"/>
   </PageSetup>
   <FitToPage/>
   <Print><FitWidth>1</FitWidth><FitHeight>1</FitHeight></Print>
  </WorksheetOptions>
 </Worksheet>
 <Worksheet ss:Name="휴일근무표">
  <Table>
   ${holColsXml}
   ${holRowsXml}
  </Table>
  <WorksheetOptions xmlns="urn:schemas-microsoft-com:office:excel">
   <PageSetup>
    <Layout x:Orientation="Landscape"/>
    <PageMargins x:Bottom="0.3" x:Left="0.3" x:Right="0.3" x:Top="0.3"/>
   </PageSetup>
   <FitToPage/>
   <Print><FitWidth>1</FitWidth><FitHeight>1</FitHeight></Print>
  </WorksheetOptions>
 </Worksheet>
</Workbook>`;

  const blob=new Blob([workbookXml],{type:'application/vnd.ms-excel;charset=utf-8'});
  downloadBlob(blob,`디자인_결재근무표_${state.settings.startDate}_${state.settings.endDate}.xls`);
  toast('디자인 엑셀(야간·휴일근무표) 저장을 시작했습니다.');
}
function exportApprovalCore(){if(!state.schedule)return;const wb=XLSX.utils.book_new();
  const nightDoc=documentSettings('night'),night=[[nightDoc.left,documentNumber('night',state.settings.startDate.slice(0,7))],['야간근무표'],[`기간: ${dateLabel(state.settings.startDate)} ~ ${dateLabel(state.settings.endDate)}`],[],['일자','요일','N1','N2']];state.schedule.dates.forEach(x=>{const n=findDutyNames(x.key,['N1','N2']);night.push([x.key,x.dayName,n.N1,n.N2])});if(state.rules.nightGuideEnabled&&String(state.rules.nightGuideText||'').trim())night.push([],['안내문',state.rules.nightGuideText]);night.push([],['부팀장 (서명)',state.settings.approvers.deputy,'기사장 (서명)',state.settings.approvers.chief,'과장 (서명)',state.settings.approvers.manager]);XLSX.utils.book_append_sheet(wb,aoaSheet(night,[11,7,12,12,10,14]),'야간근무');
  const holidayDoc=documentSettings('holiday'),hol=[[holidayDoc.left,documentNumber('holiday',state.settings.startDate.slice(0,7))],['휴일근무표'],[`기간: ${dateLabel(state.settings.startDate)} ~ ${dateLabel(state.settings.endDate)}`],[],['일자','요일',...DUTY_ORDER.slice(2)]];state.schedule.dates.filter(x=>x.dow===0||x.dow===6||isRegisteredHoliday(x)).forEach(x=>{const n=findDutyNames(x.key,DUTY_ORDER.slice(2));hol.push([x.key,x.dayName,...DUTY_ORDER.slice(2).map(d=>n[d]||'')])});if(state.rules.holidayGuideEnabled&&String(state.rules.holidayGuideText||'').trim())hol.push([],['안내문',state.rules.holidayGuideText]);hol.push([],['부팀장 (서명)',state.settings.approvers.deputy,'기사장 (서명)',state.settings.approvers.chief,'과장 (서명)',state.settings.approvers.manager]);XLSX.utils.book_append_sheet(wb,aoaSheet(hol,[13,7,...DUTY_ORDER.slice(2).map(()=>12)]),'휴일근무');
  const displayCount=Math.max(1,Number((state.schedule.rules||state.rules||DEFAULT_RULES).wardPhlebotomyMax)||15),ph=[['채혈근무표'],[`${state.settings.startDate} ~ ${state.settings.endDate}`],[],['일자','요일',...Array.from({length:displayCount},(_,i)=>i+1)]];state.schedule.dates.forEach(x=>ph.push([x.key,x.dayName,...(state.schedule.wardPhlebotomy[x.key]||[])]));if(state.rules.phlebotomyApprovalNoteEnabled&&String(state.rules.phlebotomyApprovalNote||'').trim())ph.push([],['하단 멘트',state.rules.phlebotomyApprovalNote]);XLSX.utils.book_append_sheet(wb,aoaSheet(ph,[13,7,...Array(displayCount).fill(11)]),'채혈근무');addChangeSheet(wb);addReplacementSheet(wb);writeWorkbook(wb,`결재용_근무표_${state.settings.startDate}_${state.settings.endDate}.xlsx`)}
function exportAttendance(){if(!state.schedule)return;const m=state.ui.attendanceMonth||monthKeys()[0],ds=state.schedule.dates.filter(x=>x.key.startsWith(m)),c={...DEFAULT_RULES,...(state.rules||{})},doc=documentSettings('attendance'),last=ds.at(-1)?.key||'',aoa=[[doc.left,documentNumber('attendance',m)],['당직근태보고서','분자 → 혈액 → 자동화 → 혈액은행 → 미생물 → 외래 → 사무실'],[`기간: ${m}-01 ~ ${last}`],[],['사번','성명',...ds.map(x=>x.day),'서명'],['','요일',...ds.map(x=>x.dayName),'']];scheduleStaffList().forEach(s=>aoa.push([s.id,s.name,...ds.map(x=>attendanceCodeFor(s.name,x)),'']));aoa.push([],['근무코드'],[`* ${c.attendanceCodeHolidayDay} : ${c.attendanceLegendHolidayDay}`,`* ${c.attendanceCodeSaturdaySpecial} : ${c.attendanceLegendSaturdaySpecial}`,`* ${c.attendanceCodeWeekendDay} : ${c.attendanceLegendWeekendDay}`],[`* ${c.attendanceCodeWeekdayNight} : ${c.attendanceLegendWeekdayNight}`,`* ${c.attendanceCodeHolidayNight} : ${c.attendanceLegendHolidayNight}`,`* ${c.attendanceCodeWeekendNight} : ${c.attendanceLegendWeekendNight}`]);if(c.attendanceNoteEnabled&&String(c.attendanceNote||'').trim())aoa.push([],['하단 멘트',c.attendanceNote]);aoa.push([],['부팀장 (서명)',state.settings.approvers.deputy,'기사장 (서명)',state.settings.approvers.chief,'과장 (서명)',state.settings.approvers.manager]);const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,aoaSheet(aoa,[12,28,...ds.map(()=>4),24]),'당직근태보고서');addChangeSheet(wb);addReplacementSheet(wb);writeWorkbook(wb,`당직근태보고서_${m}.xlsx`)}
function exportHistory(){if(!state.schedule)return;const wb=XLSX.utils.book_new();addReplacementSheet(wb);addChangeSheet(wb);writeWorkbook(wb,`대체변경이력_${state.settings.startDate}_${state.settings.endDate}.xlsx`)}

async function importWorkbook(file,kind){
  try{const data=await file.arrayBuffer(),wb=XLSX.read(data,{type:'array',cellDates:true});const ws=wb.Sheets[wb.SheetNames[0]],rows=XLSX.utils.sheet_to_json(ws,{header:1,raw:true,defval:''});if(kind==='basic')await importBasicRows(rows);else importChangeRows(rows);render()}catch(e){console.error(e);toast(`파일을 읽지 못했습니다: ${e.message}`)}
}
async function importBasicRows(rows){
  const ok=await confirmBox('기본정보 불러오기','현재 기본정보의 기간·조 편성·직원·휴일·계약정보가 선택한 파일 내용으로 바뀝니다. 먼저 JSON 백업을 권장합니다.','불러오기');if(!ok)return;
  const value=(r,c)=>rows[r]?.[c]??'',col=c=>rows.slice(1).map(r=>String(r[c]??'').trim()).filter(Boolean);
  const mapped={'열외조':1,'나이트조':2,'미생물조':3,'미생물(나이트)조':4,'응급파트조':5,'채혈실조':6,'검체이송조':7,'근무배제조':8,'휴직조':9,'휴일파트조':11,'병동채혈조':14,'혈액은행근무자':26,'응급검사실근무자':27};
  Object.entries(mapped).forEach(([k,c])=>state.groups[k]=col(c));state.groups['일요일대체_혈액은행']=rows.slice(1,10).map(r=>String(r[12]??'').trim()).filter(Boolean);state.groups['일요일대체_응급검사실']=rows.slice(11,21).map(r=>String(r[12]??'').trim()).filter(Boolean);
  const start=excelDate(value(1,0)),end=excelDate(value(3,0));if(start)state.settings.startDate=start;if(end)state.settings.endDate=end;
  const prevDutyStart={};(state.staff||[]).forEach(s=>{if(s.name&&s.dutyStart)prevDutyStart[s.name]=s.dutyStart});
  const importedStaff=[];for(let r=1;r<rows.length;r++){const id=String(value(r,20)||'').trim(),name=String(value(r,21)||'').trim();if(name)importedStaff.push({id,name,dutyStart:prevDutyStart[name]||'',contractEnd:'',active:true})}
  const contracts={};for(let r=1;r<rows.length;r++){const name=String(value(r,23)||'').trim(),date=excelDate(value(r,24));if(name)contracts[name]=date}
  if(importedStaff.length)state.staff=importedStaff.map(s=>({...s,contractEnd:contracts[s.name]||''}));
  const allGroupNames=new Set(Object.values(state.groups).flat());for(const name of allGroupNames)if(!state.staff.some(s=>s.name===name))state.staff.push({id:'',name,dutyStart:prevDutyStart[name]||'',contractEnd:contracts[name]||'',active:true});
  state.holidays=col(18).map(excelDate).filter(Boolean).sort();GROUP_META.forEach(g=>state.offsets[g.key]=0);state.settings.round=0;clearGenerated('기본정보 파일 불러오기');audit('기본정보 불러오기',`${state.staff.length}명, 휴일 ${state.holidays.length}일`);saveState('기본정보를 불러왔습니다.')
}
function importChangeRows(rows){const header=(rows[0]||[]).map(x=>String(x).trim()),idx=(...names)=>header.findIndex(h=>names.includes(h));const di=idx('Date','근무일','날짜'),du=idx('근무형태'),ex=idx('근무제외 근무자','근무를 제외할 근무자','제외할 근무자'),inc=idx('근무할 근무자','포함할 근무자');let count=0;for(let r=1;r<rows.length;r++){const date=excelDate(rows[r]?.[di]);const duty=String(rows[r]?.[du]??'').trim(),exclude=ex>=0?String(rows[r]?.[ex]??'').trim():'',include=inc>=0?String(rows[r]?.[inc]??'').trim():'';if(!date||(!duty&&!exclude&&!include))continue;state.changes.push({id:uid('C'),date,duty,exclude,include,reason:'파일 불러오기',applied:true,createdAt:isoDate(new Date())});count++}reapplyChangesToSchedule();audit('변경요청 불러오기',`${count}건 추가·기존 편성에 재반영`);saveState(`${count}건의 변경요청을 추가하고 기존 편성에 반영했습니다.`)}

function exportBackup(){const data={...state,schedule:null},payload={app:'KUMC 근무표 통합관리',version:APP_VERSION,exportedAt:new Date().toISOString(),data};downloadBlob(new Blob([JSON.stringify(payload,null,2)],{type:'application/json;charset=utf-8'}),`근무표_백업_${isoDate(new Date())}.json`);toast('백업 파일을 저장했습니다.')}
async function importBackup(file){try{const obj=JSON.parse(await file.text());const data=obj.data||obj;if(!data.staff||!data.groups)throw new Error('근무표 백업 형식이 아닙니다.');const ok=await confirmBox('백업 불러오기','현재 데이터 전체가 백업 파일 내용으로 바뀝니다.','복원');if(!ok)return;state=normalizeScheduleVersions(data);state.ui=state.ui||{view:'dashboard'};state.rules=migratedRules(state.rules||{});audit('백업 복원',file.name);saveState('백업을 복원했습니다.');render()}catch(e){toast(`백업을 읽지 못했습니다: ${e.message}`)}}

function swapStaff(index,delta){const j=index+delta;if(index<0||j<0||j>=state.staff.length)return;[state.staff[index],state.staff[j]]=[state.staff[j],state.staff[index]];clearGenerated('직원 표시순서 변경');saveState();render()}
function renameStaff(index,newName,input){const s=state.staff[index],old=s?.name;newName=String(newName).trim();if(!s||!newName){toast('이름을 입력하세요.');if(input)input.value=old||'';return}if(state.staff.some((x,i)=>i!==index&&x.name===newName)){toast('같은 이름이 이미 등록되어 있습니다.');if(input)input.value=old;return}if(old!==newName){s.name=newName;Object.keys(state.groups).forEach(k=>state.groups[k]=state.groups[k].map(n=>n===old?newName:n));state.changes.forEach(c=>{if(c.exclude===old)c.exclude=newName;if(c.include===old)c.include=newName});const next={};Object.entries(state.attendanceEdits||{}).forEach(([k,v])=>next[k.startsWith(old+'|')?newName+k.slice(old.length):k]=v);state.attendanceEdits=next;clearGenerated('직원 이름 변경');audit('직원 수정',`${old} → ${newName}`)}}
function mutateEffective(key,baseIndex,delta){const base=state.groups[key]||[],name=base[baseIndex],eff=effectiveGroup(key),i=eff.indexOf(name),j=i+delta;if(i<0||j<0||j>=eff.length)return;[eff[i],eff[j]]=[eff[j],eff[i]];state.groups[key]=rotate(eff,-(state.offsets[key]||0));clearGenerated(`${key} 순서 변경`);audit('조 순서 변경',`${key}: ${name} ${delta<0?'위':'아래'}로 이동`);saveState();render()}
function reorderEffective(key,fromBaseIndex,toBaseIndex,position='before'){const base=state.groups[key]||[],source=base[fromBaseIndex],target=base[toBaseIndex];if(!source||!target||source===target)return;const eff=effectiveGroup(key),from=eff.indexOf(source);if(from<0)return;eff.splice(from,1);const targetNow=eff.indexOf(target),insertAt=Math.max(0,targetNow+(position==='after'?1:0));eff.splice(insertAt,0,source);state.groups[key]=rotate(eff,-(state.offsets[key]||0));clearGenerated(`${key} 드래그 순서 변경`);audit('조 순서 변경',`${key}: ${source} 이동`);saveState();render()}
function openNightPairEditor(){
  const list=effectiveGroup('나이트조'),assigned=new Set(list),teams=[];
  for(let i=0;i<list.length;i+=2)teams.push(list.slice(i,i+2));
  const idlePeople=activeNames().filter(n=>!assigned.has(n));
  const chip=name=>`<div class="night-person" draggable="true" data-person="${esc(name)}"><span class="np-badge"></span><span class="np-name" title="${esc(name)}">${esc(name)}</span><button type="button" class="np-out" data-person-out title="미배정으로 보내기">×</button></div>`;
  const cardHtml=(members,i)=>`<div class="night-pair-card" draggable="true"><div class="night-pair-head"><small>${i+1}조</small><button type="button" class="np-team-del" data-team-del title="이 조 삭제">조 삭제</button></div><div class="night-pair-slot" data-slot>${members.map(chip).join('')}</div></div>`;
  const host=document.getElementById('modal');host.hidden=false;host.onclick=null;
  host.innerHTML=`<div class="modal night-pair-modal"><h2>나이트조 편성 변경</h2><div class="notice">이름을 끌어 다른 조로 옮기고, 조 카드의 제목 줄(빈 곳)을 끌면 조 전체가 이동합니다. <strong>＋ 조 추가</strong>로 조를 늘리고 <strong>조 삭제</strong>로 조를 없앨 수 있습니다. 한 조는 2명(N1·N2)이 기본이며, 미배정 칸으로 옮긴 사람은 나이트조에서 빠집니다.</div><div class="night-pair-bar"><button type="button" class="btn small" data-night-add-team>＋ 조 추가</button><span class="night-pair-status" data-night-status></span></div><div class="night-pair-board" data-night-board>${teams.map(cardHtml).join('')}</div><div class="night-pool-wrap"><div class="night-pool-head"><strong>미배정 인원</strong><small>여기로 끌어 놓으면 나이트조에서 제외됩니다</small></div><div class="night-pool" data-slot data-pool>${idlePeople.map(chip).join('')}</div></div><div class="modal-actions"><button type="button" class="btn" data-night-cancel>취소</button><button type="button" class="btn primary" data-night-save>저장</button></div></div>`;
  const root=host.querySelector('.night-pair-modal'),board=root.querySelector('[data-night-board]'),pool=root.querySelector('[data-pool]'),statusEl=root.querySelector('[data-night-status]');
  let dragEl=null,dragKind=null,position='before';
  const clearMarks=()=>root.querySelectorAll('.drop-before,.drop-after,.drop-into').forEach(x=>x.classList.remove('drop-before','drop-after','drop-into'));
  const slotOf=target=>target.closest('[data-slot]')||target.closest('.night-pair-card')?.querySelector('[data-slot]')||null;
  const makeCard=()=>{const d=document.createElement('div');d.className='night-pair-card';d.draggable=true;d.innerHTML=`<div class="night-pair-head"><small></small><button type="button" class="np-team-del" data-team-del title="이 조 삭제">조 삭제</button></div><div class="night-pair-slot" data-slot></div>`;return d};
  function refresh(){
    const cards=[...board.querySelectorAll('.night-pair-card')];let total=0,bad=0;
    cards.forEach((c,i)=>{const people=[...c.querySelectorAll('.night-person')];total+=people.length;if(people.length!==2)bad++;c.classList.toggle('warn',people.length!==2);c.querySelector('small').textContent=`${i+1}조 · ${people.length}명`;people.forEach((p,k)=>{p.querySelector('.np-badge').textContent=k===0?'N1':k===1?'N2':'+'})});
    pool.querySelectorAll('.np-badge').forEach(b=>b.textContent='');
    const idle=pool.querySelectorAll('.night-person').length;
    statusEl.textContent=`${cards.length}개 조 · 배정 ${total}명 · 미배정 ${idle}명${bad?` · 2명이 아닌 조 ${bad}개`:''}`;
    statusEl.classList.toggle('bad',bad>0);
  }
  root.addEventListener('dragstart',e=>{
    const person=e.target.closest('.night-person');
    if(person){dragEl=person;dragKind='person'}
    else{const card=e.target.closest('.night-pair-card');if(!card)return;dragEl=card;dragKind='team'}
    dragEl.classList.add('dragging');
    if(e.dataTransfer){e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',dragKind)}
  });
  root.addEventListener('dragover',e=>{
    if(!dragEl)return;
    if(dragKind==='person'){
      const slot=slotOf(e.target);if(!slot)return;e.preventDefault();clearMarks();
      const over=e.target.closest('.night-person');
      if(over&&over!==dragEl){const r=over.getBoundingClientRect();position=slot.hasAttribute('data-pool')?(e.clientX<r.left+r.width/2?'before':'after'):(e.clientY<r.top+r.height/2?'before':'after');over.classList.add(position==='before'?'drop-before':'drop-after')}
      else slot.classList.add('drop-into');
    }else{
      const target=e.target.closest('.night-pair-card');if(!target||target===dragEl)return;e.preventDefault();clearMarks();
      const r=target.getBoundingClientRect();position=e.clientX<r.left+r.width/2?'before':'after';target.classList.add(position==='before'?'drop-before':'drop-after');
    }
  });
  root.addEventListener('drop',e=>{
    if(!dragEl)return;
    if(dragKind==='person'){
      const slot=slotOf(e.target);if(!slot){clearMarks();return}e.preventDefault();
      const over=e.target.closest('.night-person');
      if(over&&over!==dragEl)over.parentNode.insertBefore(dragEl,position==='before'?over:over.nextSibling);
      else slot.appendChild(dragEl);
    }else{
      const target=e.target.closest('.night-pair-card');if(!target||target===dragEl){clearMarks();return}e.preventDefault();
      board.insertBefore(dragEl,position==='before'?target:target.nextSibling);
    }
    clearMarks();refresh();
  });
  root.addEventListener('dragend',()=>{if(dragEl)dragEl.classList.remove('dragging');dragEl=null;dragKind=null;clearMarks()});
  root.addEventListener('click',e=>{
    const del=e.target.closest('[data-team-del]');
    if(del){const card=del.closest('.night-pair-card');card.querySelectorAll('.night-person').forEach(p=>pool.appendChild(p));card.remove();refresh();return}
    const out=e.target.closest('[data-person-out]');
    if(out){pool.appendChild(out.closest('.night-person'));refresh();return}
    if(e.target.closest('[data-night-add-team]')){const card=makeCard();board.appendChild(card);refresh();card.scrollIntoView({block:'nearest',inline:'nearest'});return}
    if(e.target.closest('[data-night-cancel]')){host.hidden=true;return}
    if(!e.target.closest('[data-night-save]'))return;
    const cards=[...board.querySelectorAll('.night-pair-card')],names=[];let bad=0,used=0;
    cards.forEach(c=>{const ps=[...c.querySelectorAll('.night-person')].map(p=>p.dataset.person);if(!ps.length)return;used++;if(ps.length!==2)bad++;names.push(...ps)});
    state.groups['나이트조']=names;state.offsets['나이트조']=0;host.hidden=true;
    clearGenerated('나이트조 편성 변경');audit('나이트조 변경',`${used}개 조 · ${names.length}명 저장`);
    saveState(bad?`저장했습니다. 2명이 아닌 조가 ${bad}개 있어 근무표 생성 시 앞에서부터 2명씩 다시 묶입니다.`:`나이트조 ${used}개 조(${names.length}명)를 저장했습니다.`);
    render();
  });
  refresh();
}
function focusLastChangeRow(){
  setTimeout(()=>{
    const rows=main.querySelectorAll('tr[data-change-row]'),row=rows[rows.length-1];if(!row)return;
    const wrap=row.closest('.table-wrap');if(wrap)wrap.scrollTop=wrap.scrollHeight;
    row.scrollIntoView({behavior:'smooth',block:'center'});
    row.classList.add('row-flash');setTimeout(()=>row.classList.remove('row-flash'),1800);
    const first=row.querySelector('input[type="date"]');if(first)first.focus({preventScroll:true});
  },0);
}
function refreshChangeValidationRows(){
  const trs=main.querySelectorAll('tr[data-change-row]');
  trs.forEach(tr=>{
    const idx=Number(tr.dataset.changeRow),c=state.changes[idx];if(!c)return;
    const isAdd=Boolean(c.isAdd);
    const sel=tr.querySelector('[data-change-field="dutyExclude"]');
    if(sel){
      sel.innerHTML=buildDutyExcludeOptionsHtml(c.date,c.duty,c.exclude,idx,isAdd);
      const expectedVal=isAdd?(c.duty?`${c.duty}|`:''):((c.duty&&c.duty!=='D')?`${c.duty}|${c.exclude||''}`:'');
      if([...sel.options].some(o=>o.value===expectedVal))sel.value=expectedVal;
      else sel.value='';
    }
    const incInput=tr.querySelector('input[data-change-field="include"]');
    if(incInput){
      const rawInc=String(c.include||'').trim();
      incInput.classList.toggle('invalid-person',Boolean(rawInc&&!isValidStaffName(rawInc)));
    }
    const v=c.applied?evaluateChangeRow(c):{hasError:false,allErrors:[]};
    const numTd=tr.querySelector('[data-change-num]'),statusTd=tr.querySelector('[data-change-status]');
    if(numTd){
      numTd.classList.toggle('change-num-error',v.hasError);
      numTd.title=v.hasError?`변경 점검 필요: ${v.allErrors.join(' / ')}`:'정상';
    }
    if(statusTd)statusTd.innerHTML=formatChangeValidationHtml(c);
  });
}
function updateChange(index,field,value){
  const target=state.changes[index];if(!target)return;
  if(field==='date'&&value&&String(value)<todayKey()){toast('지난 날짜로는 근무변경을 등록할 수 없습니다');render();return}
  if(field==='dutyExclude'){
    const [du='',ex='']=String(value??'').split('|');
    target.duty=du;
    target.exclude=target.isAdd?'':ex;
  }else if(field==='isAdd'){
    target.isAdd=!!value;
    if(target.isAdd)target.exclude='';
    else{target.duty='';target.exclude='';}
  }else if(field==='date'){
    const newDate=String(value??'');
    if(target.date!==newDate){
      target.date=newDate;
      if(!target.isAdd){target.duty='';target.exclude='';}
    }
  }else if(field==='include'){
    target.include=String(value??'').trim();
  }else{
    target[field]=(field==='applied'||field==='preChange')?!!value:String(value??'');
  }

  reapplyChangesToSchedule();
  refreshChangeValidationRows();

  const v=target.applied?evaluateChangeRow(target):null;
  if(v&&v.hasError){
    saveState();
    toast(`⚠️ [${target.include||'이름확인'}] 변경 점검: ${v.allErrors.join(' / ')}`);
  }else{
    saveState('근무 변경을 기존 편성에 반영했습니다.');
  }
}

async function quickChange(cell){
  const date=cell.dataset.date,name=cell.dataset.name,rawDuty=cell.dataset.duty||'';
  const duty=(rawDuty&&rawDuty!=='D')?rawDuty:'';
  const defaultAdd=!duty;
  const host=document.getElementById('modal');host.hidden=false;
  host.innerHTML=`<form class="modal" id="quickChangeForm"><h2>근무 변경 입력</h2><div style="margin-bottom:10px"><label><input type="checkbox" name="isAdd" ${defaultAdd?'checked':''}> <strong>추가</strong> (제외근무자 없이 모든 근무형태에서 선택하여 신규 배정)</label></div><div class="grid two"><div class="field"><label>근무일</label><input class="input" name="date" min="${todayKey()}" type="date" value="${date}" required></div><div class="field"><label>근무형태 / 제외근무자</label><select name="dutyExclude">${buildDutyExcludeOptionsHtml(date,duty,duty?name:'',state.changes.length,defaultAdd)}</select></div><div class="field" style="grid-column:span 2"><label>새 근무자 (드롭다운 ▼ 선택 또는 이름 직접 타이핑)</label>${renderPersonComboHtml(defaultAdd?name:'','name="include"','새 근무자 이름 입력 또는 ▼ 선택')}</div></div><div class="field" style="margin-top:12px"><label>변경 사유</label><input class="input" name="reason" placeholder="휴가, 교대, 휴일 추가근무 등"></div><div style="margin-top:10px"><label><input type="checkbox" name="preChange"> 사전변경 (배포 전 변경으로 기록)</label></div><div class="modal-actions"><button class="btn" type="button" data-modal-close>취소</button><button class="btn primary" type="submit">변경 반영</button></div></form>`;
  const dateInput=host.querySelector('input[name="date"]'),deSelect=host.querySelector('select[name="dutyExclude"]'),addChk=host.querySelector('input[name="isAdd"]');
  const refreshModalOptions=()=>{
    deSelect.innerHTML=buildDutyExcludeOptionsHtml(dateInput.value,'','',state.changes.length,addChk.checked);
    deSelect.value='';
  };
  dateInput.addEventListener('change',refreshModalOptions);
  addChk.addEventListener('change',refreshModalOptions);
  host.querySelector('[data-modal-close]').onclick=()=>host.hidden=true;
  host.querySelector('form').onsubmit=e=>{
    e.preventDefault();
    const f=new FormData(e.target);
    const isAdd=f.get('isAdd')==='on';
    const [du='',ex='']=String(f.get('dutyExclude')||'').split('|');
    const incName=String(f.get('include')||'').trim();
    if(String(f.get('date')||'')<todayKey()){toast('지난 날짜로는 근무변경을 등록할 수 없습니다');return}
    const newItem={id:uid('C'),date:f.get('date'),duty:du,exclude:isAdd?'':ex,include:incName,reason:f.get('reason'),isAdd,applied:true,preChange:f.get('preChange')==='on',createdAt:isoDate(new Date())};
    state.changes.push(newItem);
    sortChangesList();
    host.hidden=true;
    audit('근무 변경',`${newItem.date} ${newItem.duty} ${newItem.exclude||'(추가)'} → ${newItem.include}`);
    reapplyChangesToSchedule();
    const v=evaluateChangeRow(newItem);
    if(v&&v.hasError){
      saveState();
      toast(`⚠️ [${newItem.include||'이름확인'}] 변경 점검: ${v.allErrors.join(' / ')}`);
    }else{
      saveState('근무 변경을 기존 편성에 반영했습니다.');
    }
    render();
  }
}
function bindPersonComboEvents(){
  if(bindPersonComboEvents.bound)return;
  bindPersonComboEvents.bound=true;

  document.addEventListener('click',e=>{
    const navBtn=e.target.closest('[data-view],[data-view-link]');
    if(navBtn){
      const targetView=navBtn.dataset.view||navBtn.dataset.viewLink;
      if(targetView==='changes'){
        sortChangesList();
      }
    }
  },true);

  const closeAllMenus=(exceptMenu=null)=>{
    document.querySelectorAll('[data-person-combo-menu]').forEach(m=>{
      if(m!==exceptMenu)m.hidden=true;
    });
  };
  const positionMenu=(combo,menu)=>{
    const rect=combo.getBoundingClientRect();
    const spaceBelow=window.innerHeight-rect.bottom;
    const menuH=228;
    if(spaceBelow<menuH&&rect.top>menuH){
      menu.style.top=Math.max(8,rect.top-menuH-4)+'px';
    }else{
      menu.style.top=(rect.bottom+4)+'px';
    }
    menu.style.left=Math.min(window.innerWidth-184,Math.max(8,rect.left))+'px';
  };
  const highlightMatch=(text,q)=>{
    if(!q)return esc(text);
    const idx=text.indexOf(q);
    if(idx===-1)return esc(text);
    return esc(text.slice(0,idx))+`<mark class="combo-hl">${esc(text.slice(idx,idx+q.length))}</mark>`+esc(text.slice(idx+q.length));
  };
  const populateMenu=(combo,filterText='')=>{
    const menu=combo.querySelector('[data-person-combo-menu]');
    const input=combo.querySelector('input');
    if(!menu||!input)return;
    const q=String(filterText||'').trim();
    const allStaff=(state.staff||[]).filter(s=>s.active!==false);
    const filtered=q?allStaff.filter(s=>s.name.includes(q)||String(s.id||'').includes(q)):allStaff;
    const cur=String(input.value||'').trim();
    let html=`<li class="clear-item" data-combo-val=""><span>✕ 선택 해제 (비우기)</span></li>`;
    if(filtered.length){
      html+=filtered.map((s,idx)=>`<li class="${s.name===cur?'active':''} ${q&&idx===0?'kb-focus':''}" data-combo-val="${esc(s.name)}"><span>${s.name===cur?'✔ ':''}${highlightMatch(s.name,q)}</span><span class="combo-sub">${esc(s.id||'')}</span></li>`).join('');
    }else{
      html+=`<li class="empty-item">"${esc(q)}" 일치 직원 없음 (엔터 시 그대로 입력)</li>`;
    }
    menu.innerHTML=html;
    positionMenu(combo,menu);
    menu.hidden=false;
  };
  // 스크롤 시 열려있는 드롭다운 닫기 (밀림 방지)
  window.addEventListener('scroll',e=>{
    if(e.target&&e.target.closest&&e.target.closest('[data-person-combo-menu]'))return;
    closeAllMenus();
  },true);

  document.addEventListener('click',e=>{
    const toggleBtn=e.target.closest('[data-person-combo-toggle]');
    if(toggleBtn){
      e.preventDefault();
      const combo=toggleBtn.closest('[data-person-combo]');
      const menu=combo?.querySelector('[data-person-combo-menu]');
      if(!combo||!menu)return;
      if(menu.hidden){
        closeAllMenus(menu);
        populateMenu(combo,'');
        combo.querySelector('input')?.focus();
      }else{
        menu.hidden=true;
      }
      return;
    }
    const item=e.target.closest('[data-combo-val]');
    if(item){
      const combo=item.closest('[data-person-combo]');
      const input=combo?.querySelector('input');
      const menu=combo?.querySelector('[data-person-combo-menu]');
      if(input){
        input.value=item.dataset.comboVal||'';
        input.dispatchEvent(new Event('change',{bubbles:true}));
      }
      if(menu)menu.hidden=true;
      return;
    }
    const insideCombo=e.target.closest('[data-person-combo]');
    if(!insideCombo)closeAllMenus();
  });
  document.addEventListener('input',e=>{
    const input=e.target;
    const combo=input.closest?.('[data-person-combo]');
    if(!combo)return;
    populateMenu(combo,input.value);
  });
  document.addEventListener('keydown',e=>{
    const input=e.target;
    const combo=input.closest?.('[data-person-combo]');
    if(!combo)return;
    const menu=combo.querySelector('[data-person-combo-menu]');
    if(!menu)return;
    const items=[...menu.querySelectorAll('li[data-combo-val]')];
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){
      if(menu.hidden){
        populateMenu(combo,input.value);
        return;
      }
      if(!items.length)return;
      e.preventDefault();
      let curIdx=items.findIndex(li=>li.classList.contains('kb-focus'));
      items.forEach(li=>li.classList.remove('kb-focus'));
      if(e.key==='ArrowDown')curIdx=(curIdx+1)%items.length;
      else curIdx=(curIdx-1+items.length)%items.length;
      items[curIdx].classList.add('kb-focus');
      items[curIdx].scrollIntoView({block:'nearest'});
    }else if(e.key==='Escape'){
      menu.hidden=true;
    }else if(e.key==='Enter'){
      if(!menu.hidden){
        e.preventDefault();
        const focused=menu.querySelector('li.kb-focus[data-combo-val]');
        if(focused){
          input.value=focused.dataset.comboVal||'';
        }
        menu.hidden=true;
        input.dispatchEvent(new Event('change',{bubbles:true}));
        input.blur();
      }else if(input.matches('[data-change-field="include"]')){
        e.preventDefault();
        input.blur();
      }
    }
  });
}

function bindView(){bindPersonComboEvents();if(bindView.bound)return;bindView.bound=true;
  document.addEventListener('click',async e=>{
    const view=e.target.closest('[data-view]');if(view){navigate(view.dataset.view);return}
    const link=e.target.closest('[data-view-link]');if(link){navigate(link.dataset.viewLink);return}
    const btn=e.target.closest('[data-action]');if(!btn)return;const action=btn.dataset.action;
    if(action==='schedule-version-select'){activateScheduleVersion(btn.dataset.versionId);return}
    if(action==='app-announce'){appAnnounce();return}
    if(action==='schedule-version-delete'){const record=(state.scheduleVersions||[]).find(v=>v.id===btn.dataset.versionId);if(!record)return;if(await confirmBox('근무버전 삭제',`${scheduleVersionDate(record.startDate)} ~ ${scheduleVersionDate(record.endDate)} 근무버전을 삭제합니다. 삭제 후에는 복구할 수 없습니다.`,'삭제')){removeScheduleVersion(record.id);saveState('근무버전을 삭제했습니다.');render()}return}
    if(action==='generate'){if(generateSchedule()){state.ui.view='schedule';render()}return}
    if(action==='night-pair-edit'){openNightPairEditor();return}
    if(action==='advance-rotation'){advanceRotation(1);return}if(action==='rotation-undo'){if(state.settings.round>0)advanceRotation(-1);else toast('첫 순번입니다.');return}
    if(action==='export-backup'){exportBackup();return}if(action==='export-schedule'){exportSchedule();return}if(action==='export-approval'){exportApproval();return}if(action==='export-design-excel'){withPublished(exportDesignApprovalExcel);return}if(action==='reset-published'){if(!confirm('현재 조편성 순서와 휴가를 발표 기준으로 다시 저장할까요? (결재문서의 병동채혈이 바뀝니다)'))return;const vid=state.schedule?.versionId||'v';if(state.publishedSnapshot)delete state.publishedSnapshot[vid];publishedSnap(true);render();return}if(action==='export-attendance'){exportAttendance();return}if(action==='export-history'){exportHistory();return}if(action==='print'){window.print();return}
    if(action==='rules-reset'){if(await confirmBox('편성 로직 기본값 복원','편성 로직과 문서 표시 설정을 초기 기본값으로 되돌립니다.','복원')){state.rules=structuredClone(DEFAULT_RULES);clearGenerated('편성 로직 기본값 복원');saveState();render()}return}
    if(action==='roster-sync'){btn.disabled=true;try{const m=await syncRosterIfChanged(true);toast(m||'직원명단을 앱과 맞췄습니다 (새로 만들 계정 없음)')}catch(e){toast('앱 반영 실패: '+e.message)}finally{btn.disabled=false}return}
    if(action==='staff-add'){state.staff.push({id:'',name:`신규직원${state.staff.length+1}`,dutyStart:'',contractEnd:'',active:true});sortStaffList();clearGenerated('직원 추가');saveState();render();return}
    const sr=btn.closest('[data-staff-row]');if(sr){const i=Number(sr.dataset.staffRow);if(action==='staff-up')swapStaff(i,-1);if(action==='staff-down')swapStaff(i,1);if(action==='staff-delete'){const s=state.staff[i];if(await confirmBox('직원 삭제',`${esc(s.name)} 직원을 명단과 모든 조에서 삭제합니다.`,'삭제')){state.staff.splice(i,1);Object.keys(state.groups).forEach(k=>state.groups[k]=state.groups[k].filter(n=>n!==s.name));state.changes=state.changes.filter(c=>c.exclude!==s.name&&c.include!==s.name);clearGenerated('직원 삭제');audit('직원 삭제',s.name);saveState();render()}}return}
    if(action==='trainee-add'){
      const g=k=>document.querySelector(`[data-trainee-new="${k}"]`)?.value||'';const name=g('name'),start=g('start'),official=g('official');
      if(!name)return toast('교육생 이름을 선택하세요.');if(!start)return toast('교육 시작일을 넣으세요.');if(official&&official<=start)return toast('정식 시작일은 교육 시작일보다 뒤여야 합니다.');
      state.wardTrainees=state.wardTrainees||[];if(state.wardTrainees.some(t=>t.name===name))return toast('이미 등록된 교육생입니다.');
      state.wardTrainees.push({id:'tr'+Date.now(),name,start,official});audit('병동채혈 교육생',`${name} 교육 ${start}~${official||'미정'} 등록`);traineeChanged('교육생을 등록했습니다.');return}
    if(action==='trainee-del'){const i=Number(btn.dataset.i),t=(state.wardTrainees||[])[i];if(!t)return;if(!await confirmBox('교육생 삭제',`${t.name} 님을 교육생 목록에서 뺍니다.\n교육 추가 인원·1번 지정이 없어지고 원래 조 순서로 돌아갑니다.`,'삭제'))return;state.wardTrainees.splice(i,1);audit('병동채혈 교육생',`${t.name} 삭제`);traineeChanged('교육생을 삭제했습니다.');return}
    if(action==='trainee-bake'){const i=Number(btn.dataset.i),t=(state.wardTrainees||[])[i];if(!t)return;
      if(!await confirmBox('조 순서에 넣기',`${t.name} 님을 병동채혈조 순서 1번으로 고정하고 교육생 목록에서 뺍니다.\n\n· 지금 열린 근무표 기간 전체(정식 시작일 전 날짜 포함)에 1번으로 적용됩니다.\n· 보통 다음 분기 근무표를 만들기 전에 누르세요.`,'조 순서에 넣기'))return;
      const eff=effectiveGroup('병동채혈조').filter(n=>n!==t.name);state.groups['병동채혈조']=[t.name,...eff];state.offsets['병동채혈조']=0;state.wardTrainees.splice(i,1);
      audit('병동채혈 교육생',`${t.name} 병동채혈조 1번으로 고정`);traineeChanged('병동채혈조 순서에 넣었습니다.');return}
    if(action==='group-add'){const key=btn.dataset.group,sel=document.querySelector(`[data-new-group="${CSS.escape(key)}"]`),name=sel?.value;if(!name)return toast('추가할 이름을 선택하세요.');if(state.groups[key].includes(name))return toast('이미 이 조에 등록된 이름입니다.');state.groups[key].push(name);clearGenerated(`${key} 구성 변경`);audit('조 편성',`${key}에 ${name} 추가`);saveState();render();return}
    if(action==='group-offset'){const key=btn.dataset.group,meta=GROUP_META.find(g=>g.key===key),len=state.groups[key].length;if(len)state.offsets[key]=((state.offsets[key]||0)+meta.step)%len;clearGenerated(`${key} 시작 순번 변경`);audit('조 순번',`${key} 다음 순번`);saveState();render();return}
    const gr=btn.closest('[data-group][data-index]');if(gr){const key=gr.dataset.group,i=Number(gr.dataset.index);if(action==='group-remove'){const name=state.groups[key][i];if(await confirmBox('조원 삭제',`${name} 님을 ${key}에서 삭제합니다.`,'삭제')){state.groups[key].splice(i,1);state.offsets[key]=0;clearGenerated(`${key} 구성 변경`);audit('조 편성',`${key}에서 ${name} 제거`);saveState();render()}}return}
    if(action==='holiday-add'){const next=state.settings.startDate||isoDate(new Date());state.holidays.push(next);state.holidays=[...new Set(state.holidays)].sort();clearGenerated('휴일 추가');saveState();render();return}
    const hr=btn.closest('[data-holiday-row]');if(hr&&action==='holiday-delete'){state.holidays.splice(Number(hr.dataset.holidayRow),1);clearGenerated('휴일 삭제');saveState();render();return}
    if(action==='change-add'){state.changes.push({id:uid('C'),date:'',duty:'',exclude:'',include:'',reason:'',isAdd:false,applied:true,preChange:false,createdAt:isoDate(new Date())});state.ui.view='changes';saveState();render();focusLastChangeRow();return}
    const cr=btn.closest('[data-change-row]');if(cr&&action==='change-delete'){state.changes.splice(Number(cr.dataset.changeRow),1);reapplyChangesToSchedule();audit('근무 변경 삭제','기존 편성에 남은 변경을 다시 반영');saveState('변경을 삭제하고 기존 편성을 갱신했습니다.');render();return}
  });
  document.addEventListener('change',e=>{
    const t=e.target;
    if(t.matches('[data-setting]')){state.settings[t.dataset.setting]=t.value;clearGenerated('작성 설정 변경');saveState();return}
    if(t.matches('[data-approver]')){state.settings.approvers[t.dataset.approver]=t.value;saveState();return}
    if(t.matches('[data-ui]')){state.ui[t.dataset.ui]=t.value;saveState();render();return}
    if(t.matches('[data-rule]')){const key=t.dataset.rule;state.rules=state.rules||structuredClone(DEFAULT_RULES);if(t.type==='checkbox')state.rules[key]=t.checked;else if(t.type==='number')state.rules[key]=Math.max(Number(t.min)||0,Math.min(Number(t.max)||999,Number(t.value)||0));else state.rules[key]=String(t.value??'');const schedulingKeys=new Set(['nightNextDayOff','weekendConflictCheck','excludeMicroSaturday','excludeMicroSunday','excludeEmergencySaturday','excludeEmergencySunday','enableNightGroup','enableExceptionGroup','enableEmergencyPartGroup','enablePhlebotomyRoomGroup','enableTransportGroup','enableMicroGroup','enableHolidayPartGroup','wardPhlebotomyMax','wardPhlebotomyMonThu','wardPhlebotomyTueWedFri']);if(schedulingKeys.has(key))clearGenerated('편성 로직 변경');audit('설정 변경',`${key} 변경`);saveState('설정을 저장했습니다.');render();return}
    if(t.matches('[data-staff-field]')){const row=t.closest('[data-staff-row]'),i=Number(row.dataset.staffRow),f=t.dataset.staffField;if(f==='name')renameStaff(i,t.value,t);else if(f==='part'){state.staff[i].part=t.value.trim();saveState();return}else{state.staff[i][f]=f==='active'?t.value==='true':t.value;clearGenerated('직원 정보 변경')}saveState();render();return}
    if(t.matches('[data-trainee-field]')){const i=Number(t.closest('[data-trainee-row]').dataset.traineeRow),tr=(state.wardTrainees||[])[i],f=t.dataset.traineeField;if(!tr)return;const v=t.value;
      if(f==='start'&&!v){toast('교육 시작일은 비울 수 없습니다.');render();return}
      const nx={...tr,[f]:v};if(nx.official&&nx.official<=nx.start){toast('정식 시작일은 교육 시작일보다 뒤여야 합니다.');render();return}
      tr[f]=v;audit('병동채혈 교육생',`${tr.name} ${f==='start'?'교육 시작일':'정식 시작일'} ${v||'미정'}`);traineeChanged();return}
    if(t.matches('[data-holiday-index]')){const i=Number(t.dataset.holidayIndex);state.holidays[i]=t.value;state.holidays=[...new Set(state.holidays.filter(Boolean))].sort();clearGenerated('휴일 변경');saveState();render();return}
    if(t.matches('[data-change-field]')){const row=t.closest('[data-change-row]'),f=t.dataset.changeField;updateChange(Number(row.dataset.changeRow),f,t.type==='checkbox'?t.checked:t.value);return}
    if(t.matches('[data-import]')){const file=t.files?.[0];if(file)importWorkbook(file,t.dataset.import);t.value='';return}
    if(t.id==='backupFile'){const file=t.files?.[0];if(file)importBackup(file);t.value='';return}
  });
  document.addEventListener('input',e=>{const t=e.target;if(!t.matches?.('[data-attendance-edit]')||!state.schedule)return;state.schedule.attendanceEdits=state.schedule.attendanceEdits||{};const value=String(t.textContent||'').replace(/[\r\n]+/g,' ').slice(0,12);if(t.textContent!==value)t.textContent=value;state.schedule.attendanceEdits[attendanceEditKey(t.dataset.name,t.dataset.date)]=value;saveState()});
  document.addEventListener('keydown',e=>{if(e.target.matches?.('[data-attendance-edit]')&&e.key==='Enter'){e.preventDefault();e.target.blur()}});
  document.addEventListener('dblclick',e=>{const cell=e.target.closest('[data-duty-cell]');if(cell)quickChange(cell)});
  let groupDrag=null;const clearDropMarks=()=>document.querySelectorAll('.group-row.dragging,.group-row.drop-before,.group-row.drop-after').forEach(el=>el.classList.remove('dragging','drop-before','drop-after'));
  document.addEventListener('dragstart',e=>{const handle=e.target.closest('.drag-handle');if(!handle)return;groupDrag={key:handle.dataset.group,index:Number(handle.dataset.index)};handle.closest('.group-row')?.classList.add('dragging');if(e.dataTransfer){e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',`${groupDrag.key}|${groupDrag.index}`)}});
  document.addEventListener('dragover',e=>{const row=e.target.closest('.group-row');if(!row||!groupDrag||row.dataset.group!==groupDrag.key)return;e.preventDefault();document.querySelectorAll('.group-row.drop-before,.group-row.drop-after').forEach(el=>el.classList.remove('drop-before','drop-after'));const rect=row.getBoundingClientRect(),position=e.clientY<rect.top+rect.height/2?'before':'after';row.classList.add(position==='before'?'drop-before':'drop-after');row.dataset.dropPosition=position;if(e.dataTransfer)e.dataTransfer.dropEffect='move'});
  document.addEventListener('drop',e=>{const row=e.target.closest('.group-row');if(!row||!groupDrag||row.dataset.group!==groupDrag.key)return;e.preventDefault();const position=row.dataset.dropPosition||'before',toIndex=Number(row.dataset.index),drag=groupDrag;groupDrag=null;clearDropMarks();reorderEffective(drag.key,drag.index,toIndex,position)});
  document.addEventListener('dragend',()=>{groupDrag=null;clearDropMarks()});
  document.addEventListener('keydown',e=>{if(!e.altKey||!['ArrowUp','ArrowDown'].includes(e.key))return;const delta=e.key==='ArrowUp'?-1:1,row=e.target.closest('[data-staff-row],.group-row');if(!row)return;e.preventDefault();if(row.hasAttribute('data-staff-row'))swapStaff(Number(row.dataset.staffRow),delta);else mutateEffective(row.dataset.group,Number(row.dataset.index),delta)});
}


/* =====================================================================
 * v2.2.0 추가 기능: 휴가 등록 + 채혈 대체(순번상 다음 대기자) + 앱·서버 연동
 *  - 기존 기능은 변경하지 않고, 휴가는 근무 변경 적용 뒤에 평일 'D'를 비우는 방식으로 반영
 *  - 'D'가 비면 병동채혈 명단에서 빠지므로, 순번상 다음 대기자가 자동으로 채혈 인원에 들어옴
 * ===================================================================== */
const LEAVE_TYPES=['연차','오전반차','오후반차']; // 휴가 종류는 연차·반차(오전)·반차(오후)만
const LEAVE_TYPE_LABEL={오전반차:'반차(오전)',오후반차:'반차(오후)'};
const LEAVE_KEEP_DUTY=new Set(['오후반차','반차(오후)']); // 오전 근무(채혈) 가능 → D 유지
const SYNC_KEY='kumc-duty-sync-v1';
function leaveShort(t){return ({'연차':'연','오전반차':'오전','오후반차':'오후','공가':'공','병가':'병','경조':'경','기타':'휴'})[t]||'휴'}
function activeLeaves(){return (state.leaves||[]).filter(l=>l&&l.status!=='취소'&&l.name&&parseDate(l.start))}
function leaveEnd(l){return l.end&&l.end>=l.start?l.end:l.start}
let WARD_LEGACY=false;
// 신규 병동채혈 교육생: 교육 시작일 ~ 정식 시작일 전날은 정원 밖 추가 인원(+1), 정식 시작일부터 병동채혈 순서 1번
// (정식 시작일이 같은 날 여러 명이면 나중에 등록한 사람이 1번, 정식 시작일이 늦은 사람이 앞 번호)
function wardTrainees(){return (state.wardTrainees||[]).filter(t=>t&&t.name&&t.start)}
function wardTraineeOf(n){return wardTrainees().find(t=>t.name===n)}
function wardOrderFor(key){
  const base=effectiveGroup('병동채혈조'),tr=wardTrainees();if(!tr.length)return base;
  const names=new Set(tr.map(t=>t.name));
  const lead=tr.map((t,i)=>({t,i})).filter(z=>z.t.official&&key>=z.t.official).sort((a,b)=>b.t.official.localeCompare(a.t.official)||b.i-a.i).map(z=>z.t.name);
  return [...lead,...base.filter(n=>!names.has(n))];
}
// 병동채혈 자격: 교육생은 정식 시작일부터 (당직시작일과 상관없이) 재직·계약기간만 확인
function wardEligible(n,key){
  const t=wardTraineeOf(n);
  if(t&&t.official&&key>=t.official){const s=staffByName(n)||scheduleStaffByName(n);return !!s&&s.active&&(!s.contractEnd||key<=s.contractEnd)}
  return eligible(n,key);
}
// 그날 교육 중인 사람 (평일, 휴가·야간·오프 아닌 날)
function wardTraineesOn(x,sc=state.schedule){
  if(!x||x.isHoliday||!['월','화','수','목','금'].includes(x.dayName))return [];
  const du=sc?.duties||{};
  return wardTrainees().filter(t=>{
    if(x.key<t.start||(t.official&&x.key>=t.official))return false;
    const s=staffByName(t.name)||scheduleStaffByName(t.name);if(!s||!s.active||(s.contractEnd&&x.key>s.contractEnd))return false;
    return du[t.name]?du[t.name][x.key]==='D':!wardLeaveOff(t.name,x.key);
  }).map(t=>t.name);
}
// 병동채혈조 중 그날 휴가자 수 (오후반차처럼 오전 채혈 가능한 휴가는 제외)
function wardLeaveCount(key){
  const grp=new Set(wardOrderFor(key));
  return new Set(activeLeaves().filter(l=>grp.has(l.name)&&!LEAVE_KEEP_DUTY.has(l.type||'연차')&&key>=l.start&&key<=leaveEnd(l)).map(l=>l.name)).size;
}
// 변동 기준 근무: 생성 근무 + 사전변경(발표 전 변경)만 반영, 휴가 미반영
const PRE_DUTIES=new WeakMap();
function preChangeDuties(sc=state.schedule){
  if(!sc)return {};
  if(PRE_DUTIES.has(sc))return PRE_DUTIES.get(sc);
  const base=sc.baseDuties||sc.duties||{},duties=structuredClone(base),map={},dateSet=new Set((sc.dates||[]).map(x=>x.key));
  Object.keys(duties).forEach(n=>{map[n]={};Object.keys(duties[n]).forEach(k=>{const du=duties[n][k];map[n][k]=du?[du]:[]})});
  (state.changes||[]).filter(c=>c.applied&&c.preChange).forEach(c=>{try{applySingleChangeRecord(c,duties,map,dateSet,sc)}catch(e){}});
  PRE_DUTIES.set(sc,duties);return duties;
}
// 원래 병동채혈자(변동 기준): 휴가·근무변경이 없었다면 배정됐을 사람 — 휴가자 없을 때 인원만큼
function wardBaseList(x,sc=state.schedule,rules){
  const r={...DEFAULT_RULES,...(rules||sc?.rules||state.rules||{})},need=wardNeed(x,r,'noleave');if(!need)return [];
  const pre=preChangeDuties(sc);
  return wardOrderFor(x.key).filter(n=>wardEligible(n,x.key)&&(pre[n]?pre[n][x.key]==='D':!x.isHoliday)).slice(0,need);
}
// 원래 채혈자 중 휴가·근무변경(야간·오프)으로 빠진 사람 수
function wardAbsentCount(x,sc=state.schedule){
  if(!sc||!sc.duties)return 0;
  const du=sc.duties;
  return wardBaseList(x,sc).filter(n=>wardLeaveOff(n,x.key)||(du[n]?du[n][x.key]!=='D':false)).length;
}
// 화·수·금: 채혈조 휴가자 없으면 8명, 휴가자 있으면(몇 명이든) 7명 / 월·목: 10명 (휴가자는 다음 순번이 채움)
function wardNeed(x,rules,opt){
  if(!x||x.isHoliday)return 0;
  const r={...DEFAULT_RULES,...(rules||{})};
  if(['월','목'].includes(x.dayName))return WARD_LEGACY?9:(Number(r.wardPhlebotomyMonThu)||0);
  if(['화','수','금'].includes(x.dayName)){
    const withLeave=Number(r.wardPhlebotomyTueWedFri)||0,noLeave=Number(r.wardPhlebotomyTueWedFriNoLeave)||withLeave;
    if(WARD_LEGACY)return 7;
    if(opt==='leave')return withLeave;
    if(opt==='noleave')return noLeave;
    return wardAbsentCount(x)>0?withLeave:noLeave; // 그날 채혈할 원래 인원 중 휴가·야간 등으로 1명 빠지면 7명, 2명부터 다음 순번이 채움 (순번 밖 사람의 휴가는 상관없음)
  }
  return 0;
}
function applyLeavesToDuties(duties,activeDutyMap,dates){
  const cells={},byKey={};(dates||[]).forEach(x=>byKey[x.key]=x);
  activeLeaves().forEach(l=>{
    const end=leaveEnd(l);let guard=0;
    for(let d=l.start;d<=end&&guard<93;d=addDays(d,1),guard++){
      const x=byKey[d];if(!x||!duties[l.name])continue;
      const cur=duties[l.name][d]||'',type=l.type||'연차',info={type,removed:false,conflict:''};
      if(!x.isHoliday&&cur==='D'&&!LEAVE_KEEP_DUTY.has(type)){
        duties[l.name][d]='';
        const li=activeDutyMap?.[l.name]?.[d];if(li){const i=li.indexOf('D');if(i>=0)li.splice(i,1)}
        info.removed=true;
      }else if(cur&&cur!=='D')info.conflict=cur;
      cells[l.name+'|'+d]=info;
    }
  });
  return cells;
}
// 휴가로 빠진 채혈 인원 → 순번상 다음 대기자(안 되면 그다음) 매칭
// 근무표 생성 뒤 들어온 직원(근무 칸 없음)은 평일 정상근무(D)로 봄 — 앱 채혈 명단(appWardList)과 같은 기준
function wardLeaveOff(n,key){return activeLeaves().some(l=>l.name===n&&!LEAVE_KEEP_DUTY.has(l.type||'연차')&&key>=l.start&&key<=leaveEnd(l))}
// 원래 채혈자(변동 기준) ↔ 현재 채혈자 비교 → 빠진 사람과 들어온 사람을 순서대로 짝지음
// 화·수·금 1명만 빠지면 7명(대체 없음), 2명부터 다음 순번이 채움 / 월·목은 빠진 만큼 채움
function wardDiff(sc=state.schedule){
  const out={};if(!sc||!sc.duties||!sc.dates)return out;
  const rules={...DEFAULT_RULES,...(sc.rules||state.rules||{})},du=sc.duties;
  sc.dates.forEach(x=>{
    const need=wardNeed(x,rules);if(!need)return;
    const before=wardBaseList(x,sc,rules);if(!before.length)return;
    const now=wardOrderFor(x.key).filter(n=>wardEligible(n,x.key)&&(du[n]?du[n][x.key]==='D':(!x.isHoliday&&!wardLeaveOff(n,x.key)))).slice(0,need);
    const outs=before.filter(n=>!now.includes(n)),ins=now.filter(n=>!before.includes(n));
    if(outs.length)out[x.key]=outs.map((o,i)=>({orig:o,sub:ins[i]||'',cause:wardLeaveOff(o,x.key)?'leave':'change'}));
  });
  return out;
}
function wardSubstitutions(sc=state.schedule){
  const out={},d=wardDiff(sc);
  Object.keys(d).forEach(k=>{const a=d[k].filter(z=>z.cause==='leave');if(a.length)out[k]=a});
  return out;
}
// 근무변경(야간 배정·다음날 오프 등)으로 빠진 병동채혈자
function wardChangeSubs(sc=state.schedule){
  const out={},d=wardDiff(sc);
  Object.keys(d).forEach(k=>{const a=d[k].filter(z=>z.cause==='change');if(a.length)out[k]=a});
  return out;
}
// 모든 근무버전에서 휴가 대체 계산 (지금 열린 버전이 우선) — 다른 분기 날짜 휴가도 보이게
// 모든 근무버전의 채혈 변동(휴가·근무변경) — 지금 열린 버전 우선
function allWardDiffs(){
  const out={},act=state.schedule;
  (state.scheduleVersions||[]).map(v=>v.schedule).filter(sc=>sc&&sc!==act).forEach(sc=>Object.assign(out,wardDiff(sc)));
  if(act)Object.assign(out,wardDiff(act));
  return out;
}
function allWardSubstitutions(){
  const out={},act=state.schedule;
  (state.scheduleVersions||[]).map(v=>v.schedule).filter(sc=>sc&&sc!==act).forEach(sc=>Object.assign(out,wardSubstitutions(sc)));
  if(act)Object.assign(out,wardSubstitutions(act));
  return out;
}
function leaveMark(n,key,du){
  const c=state.schedule?.leaveCells?.[n+'|'+key];if(!c)return du;
  if(!du)return `<span class="leave-mark">${esc(leaveShort(c.type))}</span>`;
  return `${du}<span class="leave-sup">${esc(leaveShort(c.type))}</span>`;
}
function leaveTitle(n,key){const c=state.schedule?.leaveCells?.[n+'|'+key];return c?` · 휴가(${c.type})${c.conflict?` ※ ${c.conflict} 근무와 겹침`:''}`:''}

function renderLeaves(){
  state.leaves=state.leaves||[];
  if(state.schedule&&!state.schedule.leaveCells)reapplyChangesToSchedule();
  const sc=state.schedule,names=[...new Set([...activeNames(),...scheduleStaffList().map(s=>s.name)])];
  const subs=allWardSubstitutions();
  const rows=state.leaves.map((l,i)=>{
    const imp=[],conf=[];
    if(l.name&&l.start){const end=leaveEnd(l);let g=0;for(let d=l.start;d<=end&&g<93;d=addDays(d,1),g++){(subs[d]||[]).filter(s=>s.orig===l.name).forEach(s=>imp.push(`${d.slice(5)} 채혈 → <strong>${esc(s.sub||'대체 없음(인원 조정)')}</strong>`));const c=sc?.leaveCells?.[l.name+'|'+d];if(c?.conflict)conf.push(`${d.slice(5)} ${esc(c.conflict)}`)}}
    const info=(imp.length?imp.join('<br>'):'<span class="hint">채혈 영향 없음</span>')+(conf.length?`<div class="leave-conflict">⚠ 근무변경 필요: ${conf.join(', ')}</div>`:'');
    return `<tr data-leave-row="${i}"><td>${i+1}</td><td><select data-lv-field="name"><option value="">선택</option>${names.map(n=>`<option ${n===l.name?'selected':''}>${esc(n)}</option>`).join('')}</select></td><td><input type="date" data-lv-field="start" min="${todayKey()}" value="${esc(l.start||'')}"></td><td><input type="date" data-lv-field="end" min="${todayKey()}" value="${esc(l.end||'')}"></td><td><select data-lv-field="type">${(LEAVE_TYPES.includes(l.type||'연차')?LEAVE_TYPES:[...LEAVE_TYPES,l.type]).map(t=>`<option value="${t}" ${t===l.type?'selected':''}>${LEAVE_TYPE_LABEL[t]||t}</option>`).join('')}</select></td><td><input data-lv-field="reason" value="${esc(l.reason||'')}"></td><td>${l.srvId?'<span class="pill green">앱</span>':'<span class="pill">PC</span>'}</td><td class="left" style="white-space:normal;min-width:220px">${info}</td><td><button class="btn small danger" data-lv="leave-delete">삭제</button></td></tr>`;
  }).join('');
  const months=[...new Set([...monthKeys(),...Object.keys(allWardDiffs()).map(k=>k.slice(0,7))])].sort();let m=state.ui.leaveMonth||months[0];if(!months.includes(m))m=months[0];
  const diffs=allWardDiffs();
  const subRows=Object.keys(diffs).filter(k=>!m||k.startsWith(m)).sort().map(k=>diffs[k].map(s=>`<tr><td>${dateLabel(k)}</td><td>${s.cause==='leave'?esc(s.orig):''}</td><td>${s.cause==='change'?esc(s.orig):''}</td><td><strong>${esc(s.sub||'대체 없음(인원 조정)')}</strong></td></tr>`).join('')).join('');
  return viewHeader('휴가 등록','평일 휴가자는 근무(D)에서 빠지고, 병동채혈 순번상 다음 대기자가 자동으로 채혈 인원에 들어갑니다.',`<button class="btn" data-lv="leave-export">엑셀 내보내기</button><button class="btn primary" data-lv="leave-add">휴가 추가</button>`)+`
  <section class="card"><div class="notice">1. <strong>연차·오전반차·공가·병가·경조·기타</strong>는 평일 D가 비워지고 병동채혈 명단에서 빠집니다. <strong>오후반차</strong>는 오전 채혈이 가능하므로 D를 유지합니다.<br>2. 채혈 대체자는 <strong>순번상 다음 대기자</strong>이며, 그 사람이 야간·휴무·휴가 등으로 D가 아니면 <strong>그다음 대기자</strong>가 자동으로 들어갑니다.<br>3. 휴가일에 N1·N2·주말 근무가 있으면 ⚠로 표시됩니다. 그 근무는 [06 근무 변경]에서 대체자를 지정하세요.<br>4. <span class="pill green">앱</span> 항목은 폰 앱에서 등록되어 [12 앱·서버 연동]에서 가져온 휴가입니다.</div>
  ${sc?'':'<div class="notice warn" style="margin-top:10px">선택된 근무표가 없어 채혈 영향은 계산되지 않습니다. [07 근무표]에서 근무버전을 선택하세요.</div>'}
  <div class="table-wrap" style="margin-top:14px"><table class="data-table"><thead><tr><th style="width:44px">번호</th><th style="width:120px">이름</th><th style="width:132px">시작일</th><th style="width:132px">종료일</th><th style="width:100px">종류</th><th>사유</th><th style="width:56px">출처</th><th>채혈 대체 · 확인사항</th><th style="width:60px">삭제</th></tr></thead><tbody>${rows||'<tr><td colspan="9">등록된 휴가가 없습니다.</td></tr>'}</tbody></table></div></section>
  <section class="card"><div class="toolbar"><h2 style="margin:0">채혈 대체 현황</h2><div class="toolbar-right"><select data-ui="leaveMonth">${months.map(k=>`<option value="${k}" ${k===m?'selected':''}>${monthLabel(k)}</option>`).join('')}</select></div></div>
  <div class="table-wrap"><table class="data-table"><thead><tr><th>일자</th><th>휴가자</th><th>근무변경자</th><th>대체 채혈자(다음 대기자)</th></tr></thead><tbody>${subRows||'<tr><td colspan="4">해당 월 채혈 대체가 없습니다.</td></tr>'}</tbody></table></div></section>`;
}
function exportLeaves(){
  const subs=state.schedule?wardSubstitutions(state.schedule):{};
  const wb=XLSX.utils.book_new();
  const rows=[['이름','시작일','종료일','종류','사유','출처'],...(state.leaves||[]).map(l=>[l.name,l.start,leaveEnd(l),l.type,l.reason||'',l.srvId?'앱':'PC'])];
  XLSX.utils.book_append_sheet(wb,aoaSheet(rows,[12,12,12,10,28,8]),'휴가');
  const s=[['일자','휴가자','대체 채혈자'],...Object.keys(subs).sort().flatMap(k=>subs[k].map(x=>[k,x.orig,x.sub||'대기자 없음']))];
  XLSX.utils.book_append_sheet(wb,aoaSheet(s,[12,12,14]),'채혈대체');
  writeWorkbook(wb,`휴가_채혈대체_${isoDate(new Date())}.xlsx`);
}

/* ---------------- 앱·서버 연동 ---------------- */
function syncConf(){let c={};try{c=JSON.parse(localStorage.getItem(SYNC_KEY)||'{}')||{}}catch(e){}return {...c,url:'geunmu',key:'geunmu',autoDirect:c.autoDirect!==false}}
function saveSyncConf(c){try{localStorage.setItem(SYNC_KEY,JSON.stringify(c))}catch(e){}}
function syncLog(msg){const c=syncConf();c.log=[{at:new Date().toISOString(),msg},...(c.log||[])].slice(0,30);saveSyncConf(c)}
async function syncCall(action,data={}){const j=await window.GEUNMU.call(action,data);if(!j||!j.ok)throw new Error((j&&j.error)||'서버 오류');return j;}
async function pullFromServer(){return applyPullData(await syncCall('pull'))}
function applyPullData(j){
  state.changes=state.changes||[];state.leaves=state.leaves||[];
  const imp=state.syncImported=state.syncImported||{changes:[],leaves:[]};
  state.changes.forEach(c=>{if(c.srvId&&!imp.changes.includes(c.srvId))imp.changes.push(c.srvId)});state.leaves.forEach(l=>{if(l.srvId&&!imp.leaves.includes(l.srvId))imp.leaves.push(l.srvId)});
  let addC=0,delC=0,addL=0,delL=0;
  (j.changes||[]).forEach(r=>{
    const idx=state.changes.findIndex(c=>c.srvId===r.id);
    if(r.status!=='등록'){if(idx>=0){state.changes.splice(idx,1);delC++}imp.changes=imp.changes.filter(x=>x!==r.id);return}
    if(idx>=0)return;
    if(imp.changes.includes(r.id))return; // PC에서 삭제한 건은 다시 가져오지 않음(다음 게시 때 서버에 관리자 삭제로 알림)
    imp.changes.push(r.id);
    state.changes.push({id:uid('C'),srvId:r.id,date:r.date,duty:r.duty,exclude:r.exclude||'',include:r.include||'',reason:`[앱] ${r.reason||r.kind||'근무변경'}${r.by?` (${r.by})`:''}`,isAdd:!!r.isAdd,applied:true,preChange:false,createdAt:String(r.at||'').slice(0,10)});
    addC++;
  });
  (j.leaves||[]).forEach(r=>{
    const idx=state.leaves.findIndex(l=>l.srvId===r.id);
    if(r.status!=='등록'){if(idx>=0){state.leaves.splice(idx,1);delL++}imp.leaves=imp.leaves.filter(x=>x!==r.id);return}
    if(idx>=0)return;
    if(imp.leaves.includes(r.id))return; // PC에서 삭제한 건은 다시 가져오지 않음
    imp.leaves.push(r.id);
    state.leaves.push({id:uid('V'),srvId:r.id,name:r.name,start:r.start,end:r.end||r.start,type:r.type||'연차',reason:r.reason||'',status:'등록',createdAt:String(r.at||'').slice(0,10)});
    addL++;
  });
  if(addC||delC||addL||delL){
    if(addC||delC)sortChangesList();
    reapplyChangesToSchedule();
    audit('앱 연동',`가져오기 · 근무변경 +${addC}/-${delC}, 휴가 +${addL}/-${delL}`);
    saveState();
  }
  const msg=`가져오기: 근무변경 +${addC}${delC?`/-${delC}`:''}, 휴가 +${addL}${delL?`/-${delL}`:''}`;
  syncLog(msg);const c=syncConf();c.lastPull=new Date().toISOString();saveSyncConf(c);
  return msg;
}
/* --- 원드라이브(파일)로 주고받기 --- */
function stamp(){const d=new Date();return `${d.getFullYear()}${pad(d.getMonth()+1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`}
async function savePublishFile(){
  const payload=buildPublishPayload();
  payload.setBaseline=!!document.getElementById('syncBaselineFile')?.checked;
  const obj=publishObj(payload);
  const name=`근무표_게시_${stamp()}.json`;
  let direct=false;
  if(AUTO.handle&&AUTO.status.startsWith('켜짐')){try{await writeToFolder(name,JSON.stringify(obj));direct=true}catch(e){}}
  if(!direct)downloadBlob(new Blob([JSON.stringify(obj)],{type:'application/json;charset=utf-8'}),name);
  {const c=syncConf();if(payload.setBaseline)c.baselineVersion=payload.versionId||'';c.autoPubSig=pubSig(payload);saveSyncConf(c)}
  if(direct){const msg=`게시 파일 저장: 근무표연동 폴더/${name}${payload.setBaseline?' · 배포 기준 포함':''}`;syncLog(msg);const c=syncConf();c.lastPublishFile=new Date().toISOString();saveSyncConf(c);audit('앱 연동',msg);saveState();return msg+'\n→ Claude가 다음 동기화(평일 07~20시 매시간 :17분)에 구글 서버로 보냅니다.'}
  const msg=`게시 파일 저장: ${name} · ${payload.period.start}~${payload.period.end}${payload.setBaseline?' · 배포 기준 포함':''}`;
  syncLog(msg);const c=syncConf();c.lastPublishFile=new Date().toISOString();saveSyncConf(c);audit('앱 연동',msg);saveState();
  return msg+'\n→ 파일이 바탕화면 › 근무표연동 폴더에 저장됐는지 확인하세요. (다운로드 폴더에 저장됐다면 근무표연동 폴더로 옮겨 주세요)\n→ Claude가 다음 동기화(평일 07~20시 매시간 :17분)에 구글 서버로 보냅니다.';
}
async function importPullFile(file){
  let j;try{j=JSON.parse(await file.text())}catch(e){throw new Error('파일을 읽지 못했습니다.')}
  if(j.type!=='duty-pull')throw new Error('폰 앱 [관리] → [앱 등록 내역 저장]으로 만든 파일이 아닙니다.');
  return applyPullData(j)+(j.exportedAt?` (파일 생성 ${j.exportedAt})`:'');
}
/* --- 자동 동기화: 바탕화면 근무표연동 폴더를 프로그램이 직접 읽고 씀 (크롬 폴더 접근 기능) --- */
const AUTO={handle:null,timer:null,status:'꺼짐',busy:false};
function idbOpen(){return new Promise((res,rej)=>{const r=indexedDB.open('kumc-duty-auto',1);r.onupgradeneeded=()=>r.result.createObjectStore('kv');r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)})}
async function idbGet(k){try{const db=await idbOpen();return await new Promise(res=>{const q=db.transaction('kv').objectStore('kv').get(k);q.onsuccess=()=>res(q.result||null);q.onerror=()=>res(null)})}catch(e){return null}}
async function idbSet(k,v){try{const db=await idbOpen();return await new Promise(res=>{const t=db.transaction('kv','readwrite');t.objectStore('kv').put(v,k);t.oncomplete=()=>res(true);t.onerror=()=>res(false)})}catch(e){return false}}
function autoSupported(){return typeof window.showDirectoryPicker==='function'}
function pubSig(p){return strHash(JSON.stringify({d:p.duties,c:p.changes,l:p.leaves,i:p.included,s:p.staff,w:p.ward,r:p.roster,g:p.wardGroup,wl:p.wardList,wt:p.wardTrainees,h:p.holidays}))}
function strHash(s){let h=5381;for(let i=0;i<s.length;i++)h=((h<<5)+h+s.charCodeAt(i))|0;return String(h>>>0)}
async function autoConnect(){
  if(!autoSupported())throw new Error('이 브라우저는 폴더 자동 연결을 지원하지 않습니다. 크롬(또는 엣지) 최신 버전에서 열어 주세요.');
  const h=await window.showDirectoryPicker({id:'kumc-duty',mode:'readwrite'});
  await idbSet('dir',h);AUTO.handle=h;await autoStart();
  return `자동 동기화 켜짐 · 연결 폴더: ${h.name}`;
}
async function autoResume(byUser){
  if(!autoSupported()){AUTO.status='지원 안 됨';return false}
  const h=AUTO.handle||await idbGet('dir');
  if(!h){AUTO.status='폴더 미연결';return false}
  AUTO.handle=h;
  let p=await h.queryPermission({mode:'readwrite'});
  if(p!=='granted'&&byUser)p=await h.requestPermission({mode:'readwrite'});
  if(p!=='granted'){AUTO.status='허용 필요';return false}
  await autoStart();return true;
}
async function autoStart(){AUTO.status='켜짐';clearInterval(AUTO.timer);await autoTick();AUTO.timer=setInterval(autoTick,120000)}
async function writeToFolder(name,text){let fh;try{await AUTO.handle.getFileHandle(name);name=name.replace('.json','_'+Math.floor(Math.random()*900+100)+'.json')}catch(e){}fh=await AUTO.handle.getFileHandle(name,{create:true});const w=await fh.createWritable();await w.write(text);await w.close()}
// 앱 연동용 병동채혈 명단: 현재 조편성 순서 기준.
// 근무표 생성 뒤 들어온 직원(근무표에 근무 칸이 없음)은 평일에 정상근무(D)로 보고 포함 (휴가일은 제외).
// 프로그램의 채혈근무표·결재문서는 sc.wardPhlebotomy를 그대로 씀 (변경 없음).
function appWardList(sc=state.schedule){
  const out={};if(!sc||!sc.dates)return out;
  const rules={...DEFAULT_RULES,...(sc.rules||state.rules||{})},max=Math.max(1,Number(rules.wardPhlebotomyMax)||15);
  const duties=sc.duties||{},lv=activeLeaves();
  const onLeave=(n,k)=>lv.some(l=>l.name===n&&!LEAVE_KEEP_DUTY.has(l.type||'연차')&&k>=l.start&&k<=leaveEnd(l));
  sc.dates.forEach(x=>{
    out[x.key]=wardOrderFor(x.key).filter(n=>{
      if(!wardEligible(n,x.key))return false;
      if(duties[n])return duties[n][x.key]==='D';
      return !x.isHoliday&&!onLeave(n,x.key);
    }).slice(0,max);
  });
  return out;
}
function publishObj(payload){return {type:'duty-publish',app:'KUMC 근무표 통합관리',version:APP_VERSION,createdAt:new Date().toISOString(),data:payload}}
async function autoTick(){
  if(AUTO.busy||!AUTO.handle)return;AUTO.busy=true;
  const c=syncConf();const notes=[];
  try{
    // 1) 앱 등록 내역 자동 가져오기
    try{
      const f=await (await AUTO.handle.getFileHandle('앱등록내역_최신.json')).getFile();
      const sig=f.lastModified+':'+f.size;
      if(c.autoPullSig!==sig){
        const j=JSON.parse(await f.text());
        if(j.type==='duty-pull'){const m=applyPullData(j);const c2=syncConf();c2.autoPullSig=sig;saveSyncConf(c2);if(!/근무변경 \+0, 휴가 \+0$/.test(m))notes.push(m)}
      }
    }catch(e){if(e.name!=='NotFoundError')throw e}
    // 2) 확정 근무표 자동 게시 (배포 기준 게시 이후에만)
    const sc=state.schedule,c3=syncConf();
    if(sc&&c3.baselineVersion&&c3.baselineVersion===(sc.versionId||'')){
      const payload=buildPublishPayload();payload.setBaseline=false;
      const sig=strHash(JSON.stringify({d:payload.duties,c:payload.changes,l:payload.leaves,i:payload.included,s:payload.staff,w:payload.ward}));
      if(c3.autoPubSig!==sig){
        const name=`근무표_게시_${stamp()}.json`;
        await writeToFolder(name,JSON.stringify(publishObj(payload)));
        const c4=syncConf();c4.autoPubSig=sig;c4.lastPublishFile=new Date().toISOString();saveSyncConf(c4);
        syncLog(`자동 게시 파일 저장: ${name}`);notes.push('변경된 근무표를 자동으로 보냈습니다');
      }
      AUTO.status='켜짐';
    }else AUTO.status=sc?'켜짐 · 배포 기준 게시 전(자동 게시 대기)':'켜짐 · 근무표 선택 필요';
    const c5=syncConf();c5.lastAuto=new Date().toISOString();saveSyncConf(c5);
  }catch(e){AUTO.status='오류: '+e.message;syncLog('자동 동기화 오류: '+e.message)}
  finally{AUTO.busy=false}
  if(notes.length)toast(notes.join(' · '));
  if(state.ui.view==='sync')render();
}
function buildPublishPayload(){
  const sc=state.schedule;if(!sc)throw new Error('게시할 근무표가 없습니다. [07 근무표]에서 근무버전을 선택하세요.');
  reapplyChangesToSchedule();
  const rules={...DEFAULT_RULES,...(sc.rules||state.rules||{})},order=wardOrderFor(todayKey()),need={},inelig={};
  const needLeave={},needNoLeave={};sc.dates.forEach(x=>{need[x.key]=wardNeed(x,rules);needLeave[x.key]=wardNeed(x,rules,'leave');needNoLeave[x.key]=wardNeed(x,rules,'noleave');const bad=wardOrderFor(x.key).filter(n=>!wardEligible(n,x.key));if(bad.length)inelig[x.key]=bad});
  const removed={};Object.entries(sc.leaveCells||{}).forEach(([k,v])=>{if(v.removed)removed[k]=1});
  const dTargets=[...new Set(['열외조','나이트조','미생물조','응급파트조','채혈실조','검체이송조','근무배제조','병동채혈조'].flatMap(k=>state.groups[k]||[]))];
  return {
    appVersion:APP_VERSION,department:state.settings.department||'',versionId:sc.versionId||'',round:sc.round||0,
    period:{start:sc.startDate,end:sc.endDate},
    dates:sc.dates.map(x=>({key:x.key,dow:x.dow,isHoliday:!!x.isHoliday,reg:!!x.registeredHoliday})),
    staff:scheduleStaffList().map(s=>({name:s.name,id:String(s.id||''),contractEnd:s.contractEnd||'',dutyStart:s.dutyStart||''})),
    holidays:[...new Set(state.holidays||[])].filter(Boolean).sort(),
    roster:(state.staff||[]).map(s=>({name:s.name,id:String(s.id||'').trim(),active:s.active!==false,part:s.part||''})),
    duties:sc.duties,removedByLeave:removed,
    ward:{order,need,needLeave,needNoLeave,ineligible:inelig},weekdayDTargets:dTargets,
    rules:{nightNextDayOff:rules.nightNextDayOff!==false},
    guide:rules.holidayGuideText||'',
    wardList:appWardList(sc),wardGroup:order,
    wardTrainees:Object.fromEntries(sc.dates.map(x=>[x.key,wardTraineesOn(x,sc)]).filter(([,v])=>v.length)),
    wardBase:Object.fromEntries(sc.dates.map(x=>[x.key,wardBaseList(x,sc,rules)]).filter(([,v])=>v.length)),
    changes:(state.changes||[]).filter(c=>c.applied&&c.date).map(c=>({id:c.id,date:c.date,duty:c.duty||'',exclude:c.exclude||'',include:c.include||'',reason:c.reason||'',srvId:c.srvId||'',preChange:!!c.preChange,createdAt:c.createdAt||''})),
    leaves:activeLeaves().map(l=>({id:l.id,name:l.name,start:l.start,end:leaveEnd(l),type:l.type||'연차',reason:l.reason||'',srvId:l.srvId||''})),
    included:{changes:(state.changes||[]).filter(c=>c.srvId).map(c=>c.srvId),leaves:(state.leaves||[]).filter(l=>l.srvId).map(l=>l.srvId)},
    dismissed:(()=>{const imp=state.syncImported||{changes:[],leaves:[]};return{changes:imp.changes.filter(id=>!(state.changes||[]).some(c=>c.srvId===id)),leaves:imp.leaves.filter(id=>!(state.leaves||[]).some(l=>l.srvId===id))}})()
  };
}
/* --- 앱에 발표: 발표한 근무버전만 앱으로 연동 --- */
function appPub(){if(!state.appPublished){state.appPublished={};(state.scheduleVersions||[]).forEach(v=>{state.appPublished[v.id]={at:'',legacy:true}})}return state.appPublished}
function isAppPublished(sc=state.schedule){return !!(sc&&appPub()[sc.versionId||'v'])}
function appPubLabel(id){const x=appPub()[id];if(!x)return '';return x.at?`앱 발표 ${fmtTime(x.at)}`:'앱 발표됨'}
async function appAnnounce(){
  const sc=state.schedule;if(!sc){toast('근무표를 먼저 선택하세요');return}
  const vid=sc.versionId||'v';
  if(isAppPublished(sc)){toast('이미 앱에 발표한 근무버전입니다');return}
  if(!await confirmBox('앱에 발표',`${sc.startDate} ~ ${sc.endDate} 근무표를 앱에 발표할까요?\n\n· 직원 앱에 근무표가 올라가고, 직원 전체에게 발표 알림이 1번 갑니다.\n· 지금의 조편성·사전변경 상태가 결재문서 발표 기준으로 저장됩니다.\n· 발표 뒤에는 근무변경·휴가·조편성 변경이 바로바로 앱에 연동됩니다.`,'앱에 발표'))return;
  appPub()[vid]={at:new Date().toISOString()};
  if(state.publishedSnapshot)delete state.publishedSnapshot[vid];
  publishedSnap(true);
  try{
    const msg=await publishToServer({announce:true});
    toast('앱에 발표했습니다');syncLog('앱 발표: '+msg);
  }catch(e){
    delete appPub()[vid];saveState();
    toast('앱 발표 실패: '+e.message);return;
  }
  saveState();render();
}
async function publishToServer(opts={}){
  if(!isAppPublished()&&!opts.announce){const sc=state.schedule;return `게시 안 함: ${sc?.startDate||''}~${sc?.endDate||''} 근무버전은 아직 앱에 발표하지 않았습니다. [앱에 발표]를 먼저 눌러주세요.`}
  const payload=buildPublishPayload();
  if(opts.announce){payload.notify=false;payload.announce=true}
  payload.setBaseline=opts.auto?false:!!document.getElementById('syncBaseline')?.checked;
  const j=await syncCall('publish',{data:payload});
  {const c=syncConf();if(payload.setBaseline)c.baselineVersion=payload.versionId||'';c.autoPubSig=pubSig(payload);saveSyncConf(c)}
  const msg=`게시: ${payload.period.start}~${payload.period.end} · ${payload.staff.length}명 · 근무 ${j.shifts}건 · 변경 알림 ${j.notified}명${j.unknown&&j.unknown.length?` · 앱 근무유형에 없는 코드: ${j.unknown.join(', ')}`:''}${j.missing&&j.missing.length?` · 앱 계정 없음: ${j.missing.join(', ')}`:''}${j.created?` · 새 앱 계정 ${j.created}명`:''}${j.noEmp&&j.noEmp.length?` · 사번 없어 앱에 못 넣음: ${j.noEmp.join(', ')}`:''}${j.accFailed&&j.accFailed.length?` · 계정 실패: ${j.accFailed.join(', ')}`:''}${j.roster&&j.roster.deactivated?` · 앱 미사용 처리 ${j.roster.deactivated}명`:''}`;
  syncLog(msg);const c=syncConf();c.lastPublish=new Date().toISOString();saveSyncConf(c);
  audit('앱 연동',msg);saveState();
  return msg;
}
/* --- 서버 직접 연결 자동 동기화 (병원 PC에서 구글 서버 연결이 되는 경우) --- */
const DIRECT={timer:null,busy:false,status:'꺼짐'};
// 앱에 발표한 다른 근무버전(아직 끝나지 않은 것)도 바뀌면 함께 서버로 보냄 — 지금 열어 둔 근무버전과 상관없이 1~5월 등 모두 앱에 반영
function liveVersions(){
  const today=todayKey(),pub=appPub(),act=state.schedule;
  const vs=(state.scheduleVersions||[]).filter(v=>v.schedule&&v.schedule!==act&&pub[v.id]&&String(v.schedule.endDate||v.endDate||'')>=today);
  // 같은 기간에 발표한 근무버전이 여럿이면 나중에 발표한 것만 (지금 열린 버전과 겹치면 지금 것이 우선)
  const at=v=>String(pub[v.id].at||'');
  const overlap=(a,b)=>!(a.endDate<b.startDate||b.endDate<a.startDate);
  return vs.filter(v=>!(act&&isAppPublished(act)&&overlap(v.schedule,act))&&!vs.some(w=>w!==v&&overlap(w.schedule,v.schedule)&&at(w)>at(v)));
}
function withVersion(v,fn){
  const saved={schedule:state.schedule,sd:state.settings.startDate,ed:state.settings.endDate,round:state.settings.round,offsets:state.offsets};
  try{
    state.schedule=v.schedule;state.settings.startDate=v.schedule.startDate;state.settings.endDate=v.schedule.endDate;
    state.settings.round=Number.isFinite(Number(v.round))?Number(v.round):Number(v.schedule.round)||0;
    const snap=(state.publishedSnapshot||{})[v.schedule.versionId||v.id];
    if(snap&&snap.offsets)state.offsets={...(saved.offsets||{}),...snap.offsets}; // 그 근무버전 발표 때의 병동채혈 순번 위치
    return fn();
  }finally{state.schedule=saved.schedule;state.settings.startDate=saved.sd;state.settings.endDate=saved.ed;state.settings.round=saved.round;state.offsets=saved.offsets}
}
async function publishOtherVersions(){
  const c=syncConf();c.autoPubSigs=c.autoPubSigs||{};const sent=[];
  for(const v of liveVersions()){
    const payload=withVersion(v,()=>buildPublishPayload());
    const sig=pubSig(payload);if(c.autoPubSigs[v.id]===sig)continue;
    payload.setBaseline=false;
    await syncCall('publish',{data:payload});
    c.autoPubSigs[v.id]=sig;sent.push(`${payload.period.start}~${payload.period.end}`);
  }
  saveSyncConf(c);
  if(sent.length){syncLog('다른 근무버전도 게시: '+sent.join(', '));audit('앱 연동','다른 근무버전 게시: '+sent.join(', '))}
  return sent;
}
// 직원명단이 바뀌면 근무표 발표와 상관없이 앱 계정·이름·소속파트를 맞춤
function rosterPayload(){return (state.staff||[]).map(s=>({name:s.name,id:String(s.id||'').trim(),active:s.active!==false,part:s.part||''}))}
async function syncRosterIfChanged(force=false){
  const roster=rosterPayload(),sig=strHash(JSON.stringify(roster)),c=syncConf();
  if(!force&&c.rosterSig===sig)return '';
  const j=await syncCall('roster',{roster});
  const c2=syncConf();c2.rosterSig=sig;saveSyncConf(c2);
  const fails=(j.accFailed||[]).map(f=>typeof f==='string'?f:`${f.emp_no||f.name||''} ${f.error||''}`);
  const msg=`직원명단 앱 반영${j.created?` · 새 계정 ${j.created}명`:''}${j.noEmp&&j.noEmp.length?` · 사번 없음: ${j.noEmp.join(', ')}`:''}${fails.length?` · 계정 실패: ${fails.join(', ')}`:''}`;
  syncLog(msg);audit('앱 연동',msg);
  return j.created||fails.length||(j.noEmp&&j.noEmp.length)?msg:'';
}
async function directTick(){
  const c=syncConf();if(!c.url||!c.key||!c.autoDirect||DIRECT.busy)return;DIRECT.busy=true;const notes=[];
  try{
    const m=await pullFromServer();if(!/근무변경 \+0, 휴가 \+0$/.test(m))notes.push(m);
    const sc=state.schedule,c2=syncConf();
    if(sc&&!isAppPublished(sc)){DIRECT.status='켜짐 · 이 근무버전은 앱 발표 전 (앱으로 보내지 않음)'}
    else if(sc){
      const sig=pubSig(buildPublishPayload());
      if(c2.autoPubSig!==sig){await publishToServer({auto:true});notes.push('바뀐 근무표를 서버로 보냈습니다')}
      DIRECT.status='켜짐';
    }else DIRECT.status=sc?'켜짐 · 배포 기준 게시 전(가져오기만)':'켜짐 · 근무표 선택 필요';
    try{const r=await syncRosterIfChanged();if(r)notes.push(r)}catch(e){notes.push('직원명단 앱 등록 실패: '+e.message)}
    try{const o=await publishOtherVersions();if(o.length)notes.push(`다른 근무버전(${o.join(', ')})도 서버로 보냈습니다`)}catch(e){notes.push('다른 근무버전 보내기 실패: '+e.message)}
    const c3=syncConf();c3.lastDirect=new Date().toISOString();saveSyncConf(c3);
  }catch(e){DIRECT.status='오류: '+e.message}
  finally{DIRECT.busy=false}
  if(notes.length)toast(notes.join(' · '));
  if(state.ui.view==='sync'||notes.length&&['changes','leaves','schedule'].includes(state.ui.view))render();
}
// 구글에서 실행 중일 때: 근무를 고쳐 저장되면 5분을 기다리지 않고 곧바로 서버·폰 앱에 반영
window.addEventListener('kumc-state-saved',()=>{clearTimeout(DIRECT.quick);DIRECT.quick=setTimeout(directTick,3000)});
function directStart(){clearInterval(DIRECT.timer);const c=syncConf();if(c.url&&c.key&&c.autoDirect){DIRECT.status='켜짐';DIRECT.timer=setInterval(directTick,300000);setTimeout(directTick,1500)}else DIRECT.status='꺼짐'}
function fmtTime(s){if(!s)return '-';const d=new Date(s);return `${d.getMonth()+1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`}
function renderSync(){
  const c=syncConf();
  return viewHeader('앱·서버 연동','직원 폰 앱에서 등록한 휴가·근무변경을 가져오고, 확정 근무표를 서버(폰 앱·개인 캘린더)로 보냅니다.')+`<section class="card"><h2>앱 발표</h2>${appAnnounceBar()||'<p class="hint">근무표를 먼저 선택하세요.</p>'}</section>
  <section class="card"><h2>서버 직접 연결 <span class="pill green">근무표 서버 연결됨</span></h2><div class="grid two" ${window.KUMC_HOSTED?'style="display:none"':''}>
   <div class="field"><label>서버 주소 (구글 웹앱 URL, …/exec)</label><input class="input" data-sync-field="url" value="${esc(c.url||'')}" placeholder="https://script.google.com/macros/s/…/exec"></div>
   <div class="field"><label>관리자 연동키 (구글 시트 [설정] 시트의 '관리자연동키')</label><input class="input" type="password" data-sync-field="key" value="${esc(c.key||'')}"></div></div>
   <label style="display:block;margin-top:12px"><input type="checkbox" data-sync-field="autoDirect" ${c.autoDirect?'checked':''}> <strong>자동 연동 (근무 저장 즉시 게시 · 5분마다 앱 등록 가져오기)</strong> <span class="pill ${DIRECT.status.startsWith('켜짐')?'green':''}">${esc(DIRECT.status)}</span></label>
   <p class="hint" style="margin:4px 0 0 22px">직원 앱 등록 → 자동으로 가져오기 · 근무를 고치면 → 자동으로 앱에 반영${c.lastDirect?` · 마지막 ${fmtTime(c.lastDirect)}`:''}</p>
   <label style="display:block;margin-top:8px"><input type="checkbox" id="syncBaseline"> <strong>이번 게시를 '배포 기준'으로 저장</strong> <span class="hint">— 결재문서 배포 직후 체크하고 [② 서버로 게시] 또는 [①+②]</span></label>

   ${window.KUMC_HOSTED?'<p class="hint">이 프로그램은 근무표 서버에 바로 연결되어 있습니다. 근무를 고치면 몇 초 뒤 폰 앱·캘린더에 자동으로 반영되고, 직원이 앱에서 등록한 휴가와 승인된 근무변경은 자동으로 가져옵니다.</p>':'<p class="hint">서버 주소와 연동키는 이 PC에만 저장되며 백업 파일에는 포함되지 않습니다.</p>'}
   <div class="page-actions" style="justify-content:flex-start;margin-top:8px"><button class="btn" data-lv="sync-test">연결 테스트</button><button class="btn" data-lv="sync-pull">① 앱 등록 가져오기</button><button class="btn" data-lv="sync-publish">② 서버로 게시</button><button class="btn" data-lv="sync-all">①+② 한 번에 동기화</button></div><div id="syncResult"></div></section>
  <section class="card"><h2>작업 흐름</h2><div class="notice">
   <strong>앱 등록 가져오기</strong>: 직원이 폰에서 등록한 휴가는 [11 휴가 등록]에, 근무변경은 [06 근무 변경]에 <strong>[앱]</strong> 표시와 함께 추가됩니다. 앱에서 취소된 건은 자동으로 빠집니다.<br>
   <strong>게시</strong>: 현재 선택된 근무버전의 최종 근무(변경·휴가 반영)를 서버로 보냅니다. 공용 캘린더와 폰 앱(내 근무·근무 조회·병동채혈)은 게시된 근무표를 기준으로 동작합니다.<br>
   · 결재문서 배포 직후, 근무 변경을 마친 뒤, 월말 근태보고서 작성 전에 주고받기를 해 주세요.<br>
   · 앱에서 등록한 건을 [06 근무 변경]·[11 휴가 등록]에서 삭제한 뒤 게시하면, 서버에서도 '관리자 삭제'로 처리되고 등록자의 앱 [내 소식]에 기록됩니다.</div></section>
  <section class="card"><h2>최근 기록</h2><div class="status-list"><div class="status-row"><span>마지막 가져오기</span><strong>${fmtTime(c.lastPull)}</strong></div><div class="status-row"><span>마지막 게시(직접)</span><strong>${fmtTime(c.lastPublish)}</strong></div><div class="status-row"><span>마지막 게시 파일 저장</span><strong>${fmtTime(c.lastPublishFile)}</strong></div></div>
   <div class="hint" style="margin-top:10px">${(c.log||[]).map(x=>`${fmtTime(x.at)} · ${esc(x.msg)}`).join('<br>')||'기록 없음'}</div></section>`;
}
function syncResult(text,kind='good'){const el=document.getElementById('syncResult');if(el)el.innerHTML=`<div class="notice ${kind}" style="margin-top:12px;white-space:pre-line">${esc(text)}</div>`}

function bindLeaveSync(){
  document.addEventListener('click',async e=>{
    const btn=e.target.closest('[data-lv]');if(!btn)return;const act=btn.dataset.lv;
    if(act==='leave-add'){state.leaves=state.leaves||[];const t=isoDate(new Date());state.leaves.push({id:uid('V'),name:'',start:t,end:t,type:'연차',reason:'',status:'등록',createdAt:t});saveState();render();return}
    if(act==='leave-delete'){const i=Number(btn.closest('[data-leave-row]').dataset.leaveRow),l=state.leaves[i];if(!l)return;if(l.name&&!(await confirmBox('휴가 삭제',`${esc(l.name)} ${esc(l.start)} 휴가를 삭제합니다.${l.srvId?' (앱 등록 건은 다음 게시 때 서버에서도 관리자 삭제로 처리됩니다)':''}`,'삭제')))return;if(l.srvId){const imp=state.syncImported=state.syncImported||{changes:[],leaves:[]};if(!imp.leaves.includes(l.srvId))imp.leaves.push(l.srvId)}state.leaves.splice(i,1);reapplyChangesToSchedule();audit('휴가 삭제',`${l.name||''} ${l.start||''}`);saveState('휴가를 삭제했습니다.');render();return}
    if(act==='leave-export'){exportLeaves();return}
    const run=async(fn,label)=>{btn.disabled=true;syncResult(`${label} 중…`,'');try{const m=await fn();syncResult(m);toast(m)}catch(err){syncResult(err.message,'error');toast(err.message)}finally{btn.disabled=false;if(state.ui.view==='sync'){const keep=document.getElementById('syncResult')?.innerHTML;render();const el=document.getElementById('syncResult');if(el&&keep)el.innerHTML=keep}}};
    if(act==='sync-test'){await run(async()=>{const j=await syncCall('ping');return `연결 성공 · 서버 구성원 ${j.members}명 · 마지막 게시 ${j.published||'없음'}`},'연결 확인');return}
    if(act==='sync-pull'){await run(pullFromServer,'가져오기');return}
    if(act==='sync-publish'){await run(publishToServer,'게시');return}
    if(act==='file-publish'){await run(async()=>await savePublishFile(),'게시 파일 저장');return}
    if(act==='auto-connect'){await run(autoConnect,'폴더 연결');return}
    if(act==='auto-resume'){await run(async()=>{const ok=await autoResume(true);if(!ok)throw new Error('폴더 접근이 허용되지 않았습니다. [근무표연동 폴더 연결]을 다시 눌러 주세요.');return '자동 동기화를 다시 켰습니다.'},'자동 동기화');return}
    if(act==='auto-now'){await run(async()=>{await autoTick();return '지금 확인했습니다 · '+AUTO.status},'확인');return}
    if(act==='sync-all'){await run(async()=>{const a=await pullFromServer();const b=await publishToServer();return a+'\n'+b},'동기화');return}
  });
  document.addEventListener('change',e=>{
    const t=e.target;
    if(t.matches('[data-lv-field]')){
      const i=Number(t.closest('[data-leave-row]').dataset.leaveRow),l=state.leaves[i],f=t.dataset.lvField;if(!l)return;
      if((f==='start'||f==='end')&&t.value&&t.value<todayKey()){toast('지난 날짜로는 휴가를 등록할 수 없습니다');render();return}
      l[f]=t.value;
      if(f==='start'&&(!l.end||l.end<l.start))l.end=l.start;
      if(f==='end'&&l.end&&l.start&&l.end<l.start)l.start=l.end;
      reapplyChangesToSchedule();audit('휴가',`${l.name||''} ${l.start||''}~${l.end||''} ${l.type||''}`);saveState();render();return;
    }
    if(t.matches('[data-sync-file]')){const f=t.files?.[0];t.value='';if(!f)return;syncResult('가져오는 중…','');importPullFile(f).then(m=>{toast(m);render();syncResult(m)}).catch(err=>{toast(err.message);syncResult(err.message,'error')});return}
    if(t.matches('[data-sync-field]')){const c=syncConf(),f=t.dataset.syncField;c[f]=t.type==='checkbox'?t.checked:String(t.value||'').trim();saveSyncConf(c);directStart();toast('연동 설정을 저장했습니다.');if(f==='autoDirect')render();return}
  });
  if(!state.appPublished){appPub();saveState()}
  // 2026-11-30 병동채혈 인원 규칙: 월·목 10명, 화·수·금 8명(휴가자 있으면 7명) — 저장된 규칙·근무버전에 한 번 적용
  if(!state.wardRuleV2){
    const fix=r=>{if(!r)return;r.wardPhlebotomyMonThu=10;r.wardPhlebotomyTueWedFri=7;r.wardPhlebotomyTueWedFriNoLeave=8};
    state.rules=state.rules||structuredClone(DEFAULT_RULES);fix(state.rules);
    if(state.schedule)fix(state.schedule.rules);
    (state.scheduleVersions||[]).forEach(v=>fix(v.schedule&&v.schedule.rules));
    state.wardRuleV2=true;saveState();
  }
  // 2026-12-24 당직근태보고서 근무코드 명칭을 병원 양식과 똑같이 (H, N2) — 저장된 설정·근무버전에 한 번 적용
  if(!state.attLegendV2){
    const fix=r=>{if(!r)return;r.attendanceLegendSaturdaySpecial='공통(토요당직-신) / 토요일 / 8:30~13:00';r.attendanceLegendHolidayNight='임상병리과(평일,토요일) / 평일(공휴일)야간 / 17:30~익일08:30'};
    state.rules=state.rules||structuredClone(DEFAULT_RULES);fix(state.rules);
    if(state.schedule)fix(state.schedule.rules);
    (state.scheduleVersions||[]).forEach(v=>fix(v.schedule&&v.schedule.rules));
    state.attLegendV2=true;saveState();
  }
  directStart();
  setTimeout(()=>{autoResume(false).then(ok=>{if(!ok&&AUTO.status==='허용 필요')null})},600);
  const c=syncConf();
  if(c.autoPull&&c.url)setTimeout(()=>{pullFromServer().then(m=>{toast(m);render()}).catch(err=>toast('앱 가져오기 실패: '+err.message))},800);
}

bindLeaveSync();
render();
})();
