import type { RenderMsg } from '../shared/ipc';

type Api = {
  onRender(cb: (m: RenderMsg) => void): void;
  setInteractive(on: boolean): void;
  ack(): void;
  openLink(): void;
  openSettings(): void;
  dragEnd(x: number, y: number): void;
};
const api = (window as unknown as { oi: Api }).oi;

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const oi = $('oi');
const alertEl = $('alert');
let last: RenderMsg | null = null;

// ---- 클릭 통과: 오이 · 말풍선 · 알림 카드 위에서만 마우스를 받는다 ----
let interactive = false;
function setInteractive(on: boolean) {
  if (on === interactive) return;
  interactive = on;
  api.setInteractive(on);
}
document.addEventListener('mousemove', (e) => {
  if (dragging) return;
  const el = document.elementFromPoint(e.clientX, e.clientY);
  setInteractive(!!el?.closest('[data-hit]'));
});
document.addEventListener('mouseleave', () => { if (!dragging) setInteractive(false); });

// ---- 화면 갱신 ----
api.onRender((m) => {
  last = m;
  document.body.classList.toggle('run', m.visible && m.mode === 'run');
  oi.hidden = !m.visible;
  if (!m.visible) { alertEl.hidden = true; setInteractive(false); return; }

  oi.dataset.mood = m.mode === 'run' ? 'panic' : 'calm';
  oi.classList.toggle('run', m.mode === 'run');
  oi.classList.toggle('sit', m.mode !== 'run' && m.seatKind === 'window');
  oi.classList.toggle('chip-side', m.chipSide);
  oi.classList.toggle('corner', m.seatKind === 'corner');
  oi.style.width = `${m.w}px`;

  if (!dragging) {
    oi.classList.toggle('t-jump', m.motion === 'jump');
    oi.classList.toggle('t-ride', m.motion === 'ride');
    oi.classList.toggle('riding', m.motion === 'ride' && m.seatKind === 'window');
    if (m.motion !== 'ride') oi.classList.remove('riding');
    const nx = `${m.x}px`, ny = `${m.y}px`;
    if (oi.style.left !== nx || oi.style.top !== ny) {
      if (m.motion === 'jump' && oi.style.left) { oi.classList.remove('jump'); void oi.offsetWidth; oi.classList.add('jump'); }
      oi.style.left = nx;
      oi.style.top = ny;
    }
  }
  clearTimeout(rideTimer);
  rideTimer = window.setTimeout(() => oi.classList.remove('riding'), 250);

  renderChip(m);
  renderAlert(m);
});
let rideTimer = 0;

function renderChip(m: RenderMsg) {
  const c = m.chip;
  const chip = $('chip');
  chip.hidden = !c;
  if (!c) return;
  $('chipHl').textContent = c.hl ?? '';
  $('chipL1').textContent = c.l1;
  $('chipL2').textContent = c.l2 ?? '';
  oi.classList.toggle('chip-hover', !c.always);
}

function renderAlert(m: RenderMsg) {
  const a = m.alert;
  alertEl.hidden = !a;
  if (!a) return;
  const online = a.kind === 'online';
  $('aKicker').textContent = a.started ? '⏰ 회의가 시작됐어요' : online ? '💻 화상 회의 입장할 시간' : '🏃 회의실로 이동할 시간';
  $('aTime').textContent = a.time;
  $('aTitle').textContent = a.title;
  $('aExtra').textContent = a.extra ? `외 ${a.extra}건` : '';
  $('aLeft').textContent = a.left;

  const showLoc = a.showRoom && !!a.locMain;
  $('aLoc').hidden = !showLoc;
  $('aLocMain').textContent = a.locMain ?? '';
  $('aLocSub').textContent = a.locSub ?? '';
  $('aMsg').textContent =
    !a.showRoom || online ? (online ? '화상 회의' : '') : a.kind === 'unknown' ? '장소 미정 · 캘린더 일정에 회의실이 없어요' : '';

  // 회의실이 있으면 「가는 중!」이 주 단추, 링크는 보조. 화상 회의만 있으면 「링크 열기」가 주 단추.
  $('bGo').hidden = online;
  $('bLink').hidden = !a.hasLink;
  $('bLink').className = online ? 'btn-link' : 'btn-sub';
  $('bOk').hidden = !online;
}

$('bGo').addEventListener('click', () => api.ack());
$('bOk').addEventListener('click', () => api.ack());
$('bLink').addEventListener('click', () => api.openLink());

// ---- 오이 누르기 · 끌기 ----
let dragging = false;
let down: { x: number; y: number; ox: number; oy: number; moved: boolean } | null = null;
const hop = oi.querySelector('.hop') as HTMLElement;

hop.addEventListener('pointerdown', (e) => {
  down = { x: e.clientX, y: e.clientY, ox: oi.offsetLeft, oy: oi.offsetTop, moved: false };
  hop.setPointerCapture(e.pointerId);
});
hop.addEventListener('pointermove', (e) => {
  if (!down || !last) return;
  const dx = e.clientX - down.x, dy = e.clientY - down.y;
  if (!down.moved && Math.hypot(dx, dy) < 5) return;
  if (last.position !== 'drag' || last.mode === 'run') return;
  down.moved = true;
  dragging = true;
  oi.classList.add('dragging');
  oi.classList.remove('t-jump', 't-ride');
  const maxX = window.innerWidth - oi.offsetWidth, maxY = window.innerHeight - oi.offsetHeight;
  oi.style.left = `${Math.min(maxX, Math.max(0, down.ox + dx))}px`;
  oi.style.top = `${Math.min(maxY, Math.max(0, down.oy + dy))}px`;
});
hop.addEventListener('pointerup', () => {
  if (!down) return;
  const wasDrag = down.moved;
  down = null;
  if (wasDrag) {
    dragging = false;
    oi.classList.remove('dragging');
    api.dragEnd(oi.offsetLeft, oi.offsetTop);
    return;
  }
  if (last?.mode === 'run') api.ack();
  else api.openSettings();
});
$('chip').addEventListener('click', () => { if (last?.mode !== 'run') api.openSettings(); });
