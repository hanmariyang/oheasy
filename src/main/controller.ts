/**
 * 오이 상태 기계 + 알림 예약 + 화면 갱신. 설계 §9.
 *   SEATED/CORNER/DRAG(대기) → RUN(뛰어다님) → BYE(다녀오세요) → 대기
 *   전체 화면 · 숨김 · 화상 알림 끔이면 RUN 대신 OS 알림만.
 */
import { EventEmitter } from 'node:events';
import { Notification, powerMonitor, screen, shell, type Display } from 'electron';
import { meetingKey, meetingKind, nextMeeting } from '../core/events';
import { roomLabel, roomMain, parseRoomName } from '../core/location';
import { alertPhase, fmtLeft, hhmm, secondsLeft } from '../core/schedule';
import { oiSize, planSeat, type Seat } from '../core/seat';
import type { FrontWindow, Meeting } from '../core/types';
import type { AlertView, ChipView, RenderMsg } from '../shared/ipc';
import type { CalendarService } from './calendar';
import { log } from './log';
import type { OverlayManager } from './overlay';
import type { SettingsStore } from './settings-store';
import type { TrackerEvent, WindowTracker } from './tracker/tracker';

const SYNC_MS = 5 * 60_000;
const PRE_SYNC_MS = 150_000; // 알림 2분 반쯤 전에 한 번 더 읽어 시간 · 장소 변경 반영
const BYE_MS = 2_500;
const CHIP_ALWAYS_MS = 60 * 60_000; // 1시간 안의 회의는 말풍선을 늘 보인다

type Mode = 'idle' | 'run' | 'bye';

export class Controller extends EventEmitter {
  private mode: Mode = 'idle';
  private current: { meeting: Meeting; extra: number } | null = null;
  private meetings: Meeting[] = [];
  private test: Meeting | null = null;
  private dismissed = new Set<string>();
  private notified = new Set<string>();
  private byeTimer: NodeJS.Timeout | null = null;
  private lastSync = 0;
  private syncing = false;
  private oiDisplay: number | null = null;
  private lastFrontId: string | null = null;
  hiddenUntil: number | null = null;

  constructor(
    private store: SettingsStore,
    private calendar: CalendarService,
    private tracker: WindowTracker,
    private overlays: OverlayManager,
  ) {
    super();
  }

  start(): void {
    this.tracker.on('change', (e: TrackerEvent) => this.render(e.type === 'front' ? 'jump' : 'ride'));
    this.store.on('change', () => this.render('jump'));
    this.calendar.on('status', (s) => {
      if (!s.signedIn) this.meetings = [];
      this.render('none');
    });
    setInterval(() => this.tick(), 1000);
    setInterval(() => void this.sync(), SYNC_MS);
    powerMonitor.on('resume', () => void this.sync());
    powerMonitor.on('unlock-screen', () => void this.sync());
    this.tracker.start();
    void this.sync();
    this.tick();
  }

  async sync(): Promise<void> {
    if (this.syncing || !this.calendar.status.signedIn) return;
    this.syncing = true;
    try {
      this.meetings = await this.calendar.fetchUpcoming();
      this.lastSync = Date.now();
    } catch (e) {
      log('일정 동기화 실패 (마지막 목록으로 계속)', e);
    } finally {
      this.syncing = false;
      this.tick();
    }
  }

  private list(): Meeting[] {
    return this.test ? [...this.meetings, this.test] : this.meetings;
  }

  /** 1초마다: 다음 회의 · 알림 시작 · 끝 판단 */
  private tick(): void {
    const now = Date.now();
    const s = this.store.value;
    if (this.hiddenUntil && now >= this.hiddenUntil) this.hiddenUntil = null;

    const nx = nextMeeting(this.list(), now, this.dismissed);

    if (this.mode === 'run') {
      const cur = this.current?.meeting;
      if (!cur || this.dismissed.has(meetingKey(cur)) || alertPhase(cur, now, s.leadSeconds) === 'over') {
        if (cur) this.dismissed.add(meetingKey(cur));
        this.toIdle(false);
      }
    } else if (nx) {
      const phase = alertPhase(nx.meeting, now, s.leadSeconds);
      const key = meetingKey(nx.meeting);
      if (phase === 'alert' && !this.notified.has(key)) {
        this.notified.add(key);
        this.begin(nx);
      }
      if (now - this.lastSync > 90_000 && nx.meeting.start - now < PRE_SYNC_MS && nx.meeting.start - now > s.leadSeconds * 1000)
        void this.sync();
    }
    if (this.mode !== 'run') this.current = nx;
    this.render('none');
    this.emit('tick');
  }

