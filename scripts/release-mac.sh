#!/usr/bin/env bash
# 공증까지 마친 macOS dmg (arm64 · x64) 를 release/ 에 만든다 (업로드는 하지 않는다).
#
# 키체인을 쓰지 않는다 (암호 창이 뜨지 않게):
#   - 서명: 애플 서버가 보관하는 팀의 Developer ID 인증서(클라우드 서명).
#     Electron 앱을 Xcode 아카이브 모양으로 감싸 `xcodebuild -exportArchive` (method developer-id) 로 서명받는다.
#     Xcode 는 기존 서명의 권한(entitlements) · 런타임 강화 표시를 그대로 두고 인증서만 바꿔 찍으므로,
#     먼저 임시 서명(-)으로 권한 · 런타임 강화를 넣어 둔다.
#   - 공증: App Store Connect API 키(.p8). notarytool 프로파일이 필요 없다.
#
# 필요한 파일 (저장소에 넣지 않는다):
#   ~/.appstoreconnect/private_keys/AuthKey_<ID>.p8   API 키 (Admin 역할)
#   ~/.appstoreconnect/issuer_id.txt                  API 발급자 ID
#   ~/.appstoreconnect/key_id.txt                     API 키 ID
# 환경 변수로 바꿀 수 있다: ASC_KEY_ID · ASC_KEY_PATH · ASC_ISSUER_ID · APPLE_TEAM_ID · ARCHS
set -euo pipefail
cd "$(dirname "$0")/.."

# 팀 ID 는 서명된 앱마다 찍혀 나가는 공개 값이다
TEAM="${APPLE_TEAM_ID:-94C6X7LGU7}"
# 키 ID: 환경 변수 → ~/.appstoreconnect/key_id.txt (공개 저장소라 값을 적지 않는다)
ASC_KEY_ID="${ASC_KEY_ID:-$(cat "$HOME/.appstoreconnect/key_id.txt" 2>/dev/null || true)}"
[ -n "$ASC_KEY_ID" ] || { echo "ASC_KEY_ID 를 주거나 ~/.appstoreconnect/key_id.txt 에 키 ID 를 적어 주세요"; exit 1; }
ASC_KEY_PATH="${ASC_KEY_PATH:-$HOME/.appstoreconnect/private_keys/AuthKey_${ASC_KEY_ID}.p8}"
ASC_ISSUER_ID="${ASC_ISSUER_ID:-$(cat "$HOME/.appstoreconnect/issuer_id.txt")}"
ARCHS="${ARCHS:-arm64 x64}"
ENT="build/entitlements.mac.plist"
NOTARY=(--key "$ASC_KEY_PATH" --key-id "$ASC_KEY_ID" --issuer "$ASC_ISSUER_ID")

[ -f "$ASC_KEY_PATH" ] || { echo "API 키가 없습니다: $ASC_KEY_PATH"; exit 1; }
[ -f config/google-oauth.json ] || echo "⚠️  config/google-oauth.json 이 없습니다. 이 배포본으로는 구글 로그인이 안 됩니다."

VERSION="$(node -p "require('./package.json').version")"
APPID="$(awk '/^appId:/{print $2}' electron-builder.yml)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

echo "▸ 빌드"
npm run build

