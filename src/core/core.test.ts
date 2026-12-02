import { describe, expect, it } from 'vitest';
import { isExcluded } from './exclusions';
import { meetingKey, meetingKind, nextMeeting, toMeeting } from './events';
import { findLink, parseRoomName, resolvePlace, roomLabel, roomMain } from './location';
import { alertPhase, fmtLeft, secondsLeft } from './schedule';
import { HIP, OI_BASE_W, oiSize, planSeat } from './seat';
import { DEFAULT_SETTINGS, sanitizeSettings } from './settings';
import type { FrontWindow, Meeting, RawEvent } from './types';

const WA = { x: 0, y: 25, w: 1440, h: 850 }; // 메뉴 막대 25 아래 작업 영역
const win = (b: Partial<FrontWindow['bounds']>, state: FrontWindow['state'] = 'normal'): FrontWindow => ({
  id: '1', pid: 100, appName: 'App', bounds: { x: 100, y: 300, w: 800, h: 500, ...b }, state,
});

describe('planSeat', () => {
  it('창 윗변에 엉덩이를 맞춰 앉는다', () => {
    const s = planSeat({ win: win({}), workArea: WA, scale: 1, position: 'window' });
    const { w, h } = oiSize(1);
    expect(s.kind).toBe('window');
    expect(s.y + h * HIP).toBeCloseTo(300, 0);
    expect(s.x).toBe(Math.round(100 + 800 * 0.7 - w / 2));
    expect(s.chipSide).toBe(false);
  });

  it('최대화 창(윗변 = 작업 영역 꼭대기)이면 구석', () => {
    const s = planSeat({ win: win({ x: 0, y: 25, w: 1440, h: 850 }, 'maximized'), workArea: WA, scale: 1, position: 'window' });
    expect(s).toMatchObject({ kind: 'corner', reason: 'no-room' });
    expect(s.x + s.w).toBe(1440 - 16);
    expect(s.y + s.h).toBe(25 + 850 - 16);
  });

  it('위가 좁으면 말풍선을 옆으로', () => {
    const h = oiSize(1).h;
    const s = planSeat({ win: win({ y: Math.ceil(25 + h * HIP + 10) }), workArea: WA, scale: 1, position: 'window' });
    expect(s).toMatchObject({ kind: 'window', chipSide: true });
  });

  it('크기 160% 이면 같은 창에서도 자리가 모자랄 수 있다', () => {
    const y = 25 + Math.ceil(oiSize(1).h * HIP) + 2;
    expect(planSeat({ win: win({ y }), workArea: WA, scale: 1, position: 'window' }).kind).toBe('window');
    expect(planSeat({ win: win({ y }), workArea: WA, scale: 1.6, position: 'window' }).kind).toBe('corner');
  });

  it('창 없음 · 최소화 · 전체 화면 · 설정 = 구석', () => {
    expect(planSeat({ win: null, workArea: WA, scale: 1, position: 'window' }).reason).toBe('no-window');
    expect(planSeat({ win: win({}, 'minimized'), workArea: WA, scale: 1, position: 'window' }).reason).toBe('minimized');
    expect(planSeat({ win: win({}, 'fullscreen'), workArea: WA, scale: 1, position: 'window' }).reason).toBe('fullscreen');
    expect(planSeat({ win: win({}), workArea: WA, scale: 1, position: 'corner' }).reason).toBe('setting');
  });

  it('좁은 창은 창 안쪽으로, 화면 밖은 화면 안쪽으로 붙인다', () => {
    const s = planSeat({ win: win({ x: 1300, w: 400 }), workArea: WA, scale: 1, position: 'window' });
    expect(s.x + s.w).toBeLessThanOrEqual(1440);
  });

  it('끌어다 놓기 위치는 작업 영역 안으로', () => {
    const s = planSeat({ win: null, workArea: WA, scale: 1, position: 'drag', dragPos: { x: 99999, y: -50 } });
    expect(s.kind).toBe('drag');
    expect(s.x).toBe(1440 - s.w);
    expect(s.y).toBe(25);
  });

  it('크기는 60~160% 로 묶인다', () => {
    expect(oiSize(5).w).toBe(Math.round(OI_BASE_W * 1.6));
    expect(oiSize(0.1).w).toBe(Math.round(OI_BASE_W * 0.6));
  });
});

describe('회의실 이름', () => {
  it('건물-층-이름 (정원)', () => {
    const r = parseRoomName('본관-3-큰회의실 (10)');
    expect(r).toMatchObject({ building: '본관', floor: '3층', name: '큰회의실', capacity: 10 });
    expect(roomMain(r)).toBe('3층 큰회의실');
    expect(roomLabel(r)).toBe('본관 3층 큰회의실');
  });
  it('지하층 · F 표기', () => {
    expect(parseRoomName('Tower-B2-Lab')).toMatchObject({ floor: '지하 2층', name: 'Lab' });
    expect(parseRoomName('HQ-12F-Ocean (6)')).toMatchObject({ building: 'HQ', floor: '12층', name: 'Ocean', capacity: 6 });
  });
  it('규칙에 안 맞으면 이름 그대로', () => {
    expect(parseRoomName('라운지 A (4)')).toMatchObject({ name: '라운지 A', capacity: 4 });
    expect(parseRoomName('회의실')).toMatchObject({ name: '회의실' });
  });
});

