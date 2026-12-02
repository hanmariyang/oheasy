/**
 * 맨 앞 창 추적기. OS 모듈을 0.08초마다 읽어, 바뀐 것만 알린다.
 * - 좌표를 DIP 로 맞추고(Windows 물리 픽셀 → DIP)
 * - Windows 전체 화면을 화면 크기와 비교해 판단하고
 * - 앉으면 안 되는 창(core/exclusions)을 걸러낸다.
 * OS 모듈을 못 불러오면(지원 안 하는 OS · koffi 실패) 항상 null 을 준다 → 오이는 구석에 앉는다.
 */
import { EventEmitter } from 'node:events';
import { screen } from 'electron';
import { isExcluded } from '../../core/exclusions';
import type { FrontWindow, WinState } from '../../core/types';
import { log } from '../log';
import type { RawFront } from './types';

export type TrackerEvent =
  | { type: 'front'; win: FrontWindow | null }
  | { type: 'bounds'; win: FrontWindow };

const POLL_MS = 80;

export class WindowTracker extends EventEmitter {
  private read: (() => RawFront | null) | null = null;
  private timer: NodeJS.Timeout | null = null;
  private last: FrontWindow | null = null;
  private lastKey = '';
  private failures = 0;

  constructor() {
    super();
    try {
      if (process.platform === 'darwin') this.read = require('./native-mac').readFrontMac;
      else if (process.platform === 'win32') this.read = require('./native-win').readFrontWin;
    } catch (e) {
      log('창 추적 모듈을 불러오지 못했습니다. 구석 자리로 동작합니다.', e);
    }
  }

  get available(): boolean {
    return !!this.read;
  }

  start(): void {
    if (this.timer || !this.read) return;
    this.timer = setInterval(() => this.poll(), POLL_MS);
    this.poll();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  current(): FrontWindow | null {
    return this.last;
  }

  private poll(): void {
    let raw: RawFront | null = null;
    try {
      raw = this.read!();
      this.failures = 0;
    } catch (e) {
      if (++this.failures === 1 || this.failures % 500 === 0) log('맨 앞 창 읽기 실패', e);
    }

    // 자기 자신(설정 창 등)이 앞에 오면 앉아 있던 창을 그대로 둔다
    if (raw && raw.pid === process.pid) return;

    const win = raw ? this.normalize(raw) : null;
    const key = win ? `${win.id}|${win.state}|${win.bounds.x},${win.bounds.y},${win.bounds.w},${win.bounds.h}` : '';
    if (key === this.lastKey) return;

    if (process.env.OHEASY_DEBUG) log(`front: ${win ? `${win.appName} ${win.state} ${win.bounds.x},${win.bounds.y} ${win.bounds.w}x${win.bounds.h}` : '없음'}`);
    const prevId = this.last?.id;
    this.lastKey = key;
    this.last = win;
    if (win && win.id === prevId) this.emit('change', { type: 'bounds', win } satisfies TrackerEvent);
    else this.emit('change', { type: 'front', win } satisfies TrackerEvent);
  }

  private normalize(raw: RawFront): FrontWindow | null {
    if (raw.hidden) return null;
    let r = raw.rect;
    if (raw.physical && process.platform === 'win32') {
      const d = screen.screenToDipRect(null, { x: r.x, y: r.y, width: r.w, height: r.h });
      r = { x: d.x, y: d.y, w: d.width, h: d.height };
    }
    const bounds = { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) };

    let state: WinState = 'normal';
    if (raw.minimized) state = 'minimized';
    else if (raw.fullscreen) state = 'fullscreen';
    else if (raw.maximized) state = 'maximized';
    else if (process.platform === 'win32') {
      // 테두리 없는 전체 화면(발표 · 영상 · 게임): 창 = 화면 전체
      const db = screen.getDisplayMatching({ x: bounds.x, y: bounds.y, width: bounds.w, height: bounds.h }).bounds;
      if (Math.abs(db.x - bounds.x) <= 2 && Math.abs(db.y - bounds.y) <= 2 && Math.abs(db.width - bounds.w) <= 2 && Math.abs(db.height - bounds.h) <= 2)
        state = 'fullscreen';
    }

    const win: FrontWindow = { id: raw.id, pid: raw.pid, appName: raw.appName, className: raw.className, bounds, state };
    return isExcluded(win, process.platform, process.pid) ? null : win;
  }
}