  private begin(nx: { meeting: Meeting; extra: number }): void {
    const s = this.store.value;
    const m = nx.meeting;
    const front = this.tracker.current();
    const onlineOnly = meetingKind(m) === 'online';
    const quiet = !!this.hiddenUntil || front?.state === 'fullscreen' || (onlineOnly && !s.onlineAlert);
    if (quiet) {
      // 발표 · 화면 공유 중일 수 있다: 뛰어다니지 않고 OS 알림만
      this.notify(m);
      return;
    }
    this.current = nx;
    this.mode = 'run';
    this.overlays.setAlerting(true);
    log(`알림 시작 (${secondsLeft(m, Date.now())}초 전)`);
  }

  private notify(m: Meeting): void {
    if (!Notification.isSupported()) return;
    const loc = this.locText(m);
    const n = new Notification({
      title: `${hhmm(m.start)} ${m.title} · ${fmtLeft(secondsLeft(m, Date.now()))} 전`,
      body: loc ?? (m.link ? '화상 회의' : '곧 회의가 시작됩니다'),
      silent: false,
    });
    if (m.link) n.on('click', () => void shell.openExternal(m.link!));
    n.show();
  }

  /** 「가는 중!」 · 「확인」 · 오이 클릭 */
  ack(openLink = false): void {
    const m = this.current?.meeting;
    if (this.mode !== 'run' || !m) return;
    if (openLink && m.link && /^https:\/\//i.test(m.link)) void shell.openExternal(m.link);
    this.dismissed.add(meetingKey(m));
    if (m === this.test) this.test = null;
    this.toIdle(true);
  }

  private toIdle(bye: boolean): void {
    this.overlays.setAlerting(false);
    if (this.byeTimer) clearTimeout(this.byeTimer);
    this.mode = bye ? 'bye' : 'idle';
    if (bye) this.byeTimer = setTimeout(() => { this.mode = 'idle'; this.render('jump'); }, BYE_MS);
    this.render('jump');
  }

  /** 설정 · 트레이의 「테스트 알림」: 설정한 시점 그대로, 몇 초 뒤 알림이 시작된다 */
  testAlert(): void {
    const start = Date.now() + (this.store.value.leadSeconds + 3) * 1000;
    this.test = {
      id: `test-${start}`,
      title: '테스트 회의',
      start,
      end: start + 30 * 60_000,
      room: parseRoomName('본관-3-큰회의실 (10)'),
    };
    this.tick();
  }

  hide(ms: number | null): void {
    this.hiddenUntil = ms ? Date.now() + ms : null;
    this.render('jump');
    this.emit('tick');
  }

  setDragPos(displayId: number, x: number, y: number): void {
    const d = screen.getAllDisplays().find((x) => x.id === displayId);
    if (!d) return;
    this.store.set({ dragPos: { ...this.store.value.dragPos, [String(displayId)]: { x, y } } });
    this.oiDisplay = displayId;
  }

  // ---------- 화면 ----------

  private displayFor(front: FrontWindow | null): Display {
    const s = this.store.value;
    if (this.mode === 'run' && this.oiDisplay != null) {
      const d = screen.getAllDisplays().find((x) => x.id === this.oiDisplay);
      if (d) return d;
    }
    if (s.position === 'drag') {
      const id = Object.keys(s.dragPos).find((k) => screen.getAllDisplays().some((d) => String(d.id) === k));
      if (id) return screen.getAllDisplays().find((d) => String(d.id) === id)!;
    }
    if (front && s.position === 'window') {
      const b = front.bounds;
      return screen.getDisplayMatching({ x: b.x, y: b.y, width: b.w, height: b.h });
    }
    return screen.getPrimaryDisplay();
  }

  private locText(m: Meeting): string | undefined {
    if (m.room) return `📍 ${roomLabel(m.room)}`;
    if (m.place) return `📍 ${m.place}`;
    return undefined;
  }

  private chip(now: number): ChipView | null {
    const s = this.store.value;
    if (this.mode === 'bye') return { l1: '다녀오세요! 👋', always: true };
    if (!this.calendar.status.configured) return { l1: '구글 연결 설정이 없어요', l2: '눌러서 설정 열기', always: false };
    if (!this.calendar.status.signedIn) return { l1: '구글 캘린더를 연결해 주세요', l2: '눌러서 설정 열기', always: true };
    const m = this.current?.meeting;
    if (!m) return { l1: '남은 회의가 없어요', always: false };
    const left = m.start - now;
    const extra = this.current!.extra ? ` 외 ${this.current!.extra}건` : '';
    const loc = s.showRoom ? this.locText(m) ?? (m.link ? '💻 화상 회의' : undefined) : undefined;
    return {
      hl: hhmm(m.start),
      l1: `${m.title}${extra} · ${fmtLeft(Math.round(left / 1000))} 뒤`,
      l2: loc,
      always: left < CHIP_ALWAYS_MS,
    };
  }

  private alertView(now: number): AlertView | null {
    if (this.mode !== 'run' || !this.current) return null;
    const { meeting: m, extra } = this.current;
    const kind = meetingKind(m);
    const sec = secondsLeft(m, now);
    let locMain: string | undefined;
    let locSub: string | undefined;
    if (m.room) {
      locMain = roomMain(m.room);
      locSub = [m.room.building, '캘린더에서 예약한 회의실'].filter(Boolean).join(' · ');
    } else if (m.place) {
      locMain = m.place;
      locSub = '캘린더 일정의 장소';
    }
    return {
      time: hhmm(m.start),
      title: m.title,
      extra,
      left: sec > 0 ? fmtLeft(sec) : '지금 시작!',
      kind,
      locMain,
      locSub,
      showRoom: this.store.value.showRoom,
      hasLink: !!m.link,
      started: sec <= 0,
    };
  }

  render(motion: RenderMsg['motion']): void {
    const s = this.store.value;
    const now = Date.now();
    const front = this.tracker.current();
    const frontChanged = (front?.id ?? null) !== this.lastFrontId;
    this.lastFrontId = front?.id ?? null;

    const d = this.displayFor(front);
    const wa = { x: d.workArea.x, y: d.workArea.y, w: d.workArea.width, h: d.workArea.height };
    let seat: Seat = planSeat({
      win: front,
      workArea: wa,
      scale: s.scale,
      position: s.position,
      dragPos: s.dragPos[String(d.id)] ?? null,
    });
    // 맨 앞 창이 다른 화면에 있으면 그 창 화면을 기준으로 다시(위 displayFor 가 이미 맞춤)
    if (this.mode !== 'run') this.oiDisplay = d.id;

    const size = oiSize(s.scale);
    const msg: RenderMsg = {
      visible: !this.hiddenUntil || this.mode === 'run',
      mode: this.mode === 'run' ? 'run' : this.mode === 'bye' ? 'bye' : 'seat',
      seatKind: seat.kind,
      position: s.position,
      x: seat.x - wa.x,
      y: seat.y - wa.y,
      w: size.w,
      h: size.h,
      chipSide: seat.chipSide,
      motion: motion === 'none' && frontChanged ? 'jump' : motion,
      chip: this.chip(now),
      alert: this.alertView(now),
    };
    this.overlays.render(d.id, msg);
  }

  // ---------- 트레이에서 쓰는 요약 ----------

  summary(): { title: string; tooltip: string; alerting: boolean; today: Meeting[] } {
    const now = Date.now();
    const m = this.current?.meeting;
    const alerting = this.mode === 'run';
    let title = '';
    if (m) {
      const left = m.start - now;
      const short = m.title.length > 12 ? m.title.slice(0, 12) + '…' : m.title;
      if (alerting) title = `${short} · ${fmtLeft(Math.max(0, Math.ceil(left / 1000)))}`;
      else if (left < CHIP_ALWAYS_MS) title = `${hhmm(m.start)} ${short} · ${fmtLeft(Math.round(left / 1000))}`;
    }
    const st = this.calendar.status;
    const tooltip = !st.signedIn
      ? '오이 · 구글 캘린더 연결 필요'
      : m
        ? `오이 · 다음: ${hhmm(m.start)} ${m.title}${st.offline ? ' (오프라인)' : ''}`
        : '오이 · 남은 회의 없음';
    const endOfDay = new Date(now);
    endOfDay.setHours(23, 59, 59, 999);
    const today = this.meetings.filter((x) => x.start + 60_000 > now && x.start <= endOfDay.getTime());
    return { title, tooltip, alerting, today };
  }
}
