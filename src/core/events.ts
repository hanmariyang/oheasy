import { findLink, resolvePlace } from './location';
import type { Meeting, RawEvent } from './types';

/** 알리지 않는 일정 종류 */
const SKIP_TYPES = new Set(['focusTime', 'outOfOffice', 'workingLocation', 'birthday', 'fromGmail']);

/** 구글 일정 → 알릴 회의. 알리지 않을 일정이면 null. 설계 §8-3. */
export function toMeeting(e: RawEvent): Meeting | null {
  if (!e.id || e.status === 'cancelled') return null;
  if (!e.start?.dateTime || !e.end?.dateTime) return null; // 종일 일정
  if (e.eventType && SKIP_TYPES.has(e.eventType)) return null;
  if (e.attendees?.find((a) => a.self)?.responseStatus === 'declined') return null;

  const start = Date.parse(e.start.dateTime);
  const end = Date.parse(e.end.dateTime);
  if (!Number.isFinite(start)) return null;

  const link = findLink(e);
  return {
    id: e.id,
    title: (e.summary ?? '').trim() || '(제목 없음)',
    start,
    end: Number.isFinite(end) ? end : start,
    ...resolvePlace(e),
    ...(link ? { link: link.url, linkKind: link.kind } : {}),
  };
}

export const meetingKey = (m: Meeting) => `${m.id}@${m.start}`;

/** 시작 후 이 시간까지는 알림 대상으로 본다 */
export const GRACE_MS = 60_000;

/** 다음에 알릴 회의. 같은 시각에 여럿이면 첫 번째 + 나머지 수. */
export function nextMeeting(
  list: Meeting[],
  now: number,
  dismissed: ReadonlySet<string> = new Set(),
): { meeting: Meeting; extra: number } | null {
  const live = list
    .filter((m) => m.start + GRACE_MS > now && !dismissed.has(meetingKey(m)))
    .sort((a, b) => a.start - b.start);
  const first = live[0];
  if (!first) return null;
  return { meeting: first, extra: live.filter((m) => m.start === first.start).length - 1 };
}

/** 회의실 · 링크로 알림 종류를 정한다. 설계 §8-4 표. */
export function meetingKind(m: Meeting): 'room' | 'online' | 'place' | 'unknown' {
  if (m.room) return 'room';
  if (m.link) return 'online';
  if (m.place) return 'place';
  return 'unknown';
}