describe('장소 · 링크 해석', () => {
  it('예약 회의실이 장소 칸보다 먼저', () => {
    const e: RawEvent = {
      location: '본관-3-큰회의실 (10)',
      attendees: [{ resource: true, displayName: '본관-3-큰회의실 (10)', responseStatus: 'accepted' }],
    };
    expect(resolvePlace(e).room?.name).toBe('큰회의실');
  });
  it('거절한 회의실은 쓰지 않고 장소 칸으로', () => {
    const e: RawEvent = { location: '카페', attendees: [{ resource: true, displayName: 'X-1-A', responseStatus: 'declined' }] };
    expect(resolvePlace(e)).toEqual({ place: '카페' });
  });
  it('장소 칸이 URL 뿐이면 장소 없음', () => {
    expect(resolvePlace({ location: 'https://zoom.us/j/123' })).toEqual({});
  });
  it('링크 우선순위: hangoutLink → conferenceData → 장소 → 설명', () => {
    expect(findLink({ hangoutLink: 'https://meet.google.com/abc', location: 'https://zoom.us/j/1' })?.kind).toBe('meet');
    expect(findLink({ conferenceData: { entryPoints: [{ entryPointType: 'video', uri: 'https://x.zoom.us/j/9' }] } })?.kind).toBe('zoom');
    expect(findLink({ description: '참여: https://teams.microsoft.com/l/meetup-join/xyz 감사합니다' })?.kind).toBe('teams');
    expect(findLink({ description: 'https://example.com 참고' })).toBeUndefined();
  });
});

const ev = (o: Partial<RawEvent> = {}): RawEvent => ({
  id: 'e1', summary: '주간 회의', start: { dateTime: '2026-12-02T14:00:00+09:00' }, end: { dateTime: '2026-12-02T15:00:00+09:00' }, ...o,
});

describe('알릴 일정 고르기', () => {
  it('종일 · 취소 · 거절 · 집중 시간은 뺀다', () => {
    expect(toMeeting(ev())).not.toBeNull();
    expect(toMeeting(ev({ start: { date: '2026-12-02' }, end: { date: '2026-12-03' } }))).toBeNull();
    expect(toMeeting(ev({ status: 'cancelled' }))).toBeNull();
    expect(toMeeting(ev({ attendees: [{ self: true, responseStatus: 'declined' }] }))).toBeNull();
    expect(toMeeting(ev({ eventType: 'focusTime' }))).toBeNull();
  });
  it('알림 종류', () => {
    expect(meetingKind(toMeeting(ev({ attendees: [{ resource: true, displayName: 'A-1-B' }] }))!)).toBe('room');
    expect(meetingKind(toMeeting(ev({ hangoutLink: 'https://meet.google.com/x' }))!)).toBe('online');
    expect(meetingKind(toMeeting(ev({ location: '1층 로비' }))!)).toBe('place');
    expect(meetingKind(toMeeting(ev())!)).toBe('unknown');
  });
  it('다음 회의 + 같은 시각 회의 수, 확인한 회의는 건너뜀', () => {
    const t = Date.parse('2026-12-02T14:00:00+09:00');
    const a: Meeting = { id: 'a', title: 'A', start: t, end: t + 1 };
    const b: Meeting = { id: 'b', title: 'B', start: t, end: t + 1 };
    const c: Meeting = { id: 'c', title: 'C', start: t + 3_600_000, end: t + 1 };
    expect(nextMeeting([c, b, a], t - 1000)).toMatchObject({ extra: 1 });
    expect(nextMeeting([a, b, c], t - 1000, new Set([meetingKey(a), meetingKey(b)]))?.meeting.id).toBe('c');
    expect(nextMeeting([a], t + 61_000)).toBeNull();
  });
});

describe('알림 시점', () => {
  const m: Meeting = { id: 'x', title: 'x', start: 1_000_000, end: 2_000_000 };
  it('before → alert → over (잠자기 후 깨어나도 시각만으로)', () => {
    expect(alertPhase(m, 1_000_000 - 31_000, 30)).toBe('before');
    expect(alertPhase(m, 1_000_000 - 30_000, 30)).toBe('alert');
    expect(alertPhase(m, 1_000_000 + 59_000, 30)).toBe('alert');
    expect(alertPhase(m, 1_000_000 + 61_000, 30)).toBe('over');
  });
  it('남은 시간 표기', () => {
    expect(secondsLeft(m, 1_000_000 - 29_500)).toBe(30);
    expect(fmtLeft(45)).toBe('45초');
    expect(fmtLeft(12 * 60)).toBe('12분');
    expect(fmtLeft(65 * 60)).toBe('1시간 5분');
  });
});

describe('설정 정리', () => {
  it('범위 · 단위 · 잘못된 값', () => {
    const s = sanitizeSettings({ leadSeconds: 33, scale: 1.74, position: 'moon', onlineAlert: 'yes', dragPos: { a: { x: 1.4, y: 2 }, b: 'x' } });
    expect(s.leadSeconds).toBe(35);
    expect(s.scale).toBe(1.6);
    expect(s.position).toBe('window');
    expect(s.onlineAlert).toBe(DEFAULT_SETTINGS.onlineAlert);
    expect(s.dragPos).toEqual({ a: { x: 1, y: 2 } });
    expect(sanitizeSettings({ leadSeconds: 1 }).leadSeconds).toBe(10);
  });
});

describe('제외 창', () => {
  const base = win({});
  it('자기 자신 · 작은 창 · 시스템 UI', () => {
    expect(isExcluded(base, 'darwin', 100)).toBe(true);
    expect(isExcluded({ ...base, bounds: { ...base.bounds, w: 200 } }, 'darwin', 1)).toBe(true);
    expect(isExcluded({ ...base, appName: 'Dock' }, 'darwin', 1)).toBe(true);
    expect(isExcluded({ ...base, className: 'Shell_TrayWnd' }, 'win32', 1)).toBe(true);
    expect(isExcluded(base, 'win32', 1)).toBe(false);
  });
});
