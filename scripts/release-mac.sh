#!/usr/bin/env bash
# 공증까지 마친 macOS dmg 를 release/ 에 만든다 (업로드는 하지 않는다).
#
# 필요한 것 (저장소에 적지 않는다):
#   - 키체인의 「Developer ID Application」 인증서
#   - notarytool 키체인 프로파일:  xcrun notarytool store-credentials <이름>
# 환경 변수:
#   APPLE_TEAM_ID         팀 ID (필수)
#   OHEASY_NOTARY_PROFILE 프로파일 이름 (기본 oheasy-notary)
#   CSC_NAME              서명 인증서 이름 (없으면 electron-builder 가 자동으로 고른다)
set -euo pipefail
cd "$(dirname "$0")/.."

PROFILE="${OHEASY_NOTARY_PROFILE:-oheasy-notary}"
: "${APPLE_TEAM_ID:?APPLE_TEAM_ID 를 지정하세요}"

if ! xcrun notarytool history --keychain-profile "$PROFILE" >/dev/null 2>&1; then
  echo "공증 자격증명 프로파일 '$PROFILE' 이 없습니다. 먼저:"
  echo "  xcrun notarytool store-credentials $PROFILE"
  exit 1
fi

VERSION="$(node -p "require('./package.json').version")"

echo "▸ 빌드"
npm run build

echo "▸ 패키징 + .app 서명 · 공증"
export APPLE_KEYCHAIN_PROFILE="$PROFILE"
npx electron-builder --mac --publish never -c.mac.notarize=true

for ARCH in arm64 x64; do
  DMG="release/oheasy-${VERSION}-mac-${ARCH}.dmg"
  [ -f "$DMG" ] || { echo "dmg 가 없습니다: $DMG"; exit 1; }
  # electron-builder 는 .app 만 공증한다. dmg 도 서명 · 공증 · 스테이플해야 첫 실행 경고가 없다.
  IDENTITY="${CSC_NAME:-$(security find-identity -v -p codesigning | awk -F'"' '/Developer ID Application/{print $2; exit}')}"
  echo "▸ $DMG 서명 · 공증"
  codesign --sign "$IDENTITY" --timestamp --force "$DMG"
  xcrun notarytool submit "$DMG" --keychain-profile "$PROFILE" --wait
  xcrun stapler staple "$DMG"
done

echo "완료: release/oheasy-${VERSION}-mac-*.dmg"
