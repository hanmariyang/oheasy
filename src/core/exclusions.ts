import type { FrontWindow } from './types';

/** 이보다 작은 창에는 앉지 않는다(팝업 · 툴팁 · 작은 대화상자) */
export const MIN_W = 320;
export const MIN_H = 200;

/** macOS: 시스템 UI 앱 (AXTitle 기준) */
const MAC_APPS = new Set([
  'Dock', 'SystemUIServer', 'Control Center', '제어 센터', 'Notification Center', '알림 센터',
  'Spotlight', 'Window Server', 'loginwindow', 'screencaptureui', 'Screenshot', '스크린샷',
]);

/** Windows: 바탕화면 · 작업 표시줄 · 시작 메뉴 등 (창 클래스명 기준) */
const WIN_CLASSES = new Set([
  'Progman', 'WorkerW', 'Shell_TrayWnd', 'Shell_SecondaryTrayWnd', 'Windows.UI.Core.CoreWindow',
  'NotifyIconOverflowWindow', 'TopLevelWindowForOverflowXamlIsland', 'XamlExplorerHostIslandWindow',
  'ForegroundStaging', 'MultitaskingViewFrame', 'TaskSwitcherWnd', 'XamlWindow', '#32768',
]);

/** 앉으면 안 되는 창인지. 설계 §5-4. */
export function isExcluded(w: FrontWindow, platform: NodeJS.Platform | string, selfPid: number): boolean {
  if (w.pid === selfPid) return true;
  if (w.state !== 'minimized' && (w.bounds.w < MIN_W || w.bounds.h < MIN_H)) return true;
  if (platform === 'darwin') return MAC_APPS.has(w.appName);
  if (platform === 'win32') return !!w.className && WIN_CLASSES.has(w.className);
  return false;
}
