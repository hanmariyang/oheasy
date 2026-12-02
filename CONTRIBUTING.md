# 기여 안내

고마워요! 🥒

## 시작

```bash
npm install
npm test && npm run typecheck
OHEASY_DEBUG=1 npm start
```

구글 로그인까지 해 보려면 README 의 「구글 OAuth 준비」를 따라 `config/google-oauth.json` 을 넣으세요.
로그인 없이도 트레이 메뉴의 「테스트 알림 보기」나 `OHEASY_TEST_ALERT=1` 로 알림 동작을 볼 수 있습니다.

## 원칙

- **OS 마다 다른 코드는 `src/main/tracker/native-*.ts` 와 아주 얇은 어댑터에만.** 판단 로직은 `src/core` 에 순수 함수로 두고 테스트를 붙입니다.
- **개인정보**: 창 제목 · 내용, 일정 제목을 읽거나 로그에 남기지 않습니다. 외부 서버로 보내는 것은 구글 캘린더 API 호출뿐입니다.
- **일정 제목은 남이 쓴 글입니다.** 렌더러에서는 `textContent` 로만 넣고 `innerHTML` 을 쓰지 않습니다.
- 비밀값(OAuth 클라이언트 JSON, 인증서)은 커밋하지 않습니다.

## 버그 제보에 넣어 주세요

- OS · 버전 · CPU(Apple Silicon/Intel, x64/arm64)
- 모니터 수와 화면 배율(예: 100% + 150%)
- 문제가 난 앱 이름, 그 창이 최대화 · 전체 화면이었는지
- `OHEASY_DEBUG=1` 로그의 `front:` 줄 (앱 이름 · 위치만 담깁니다)

## 브랜치

`main` 에 바로 올리지 말고 브랜치 → PR 로 부탁해요. 커밋 메시지는 한국어로 짧게.