for ARCH in $ARCHS; do
  echo "━━ $ARCH"
  OUTDIR="release/mac"; [ "$ARCH" = arm64 ] && OUTDIR="release/mac-arm64"
  rm -rf "$OUTDIR"
  echo "▸ 패키징 (서명 없이)"
  CSC_IDENTITY_AUTO_DISCOVERY=false npx electron-builder --mac dir --"$ARCH" --publish never -c.mac.identity=null

  ARC="$WORK/$ARCH/Oheasy.xcarchive"
  APP="$ARC/Products/Applications/Oheasy.app"
  mkdir -p "$ARC/Products/Applications"
  ditto "$OUTDIR/Oheasy.app" "$APP"

  echo "▸ 임시 서명 (권한 · 런타임 강화 넣기)"
  # 낱개 실행 파일 · 라이브러리 (koffi.node 등) → 프레임워크 → 도우미 앱 → 본 앱 (안쪽부터)
  while IFS= read -r f; do
    codesign -f -s - --options runtime "$f"
  done < <(find "$APP/Contents" -type f \( -name "*.node" -o -name "*.dylib" -o -perm -u+x \) -not -path "*/Frameworks/*.framework/*" -not -path "*/Frameworks/*.app/*" -not -path "*/Contents/MacOS/*" \
             -exec sh -c 'file "$1" | grep -q Mach-O' _ {} \; -print)
  # 프레임워크 안의 도우미 실행 파일 (crashpad · ShipIt · app_shim_loader): 런타임 강화가 없으면 공증에서 떨어진다
  while IFS= read -r f; do
    codesign -f -s - --options runtime "$f"
  done < <(find "$APP"/Contents/Frameworks/*.framework/Versions/A/Helpers "$APP"/Contents/Frameworks/*.framework/Versions/A/Resources \
             -type f -perm -u+x -exec sh -c 'file "$1" | grep -q Mach-O' _ {} \; -print 2>/dev/null)
  for f in "$APP"/Contents/Frameworks/*.framework; do codesign -f -s - --options runtime "$f"; done
  for h in "$APP"/Contents/Frameworks/*.app; do codesign -f -s - --options runtime --entitlements "$ENT" "$h"; done
  codesign -f -s - --options runtime --entitlements "$ENT" "$APP"

  cat > "$ARC/Info.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>ApplicationProperties</key><dict>
<key>ApplicationPath</key><string>Applications/Oheasy.app</string>
<key>CFBundleIdentifier</key><string>$APPID</string>
<key>CFBundleShortVersionString</key><string>$VERSION</string>
<key>CFBundleVersion</key><string>$VERSION</string>
<key>SigningIdentity</key><string>Developer ID Application</string>
<key>Team</key><string>$TEAM</string>
</dict>
<key>ArchiveVersion</key><integer>2</integer>
<key>CreationDate</key><date>$(date -u +%Y-%m-%dT%H:%M:%SZ)</date>
<key>Name</key><string>Oheasy</string>
<key>SchemeName</key><string>Oheasy</string>
</dict></plist>
EOF
  cat > "$WORK/$ARCH/export.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>method</key><string>developer-id</string>
<key>teamID</key><string>$TEAM</string>
<key>signingStyle</key><string>automatic</string>
<key>destination</key><string>export</string>
</dict></plist>
EOF

  echo "▸ Developer ID 서명 (클라우드)"
  xcodebuild -exportArchive -archivePath "$ARC" -exportPath "$WORK/$ARCH/out" -exportOptionsPlist "$WORK/$ARCH/export.plist" \
    -allowProvisioningUpdates -authenticationKeyPath "$ASC_KEY_PATH" -authenticationKeyID "$ASC_KEY_ID" -authenticationKeyIssuerID "$ASC_ISSUER_ID" \
    | grep -E "EXPORT|error" || true
  SIGNED="$WORK/$ARCH/out/Oheasy.app"
  [ -d "$SIGNED" ] || { echo "서명된 앱이 없습니다"; exit 1; }
  codesign --verify --deep --strict "$SIGNED"
  # 안쪽 Mach-O 가 하나라도 Developer ID 가 아니면 공증에서 떨어진다
  BAD=0
  while IFS= read -r f; do
    # 출력을 먼저 받아 둔다 (grep -q 가 일찍 닫으면 pipefail 때문에 멀쩡해도 실패로 읽힌다)
    INFO="$(codesign -dv --verbose=2 "$f" 2>&1 || true)"
    [[ "$INFO" == *"Authority=Developer ID Application"* ]] || { echo "서명 빠짐: $f"; BAD=1; }
  done < <(find "$SIGNED" -type f -exec sh -c 'file "$1" | grep -q Mach-O' _ {} \; -print)
  [ "$BAD" = 0 ] || exit 1

  echo "▸ dmg"
  DMG="release/oheasy-${VERSION}-mac-${ARCH}.dmg"
  rm -f "$DMG" "$DMG.blockmap"
  CSC_IDENTITY_AUTO_DISCOVERY=false npx electron-builder --mac dmg --"$ARCH" --publish never --prepackaged "$SIGNED" -c.mac.identity=null
  [ -f "$DMG" ] || { echo "dmg 가 없습니다: $DMG"; exit 1; }

  echo "▸ 공증 (몇 분 걸립니다)"
  OUT="$(xcrun notarytool submit "$DMG" "${NOTARY[@]}" --wait --output-format json)"
  echo "$OUT"
  STATUS="$(node -e 'console.log(JSON.parse(process.argv[1]).status)' "$OUT")"
  if [ "$STATUS" != "Accepted" ]; then
    xcrun notarytool log "$(node -e 'console.log(JSON.parse(process.argv[1]).id)' "$OUT")" "${NOTARY[@]}"
    exit 1
  fi
  xcrun stapler staple "$DMG"
  xcrun stapler validate "$DMG"
done

echo "완료: release/oheasy-${VERSION}-mac-*.dmg"
