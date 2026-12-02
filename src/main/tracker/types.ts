/** OS 모듈이 돌려주는 날것의 맨 앞 창. 좌표 변환 · 제외 판단은 tracker.ts 가 한다. */
export type RawFront = {
  id: string;
  pid: number;
  appName: string;
  className?: string;
  /** physical=true 면 물리 픽셀(Windows), 아니면 DIP(macOS) */
  rect: { x: number; y: number; w: number; h: number };
  physical: boolean;
  minimized: boolean;
  maximized: boolean;
  /** macOS 는 AXFullScreen 으로 바로 안다. Windows 는 tracker.ts 가 화면 크기와 비교해 정한다. */
  fullscreen: boolean;
  /** Windows: 도구 창 · 다른 데스크톱에 숨은 창이라 앉으면 안 됨 */
  hidden?: boolean;
};
