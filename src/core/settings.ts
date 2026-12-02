import { SCALE_MAX, SCALE_MIN } from './seat';
import type { Position, Settings } from './types';

export const LEAD_MIN = 10;
export const LEAD_MAX = 180;

export const DEFAULT_SETTINGS: Settings = {
  version: 1,
  leadSeconds: 30,
  onlineAlert: true,
  showRoom: true,
  position: 'window',
  dragPos: {},
  scale: 1,
  character: 'oi',
  launchAtLogin: true,
};

const POSITIONS: Position[] = ['window', 'corner', 'drag'];

const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);
const step = (v: number, lo: number, hi: number, s: number) =>
  Math.min(hi, Math.max(lo, Math.round(v / s) * s));

/** 파일 · IPC 로 들어온 값을 믿지 않고 범위 안으로 정리한다. */
export function sanitizeSettings(input: unknown, base: Settings = DEFAULT_SETTINGS): Settings {
  const i = (input && typeof input === 'object' ? input : {}) as Partial<Record<keyof Settings, unknown>>;
  const dragPos: Settings['dragPos'] = {};
  const dp = i.dragPos ?? base.dragPos;
  if (dp && typeof dp === 'object') {
    for (const [k, v] of Object.entries(dp as Record<string, unknown>)) {
      const p = v as { x?: unknown; y?: unknown };
      if (p && typeof p.x === 'number' && typeof p.y === 'number' && Number.isFinite(p.x) && Number.isFinite(p.y))
        dragPos[k] = { x: Math.round(p.x), y: Math.round(p.y) };
    }
  }
  return {
    version: 1,
    leadSeconds: step(num(i.leadSeconds, base.leadSeconds), LEAD_MIN, LEAD_MAX, 5),
    onlineAlert: bool(i.onlineAlert, base.onlineAlert),
    showRoom: bool(i.showRoom, base.showRoom),
    position: POSITIONS.includes(i.position as Position) ? (i.position as Position) : base.position,
    dragPos,
    scale: Math.round(step(num(i.scale, base.scale), SCALE_MIN, SCALE_MAX, 0.1) * 10) / 10,
    character: typeof i.character === 'string' && /^[a-z0-9-]{1,32}$/.test(i.character) ? i.character : base.character,
    launchAtLogin: bool(i.launchAtLogin, base.launchAtLogin),
  };
}
