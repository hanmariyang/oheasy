/** 화면 좌표. DIP(논리 픽셀), 주 화면 왼쪽 위가 (0,0). */
export type Rect = { x: number; y: number; w: number; h: number };

export type WinState = 'normal' | 'maximized' | 'fullscreen' | 'minimized';

/** 맨 앞 창. 창 내용 · 제목은 담지 않는다(개인정보). */
export type FrontWindow = {
  id: string;
  pid: number;
  appName: string;
  className?: string;
  bounds: Rect;
  state: WinState;
};

export type Position = 'window' | 'corner' | 'drag';

export type Settings = {
  version: 1;
  leadSeconds: number;
  onlineAlert: boolean;
  showRoom: boolean;
  position: Position;
  /** 화면 ID 별 끌어다 놓은 위치 (화면 workArea 기준 상대 좌표) */
  dragPos: Record<string, { x: number; y: number }>;
  scale: number;
  character: string;
  launchAtLogin: boolean;
};

export type Room = {
  building?: string;
  floor?: string;
  name: string;
  capacity?: number;
  raw: string;
};

export type LinkKind = 'meet' | 'zoom' | 'teams' | 'other';

export type Meeting = {
  id: string;
  title: string;
  start: number;
  end: number;
  room?: Room;
  place?: string;
  link?: string;
  linkKind?: LinkKind;
};

/** 구글 캘린더 events.list 항목 중 쓰는 필드만. */
export type RawEvent = {
  id?: string;
  status?: string;
  summary?: string;
  eventType?: string;
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
  location?: string;
  description?: string;
  hangoutLink?: string;
  conferenceData?: { entryPoints?: { entryPointType?: string; uri?: string }[] };
  attendees?: {
    self?: boolean;
    resource?: boolean;
    displayName?: string;
    email?: string;
    responseStatus?: string;
  }[];
};
