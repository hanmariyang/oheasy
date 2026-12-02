import type { LinkKind, RawEvent, Room } from './types';

/**
 * Google Workspace 회의실 이름 「건물-층-이름 (정원)」 을 나눈다.
 * 예: "본관-3-큰회의실 (10)" → 본관 / 3층 / 큰회의실 / 10
 *     "Tower-B2-Lab"        → Tower / 지하 2층 / Lab
 * 규칙에 맞지 않으면 이름 그대로 쓴다.
 */
export function parseRoomName(raw: string): Room {
  const s = raw.trim();
  const m = s.match(/^(.+?)-(B?\d+)(?:F|층)?-(.+?)(?:\s*\((\d+)\))?\s*$/i);
  if (m) {
    const fl = m[2]!.toUpperCase();
    return {
      building: m[1]!.trim(),
      floor: fl.startsWith('B') ? `지하 ${fl.slice(1)}층` : `${fl}층`,
      name: m[3]!.trim(),
      capacity: m[4] ? Number(m[4]) : undefined,
      raw: s,
    };
  }
  const cap = s.match(/^(.*?)\s*\((\d+)\)\s*$/);
  return { name: cap ? cap[1]!.trim() : s, capacity: cap ? Number(cap[2]) : undefined, raw: s };
}

/** 크게 보여 줄 줄: "3층 큰회의실" */
export function roomMain(r: Room): string {
  return [r.floor, r.name].filter(Boolean).join(' ');
}

/** 한 줄 요약: "본관 3층 큰회의실" */
export function roomLabel(r: Room): string {
  return [r.building, r.floor, r.name].filter(Boolean).join(' ');
}

const URL_RE = /https?:\/\/[^\s<>"')]+/gi;

export function linkKind(url: string): LinkKind {
  if (/meet\.google\.com/i.test(url)) return 'meet';
  if (/zoom\.(us|com)/i.test(url)) return 'zoom';
  if (/teams\.(microsoft|live)\.com/i.test(url)) return 'teams';
  return 'other';
}

function findMeetingUrl(text?: string): string | undefined {
  if (!text) return undefined;
  for (const u of text.match(URL_RE) ?? []) if (linkKind(u) !== 'other') return u;
  return undefined;
}

/** 화상 회의 링크: hangoutLink → conferenceData(video) → 장소 · 설명 안의 Meet/Zoom/Teams 주소 */
export function findLink(e: RawEvent): { url: string; kind: LinkKind } | undefined {
  const url =
    e.hangoutLink ||
    e.conferenceData?.entryPoints?.find((p) => p.entryPointType === 'video' && p.uri)?.uri ||
    findMeetingUrl(e.location) ||
    findMeetingUrl(e.description);
  return url ? { url, kind: linkKind(url) } : undefined;
}

/** 회의실 위치: ① 예약한 회의실(resource) ② 장소 칸(URL 은 장소로 보지 않음). 설계 §8-4. */
export function resolvePlace(e: RawEvent): { room?: Room; place?: string } {
  const res = e.attendees?.find(
    (a) => a.resource && a.responseStatus !== 'declined' && (a.displayName || a.email),
  );
  if (res) return { room: parseRoomName(res.displayName || res.email!) };
  const place = (e.location ?? '').replace(URL_RE, '').replace(/\s{2,}/g, ' ').replace(/^[\s,;·]+|[\s,;·]+$/g, '');
  return place ? { place } : {};
}
