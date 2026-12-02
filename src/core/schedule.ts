import { GRACE_MS } from './events';
import type { Meeting } from './types';

export type Phase = 'before' | 'alert' | 'over';

/** 지금이 이 회의의 어느 구간인지. 잠자기에서 깨어난 경우도 시각만으로 판단한다. 설계 §9-1. */
export function alertPhase(m: Meeting, now: number, leadSeconds: number): Phase {
  const leftMs = m.start - now;
  if (leftMs > leadSeconds * 1000) return 'before';
  if (leftMs > -GRACE_MS) return 'alert';
  return 'over';
}

export function secondsLeft(m: Meeting, now: number): number {
  return Math.max(0, Math.ceil((m.start - now) / 1000));
}

/** 12분 · 45초 · 1시간 5분 */
export function fmtLeft(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  if (s < 60) return `${s}초`;
  const min = Math.ceil(s / 60);
  if (min < 60) return `${min}분`;
  const h = Math.floor(min / 60);
  const r = min % 60;
  return r ? `${h}시간 ${r}분` : `${h}시간`;
}

export function hhmm(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
