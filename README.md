# 🥒 오이 (oheasy)

회의 직전, 바탕화면의 오이지가 화면을 뛰어다니며 「지금 출발!」을 알려 주는 일정 알림 앱입니다.
평소엔 지금 쓰는 창 윗변에 걸터앉아 조용히 기다리고, 구글 캘린더의 다음 회의 N초 전이 되면 회의실 위치와 함께 알려 줍니다.

- macOS 13+ (Apple Silicon · Intel), Windows 10 22H2+ / 11 (x64 · arm64)
- 서버 없음. 일정 · 설정 · 로그인 정보는 모두 내 컴퓨터 안에만 있습니다.
- 창 **내용 · 제목은 읽지 않습니다.** 맨 앞 창의 위치 · 크기 · 앱 이름만 씁니다.

## 하는 일

| 상태 | 오이지 |
|---|---|
| 평소 | 맨 앞 창 윗변에 걸터앉아 다리를 흔듭니다. 창을 끌면 타고 가고, 다른 창을 누르면 폴짝 옮겨 앉습니다. 최대화 창이면 오른쪽 아래 구석에서 기다립니다. |
| 회의 N초 전 | 놀란 얼굴로 화면을 뛰어다니고, 화면 테두리가 깜빡이며, 알림 카드에 남은 초와 **회의실**을 크게 보여 줍니다. |
| 화상 회의 | 「회의 링크 열기」 단추로 바로 들어갑니다 (Meet · Zoom · Teams). |
| 전체 화면(발표 · 화면 공유) | 뛰어다니지 않고 OS 알림만 띄웁니다. |

설정: 알림 시점(10~180초) · 화상 회의 알림 · 회의실 위치 표시 · 평소 자리(창 위 / 구석 / 끌어다 놓기) · 크기(60~160%) · 로그인 시 실행.

## 설치 (사내 배포본)

- **macOS**: `oheasy-<버전>-mac-arm64.dmg`(Apple Silicon) 또는 `-x64.dmg`(Intel)를 열어 「오이」(Oheasy.app)를 응용 프로그램으로 끌어 놓습니다. 처음 실행하면 **시스템 설정 → 개인정보 보호 및 보안 → 손쉬운 사용**에서 「오이」를 켜 주세요. 허용 전에는 구석에 앉아 있습니다.
- **Windows**: `oheasy-<버전>-win-x64.exe`(대부분) 또는 `-arm64.exe` 를 실행합니다. 코드 서명이 없어 「Windows의 PC 보호」 창이 뜨면 **추가 정보 → 실행**을 누르세요. 관리자 권한은 필요 없습니다.
- 실행 후 설정 창에서 **구글 계정 연결**을 누르면 브라우저에서 로그인합니다(캘린더 읽기 권한만 요청).

## 개발

```bash
npm install
npm test          # 핵심 로직 단위 테스트 (vitest)
npm run typecheck
npm start         # 빌드 후 실행
OHEASY_DEBUG=1 npm start        # 맨 앞 창 변화를 로그로
OHEASY_TEST_ALERT=1 npm start   # 10초 뒤 테스트 알림
```

로그: macOS `~/Library/Application Support/Oheasy/logs/oheasy.log`, Windows `%APPDATA%\Oheasy\logs\oheasy.log`

### 구글 OAuth 준비

저장소에는 OAuth 클라이언트가 들어 있지 않습니다. 직접 만들어 넣어야 로그인할 수 있습니다.

1. Google Cloud 콘솔에서 프로젝트를 만들고 **Google Calendar API** 를 켭니다.
2. **OAuth 동의 화면**: 사내에서만 쓰면 사용자 유형 「내부」. 범위는 `calendar.events.readonly`, `openid`, `email`.
3. **사용자 인증 정보 → OAuth 클라이언트 ID → 데스크톱 앱**을 만들고 JSON 을 내려받습니다.
4. 그 JSON 을 `config/google-oauth.json` 으로 저장합니다(.gitignore 됨). 배포본을 구우면 앱 안에 함께 들어갑니다.
   개발 중에는 환경 변수 `OHEASY_GOOGLE_CLIENT_ID` · `OHEASY_GOOGLE_CLIENT_SECRET` 로도 됩니다.

### 배포본 만들기

```bash
npm run icons        # 아이콘 다시 그리기 (바꿨을 때만)
npm run dist:mac     # release/ 에 dmg (arm64 · x64). 서명 · 공증 없음 (내 맥에서 시험용)
npm run release:mac  # Developer ID 서명 + 공증 + 스테이플한 dmg (키체인 암호 창 없음)
npm run dist:win     # release/ 에 NSIS 설치 파일 (x64 · arm64). macOS 에서도 만들 수 있다
```

`release:mac` 은 키체인을 쓰지 않습니다. 팀의 Developer ID 인증서를 애플 서버에서 빌려 서명하고(Xcode 클라우드 서명), 공증은 App Store Connect API 키로 받습니다. 필요한 것은 `~/.appstoreconnect/private_keys/AuthKey_<ID>.p8`(Admin 역할) 과 `~/.appstoreconnect/issuer_id.txt` 뿐입니다. 자세한 단계는 `scripts/release-mac.sh` 머리 주석에 있습니다.

## 구조

```
src/core/       OS 와 무관한 순수 로직 (자리 계산 · 일정 해석 · 회의실 · 알림 시점 · 설정) + 테스트
src/main/       Electron 메인: 컨트롤러(상태 기계) · 오버레이 · 캘린더 · 트레이 · 설정 저장
src/main/tracker/  맨 앞 창 추적. native-mac.ts(AX API) · native-win.ts(user32 · dwmapi), koffi 로 호출
src/renderer/   오버레이(오이지 · 말풍선 · 알림 카드)와 설정 창
docs/           기획 · 설계
```

설계 문서: [docs/설계-오이-v1.md](docs/설계-오이-v1.md)

## 기여

[CONTRIBUTING.md](CONTRIBUTING.md) 를 봐 주세요. 버그 · 제안은 이슈로 남겨 주세요. 특히 **어느 앱 창에서 오이지가 이상하게 앉는지**(OS · 앱 이름 · 화면 배율) 알려 주시면 큰 도움이 됩니다.

## 라이선스

[MIT](LICENSE)
