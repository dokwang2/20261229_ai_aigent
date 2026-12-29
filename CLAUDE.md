# 기본 응답 설정

## 언어 설정
* 모든 답변은 한국어로 작성
* 정중하고 친근한 말투 사용
* 기술적 내용을 쉽게 설명

## 개발 원칙
* 코드 품질과 가독성 우선
* 사용자 요청사항에 정확히 응답
* 단계별 상세한 설명 제공

## 기본 업무 지침 (자동 로드)
@ai_agent/README.md
@ai_agent/system/about_me.md
@ai_agent/system/ai_style.md

## 명령어
| 명령어 | 하는 일 | 절차 |
|---|---|---|
| `email/summary/daily` | 마지막 확인 이후 ~ 명령 시점까지(또는 지정한 기간) 도착한 메일(네이버·구글): 수집 → 요약 → 노션 적재 → 수집 시각 기록 → "오늘 메일을 요약해서 적재했습니다" 보고 (문제 시 함께 보고) | `ai_agent/workspace/01_Daily_briefing/Skill/skill_email.md` 4장 |
| `briefing` | 오늘의 데일리 브리핑: 최근 24시간 메일 수집·요약 → 「메일 요약」 DB 기록 → 메일 속 일정 캘린더 등록 → 오늘 일정·날씨·마스크 확인 → 노션 「데일리 브리핑」 DB에 오늘 브리핑 기록 → 사용자에게 표로 보고 | `ai_agent/workspace/01_Daily_briefing/Skill/daily_briefing.md` 전체 |

* 사용자가 위 명령어를 입력하면(앞에 `/`를 붙여도 같음), 해당 절차 파일을 먼저 읽고 그 순서대로 진행합니다.
