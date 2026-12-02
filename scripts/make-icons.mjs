// 앱 아이콘 · 트레이 아이콘 PNG 를 외부 도구 없이 그린다 (4x4 슈퍼샘플링 안티앨리어싱).
//   build/icon.png                      앱 아이콘 1024 (electron-builder 가 icns · ico 로 바꾼다)
//   src/assets/icons/trayTemplate*.png  macOS 메뉴 막대 (검정 + 투명, 템플릿 이미지)
//   src/assets/icons/tray*.png          Windows 알림 영역 (컬러)
import { mkdirSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const CRC = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
const crc32 = (buf) => {
  let c = -1;
  for (const b of buf) c = CRC[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
};
function png(w, h, rgba) {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

// ---- 도형 (단위 좌표 0..1) ----
const rrect = (x0, y0, x1, y1, r) => (x, y) => {
  const cx = Math.min(Math.max(x, x0 + r), x1 - r), cy = Math.min(Math.max(y, y0 + r), y1 - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r && x >= x0 && x <= x1 && y >= y0 && y <= y1;
};
const circle = (cx, cy, r) => (x, y) => (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
const ellipse = (cx, cy, rx, ry, rot = 0) => (x, y) => {
  const c = Math.cos(rot), s = Math.sin(rot), dx = x - cx, dy = y - cy;
  const u = dx * c + dy * s, v = -dx * s + dy * c;
  return (u / rx) ** 2 + (v / ry) ** 2 <= 1;
};
const arc = (cx, cy, r, t, a0, a1) => (x, y) => {
  const d = Math.hypot(x - cx, y - cy), a = Math.atan2(y - cy, x - cx);
  return Math.abs(d - r) <= t / 2 && a >= a0 && a <= a1;
};

/** layers: [{ shape, color: [r,g,b,a] | (x,y)=>[r,g,b,a], erase? }] */
function draw(size, layers) {
  const out = Buffer.alloc(size * size * 4);
  const S = 4;
  for (let py = 0; py < size; py++) for (let px = 0; px < size; px++) {
    let r = 0, g = 0, b = 0, a = 0;
    for (let sy = 0; sy < S; sy++) for (let sx = 0; sx < S; sx++) {
      const x = (px + (sx + 0.5) / S) / size, y = (py + (sy + 0.5) / S) / size;
      let cr = 0, cg = 0, cb = 0, ca = 0;
      for (const L of layers) {
        if (!L.shape(x, y)) continue;
        if (L.erase) { ca = 0; continue; }
        const [lr, lg, lb, la] = typeof L.color === 'function' ? L.color(x, y) : L.color;
        const k = la / 255;
        cr = lr * k + cr * (1 - k); cg = lg * k + cg * (1 - k); cb = lb * k + cb * (1 - k);
        ca = la + ca * (1 - k);
      }
      r += cr * (ca / 255); g += cg * (ca / 255); b += cb * (ca / 255); a += ca;
    }
    const n = S * S, i = (py * size + px) * 4;
    const A = a / n;
    out[i] = A ? Math.round(r / n / (A / 255)) : 0;
    out[i + 1] = A ? Math.round(g / n / (A / 255)) : 0;
    out[i + 2] = A ? Math.round(b / n / (A / 255)) : 0;
    out[i + 3] = Math.round(A);
  }
  return png(size, size, out);
}

const hex = (h, a = 255) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), a];
const mix = (c1, c2, t) => c1.map((v, i) => Math.round(v + (c2[i] - v) * t));
const G1 = hex('#6CC05A'), G2 = hex('#3B8636'), DARK = hex('#2F6E2C'), INK = hex('#1D2A1A');

// ---- 앱 아이콘 ----
const icon = draw(1024, [
  { shape: rrect(0.09, 0.09, 0.91, 0.91, 0.2), color: hex('#EAF6E3') },
  { shape: ellipse(0.455, 0.2, 0.075, 0.04, -0.45), color: hex('#7CCB63') },
  { shape: arc(0.53, 0.2, 0.04, 0.018, -3.2, 1.2), color: DARK },
  { shape: rrect(0.375, 0.215, 0.625, 0.84, 0.125), color: DARK },
  { shape: rrect(0.385, 0.225, 0.615, 0.83, 0.115), color: (x) => mix(G1, G2, (x - 0.385) / 0.23) },
  { shape: rrect(0.42, 0.27, 0.45, 0.76, 0.015), color: hex('#B5E3A3', 110) },
  { shape: circle(0.46, 0.45, 0.024), color: INK },
  { shape: circle(0.54, 0.45, 0.024), color: INK },
  { shape: circle(0.467, 0.443, 0.008), color: hex('#FFFFFF') },
  { shape: circle(0.547, 0.443, 0.008), color: hex('#FFFFFF') },
  { shape: ellipse(0.425, 0.505, 0.022, 0.012), color: hex('#F59A9A', 180) },
  { shape: ellipse(0.575, 0.505, 0.022, 0.012), color: hex('#F59A9A', 180) },
  { shape: arc(0.5, 0.475, 0.035, 0.012, 0.35, 2.8), color: INK },
]);

// ---- 트레이: 오이 알약 + 눈 두 개(투명) ----
const pill = [
  { shape: rrect(0.3, 0.06, 0.7, 0.94, 0.2), color: [0, 0, 0, 255] },
  { shape: circle(0.43, 0.38, 0.065), erase: true },
  { shape: circle(0.57, 0.38, 0.065), erase: true },
];
const alertDot = { shape: circle(0.82, 0.18, 0.15), color: [0, 0, 0, 255] };
const colorPill = [
  { shape: rrect(0.28, 0.04, 0.72, 0.96, 0.22), color: DARK },
  { shape: rrect(0.31, 0.07, 0.69, 0.93, 0.19), color: (x) => mix(G1, G2, (x - 0.31) / 0.38) },
  { shape: circle(0.43, 0.38, 0.06), color: [255, 255, 255, 255] },
  { shape: circle(0.57, 0.38, 0.06), color: [255, 255, 255, 255] },
];

mkdirSync('build', { recursive: true });
mkdirSync('src/assets/icons', { recursive: true });
writeFileSync('build/icon.png', icon);
for (const [name, size] of [['', 16], ['@2x', 32]]) {
  writeFileSync(`src/assets/icons/trayTemplate${name}.png`, draw(size, pill));
  writeFileSync(`src/assets/icons/trayAlertTemplate${name}.png`, draw(size, [...pill, alertDot]));
}
writeFileSync('src/assets/icons/tray.png', draw(32, colorPill));
writeFileSync('src/assets/icons/tray-alert.png', draw(32, [...colorPill, { shape: circle(0.8, 0.2, 0.17), color: hex('#9BE15D') }, { shape: circle(0.8, 0.2, 0.17), color: hex('#9BE15D') }]));
console.log('icons written');
