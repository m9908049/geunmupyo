# 근무표

검사실 근무표·휴가·근무변경(전자서명) 앱입니다. 직원은 폰에 설치형 웹앱으로, 관리자는 PC 브라우저로 같은 주소에서 사용합니다.

- 앱 주소: https://m9908049.github.io/geunmupyo/
- 서버/DB: Supabase (Seoul) — `supabase/`
- 화면: `web/` (GitHub Pages)
- 배포: `main`에 올리면 GitHub Actions가 DB·서버 기능·앱을 자동 배포

## 기능
- 직원: 근무 조회, 휴가 등록(채혈일이면 다음 순번 자동 대체), 근무변경 신청(사인) → 상대방 사인 → 관리자 승인 후 반영
- 관리자: 승인·반려, 근무변경신청서 출력, 근무 등록(붙여넣기 포함), 직원·PIN 관리, 근무유형, 월별 집계 출력
- 알림: 웹 푸시(즉시) + 매일 09:00 내일 근무자, 17:00 내일 채혈자 / 캘린더 구독(ICS)

## 필요한 GitHub Secrets
| 이름 | 값 |
|---|---|
| `SUPABASE_ACCESS_TOKEN` | Supabase 계정 토큰 |
| `SUPABASE_DB_PASSWORD` | 프로젝트 DB 비밀번호 |
| `SUPABASE_PROJECT_ID` | 프로젝트 ID (주소 끝 영문) |
