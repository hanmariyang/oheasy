/**
 * Windows 맨 앞 창 읽기: user32 · dwmapi 를 koffi 로 직접 부른다. 권한이 필요 없다.
 * 창 제목 · 내용은 읽지 않는다. 위치(물리 픽셀) · 상태 · 창 클래스명만.
 */
import koffi from 'koffi';
import type { RawFront } from './types';

const user32 = koffi.load('user32.dll');
const dwmapi = koffi.load('dwmapi.dll');

const RECT = koffi.struct('RECT', { left: 'int32_t', top: 'int32_t', right: 'int32_t', bottom: 'int32_t' });

const GetForegroundWindow = user32.func('void* __stdcall GetForegroundWindow()');
const GetWindowThreadProcessId = user32.func('uint32_t __stdcall GetWindowThreadProcessId(void* hwnd, _Out_ uint32_t* pid)');
const IsZoomed = user32.func('bool __stdcall IsZoomed(void* hwnd)');
const IsIconic = user32.func('bool __stdcall IsIconic(void* hwnd)');
const IsWindowVisible = user32.func('bool __stdcall IsWindowVisible(void* hwnd)');
const GetWindowLongW = user32.func('int32_t __stdcall GetWindowLongW(void* hwnd, int index)');
const GetClassNameW = user32.func('int __stdcall GetClassNameW(void* hwnd, void* buf, int max)');
const GetWindowRect = user32.func('bool __stdcall GetWindowRect(void* hwnd, _Out_ RECT* rect)');
const DwmRect = dwmapi.func('DwmGetWindowAttribute', 'int32_t', ['void*', 'uint32_t', koffi.out(koffi.pointer(RECT)), 'uint32_t']);
const DwmInt = dwmapi.func('DwmGetWindowAttribute', 'int32_t', ['void*', 'uint32_t', koffi.out(koffi.pointer('int32_t')), 'uint32_t']);

const GWL_EXSTYLE = -20;
const WS_EX_TOOLWINDOW = 0x80;
const DWMWA_EXTENDED_FRAME_BOUNDS = 9;
const DWMWA_CLOAKED = 14;

type R = { left: number; top: number; right: number; bottom: number };

export function readFrontWin(): RawFront | null {
  const hwnd = GetForegroundWindow();
  if (!hwnd) return null;

  const pid = [0];
  GetWindowThreadProcessId(hwnd, pid);

  // 보이지 않는 크기 조절 테두리(약 7px)를 뺀 실제 창 테두리. 실패하면 GetWindowRect.
  let r = {} as R;
  if (DwmRect(hwnd, DWMWA_EXTENDED_FRAME_BOUNDS, r, 16) !== 0) {
    r = {} as R;
    if (!GetWindowRect(hwnd, r)) return null;
  }

  const buf = Buffer.alloc(512);
  const n = GetClassNameW(hwnd, buf, 256);
  const className = n > 0 ? buf.toString('utf16le', 0, n * 2) : '';

  const cloaked = [0];
  DwmInt(hwnd, DWMWA_CLOAKED, cloaked, 4);
  const toolWindow = (GetWindowLongW(hwnd, GWL_EXSTYLE) & WS_EX_TOOLWINDOW) !== 0;

  return {
    id: `w${koffi.address(hwnd).toString()}`,
    pid: pid[0]!,
    appName: className,
    className,
    rect: { x: r.left, y: r.top, w: r.right - r.left, h: r.bottom - r.top },
    physical: true,
    minimized: IsIconic(hwnd),
    maximized: IsZoomed(hwnd),
    fullscreen: false,
    hidden: !IsWindowVisible(hwnd) || cloaked[0] !== 0 || toolWindow,
  };
}
