import type { FrontWindow, Position, Rect } from './types';

/** 크기 100% 일 때 오이 폭(DIP). 높이는 그림 비율(100:140)을 따른다. */
export const OI_BASE_W = 72;
export const OI_RATIO = 140 / 100;
/** 그림 높이 중 엉덩이(몸 아랫단)의 위치. 이 지점을 창 윗변에 맞춘다. */
export const HIP = 112 / 140;
/** 창 윗변에서 오이가 앉는 가로 위치(창 폭 대비) */
export const SEAT_AT = 0.7;
/** 말풍선이 오이 위에 들어갈 높이 */
export const CHIP_ROOM = 48;
export const CORNER_MARGIN = 16;

export const SCALE_MIN = 0.6;
export const SCALE_MAX = 1.6;

export type SeatKind = 'window' | 'corner' | 'drag';
export type SeatReason = 'setting' | 'no-window' | 'minimized' | 'fullscreen' | 'no-room';

export type Seat = {
  kind: SeatKind;
  /** 오이 상자의 왼쪽 위, 전역 DIP */
  x: number;
  y: number;
  w: number;
  h: number;
  /** 위가 좁아 말풍선을 옆으로 비켜야 하는지 */
  chipSide: boolean;
  reason?: SeatReason;
};

export type SeatInput = {
  win: FrontWindow | null;
  workArea: Rect;
  scale: number;
  position: Position;
  /** 끌어다 놓기 위치 (workArea 기준 상대 좌표) */
  dragPos?: { x: number; y: number } | null;
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function oiSize(scale: number): { w: number; h: number } {
  const s = clamp(Number.isFinite(scale) ? scale : 1, SCALE_MIN, SCALE_MAX);
  const w = Math.round(OI_BASE_W * s);
  return { w, h: Math.round(w * OI_RATIO) };
}

export function cornerSeat(workArea: Rect, size: { w: number; h: number }, reason: SeatReason): Seat {
  return {
    kind: 'corner',
    x: workArea.x + workArea.w - size.w - CORNER_MARGIN,
    y: workArea.y + workArea.h - size.h - CORNER_MARGIN,
    ...size,
    chipSide: false,
    reason,
  };
}

/** 오이가 앉을 자리를 정한다. 설계 §6. */
export function planSeat(i: SeatInput): Seat {
  const size = oiSize(i.scale);
  const wa = i.workArea;

  if (i.position === 'corner') return cornerSeat(wa, size, 'setting');

  if (i.position === 'drag') {
    if (!i.dragPos) return cornerSeat(wa, size, 'setting');
    return {
      kind: 'drag',
      x: wa.x + clamp(i.dragPos.x, 0, Math.max(0, wa.w - size.w)),
      y: wa.y + clamp(i.dragPos.y, 0, Math.max(0, wa.h - size.h)),
      ...size,
      chipSide: i.dragPos.y < CHIP_ROOM,
    };
  }

  const w = i.win;
  if (!w) return cornerSeat(wa, size, 'no-window');
  if (w.state === 'minimized') return cornerSeat(wa, size, 'minimized');
  if (w.state === 'fullscreen') return cornerSeat(wa, size, 'fullscreen');

  const b = w.bounds;
  const y = Math.round(b.y - size.h * HIP);
  // 메뉴 막대 · 화면 꼭대기에 걸리거나(최대화 포함), 창 윗변이 화면 아래로 벗어나면 앉을 자리 없음
  if (y < wa.y || b.y > wa.y + wa.h - 24) return cornerSeat(wa, size, 'no-room');

  let x = b.x + b.w * SEAT_AT - size.w / 2;
  x = clamp(x, b.x, b.x + b.w - size.w);
  x = clamp(x, wa.x, wa.x + wa.w - size.w);

  return { kind: 'window', x: Math.round(x), y, ...size, chipSide: y < wa.y + CHIP_ROOM };
}
