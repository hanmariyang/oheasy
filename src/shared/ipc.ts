import type { Position, Settings } from '../core/types';
import type { CalendarStatus } from '../main/calendar';

/** 알림 카드에 보일 내용. 문자열은 렌더러가 textContent 로만 넣는다(일정 제목은 남이 쓴 글). */
export type AlertView = {
  time: string;
  title: string;
  extra: number;
  left: string;
  kind: 'room' | 'online' | 'place' | 'unknown';
  locMain?: string;
  locSub?: string;
  showRoom: boolean;
  hasLink: boolean;
  started: boolean;
};

export type ChipView = { hl?: string; l1: string; l2?: string; always: boolean };

/** 메인 → 오버레이 */
export type RenderMsg = {
  visible: boolean;
  mode: 'seat' | 'run' | 'bye';
  seatKind: 'window' | 'corner' | 'drag';
  position: Position;
  /** 오이 상자 왼쪽 위 · 크기 (오버레이 창 기준 DIP) */
  x: number;
  y: number;
  w: number;
  h: number;
  chipSide: boolean;
  motion: 'jump' | 'ride' | 'none';
  chip: ChipView | null;
  alert: AlertView | null;
};

/** 메인 → 설정 창 */
export type SettingsView = {
  settings: Settings;
  calendar: CalendarStatus;
  platform: NodeJS.Platform;
  accessibility: 'granted' | 'denied' | 'not-needed';
  trackerAvailable: boolean;
  version: string;
  hiddenUntil: number | null;
};

export const CH = {
  render: 'oi:render',
  interactive: 'oi:interactive',
  ack: 'oi:ack',
  openLink: 'oi:open-link',
  dragEnd: 'oi:drag-end',
  openSettings: 'oi:open-settings',
  view: 'settings:view',
  getView: 'settings:get',
  set: 'settings:set',
  login: 'settings:login',
  logout: 'settings:logout',
  testAlert: 'settings:test-alert',
  accessibility: 'settings:accessibility',
  syncNow: 'settings:sync',
} as const;
