/**
 * macOS 맨 앞 창 읽기: 손쉬운 사용(AX) API 를 koffi 로 직접 부른다.
 * 창 제목 · 내용은 읽지 않는다. 위치 · 크기 · 상태 · 앱 이름만.
 * 좌표는 포인트 단위, 주 화면 왼쪽 위 기준이라 Electron DIP 와 같다.
 */
import koffi from 'koffi';
import type { RawFront } from './types';

const CF = koffi.load('/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation');
const AS = koffi.load('/System/Library/Frameworks/ApplicationServices.framework/ApplicationServices');

const CGPoint = koffi.struct('CGPoint', { x: 'double', y: 'double' });
const CGSize = koffi.struct('CGSize', { width: 'double', height: 'double' });

const kUTF8 = 0x08000100;
const CFStringCreateWithCString = CF.func('void* CFStringCreateWithCString(void* alloc, const char* s, uint32_t enc)');
const CFStringGetCString = CF.func('bool CFStringGetCString(void* s, void* buf, long size, uint32_t enc)');
const CFRelease = CF.func('void CFRelease(void* cf)');
const CFEqual = CF.func('bool CFEqual(void* a, void* b)');
const CFGetTypeID = CF.func('unsigned long CFGetTypeID(void* cf)');
const CFBooleanGetTypeID = CF.func('unsigned long CFBooleanGetTypeID()');
const CFStringGetTypeID = CF.func('unsigned long CFStringGetTypeID()');
const CFBooleanGetValue = CF.func('bool CFBooleanGetValue(void* b)');

const AXUIElementCreateSystemWide = AS.func('void* AXUIElementCreateSystemWide()');
const AXUIElementCopyAttributeValue = AS.func(
  'int AXUIElementCopyAttributeValue(void* el, void* attr, _Out_ void** value)',
);
const AXUIElementGetPid = AS.func('int AXUIElementGetPid(void* el, _Out_ int* pid)');
const AXUIElementSetMessagingTimeout = AS.func('int AXUIElementSetMessagingTimeout(void* el, float sec)');
const AXValueGetPoint = AS.func('AXValueGetValue', 'bool', ['void*', 'int', koffi.out(koffi.pointer(CGPoint))]);
const AXValueGetSize = AS.func('AXValueGetValue', 'bool', ['void*', 'int', koffi.out(koffi.pointer(CGSize))]);
const kAXValueCGPointType = 1;
const kAXValueCGSizeType = 2;

const BOOL_T = CFBooleanGetTypeID();
const STR_T = CFStringGetTypeID();

const attrs = new Map<string, unknown>();
const A = (name: string) => {
  let s = attrs.get(name);
  if (!s) attrs.set(name, (s = CFStringCreateWithCString(null, name, kUTF8)));
  return s;
};

const system = AXUIElementCreateSystemWide();
// 멈춘 앱 때문에 메인 스레드가 오래 막히지 않도록
AXUIElementSetMessagingTimeout(system, 0.1);

/** 성공하면 CF 객체(호출자가 CFRelease), 아니면 null */
function copyAttr(el: unknown, name: string): unknown | null {
  const out: unknown[] = [null];
  const err = AXUIElementCopyAttributeValue(el, A(name), out);
  return err === 0 && out[0] ? out[0] : null;
}

function withAttr<T>(el: unknown, name: string, f: (v: unknown) => T, d: T): T {
  const v = copyAttr(el, name);
  if (!v) return d;
  try {
    return f(v);
  } finally {
    CFRelease(v);
  }
}

const cfBool = (v: unknown) => CFGetTypeID(v) === BOOL_T && CFBooleanGetValue(v);
function cfString(v: unknown): string {
  if (CFGetTypeID(v) !== STR_T) return '';
  const buf = Buffer.alloc(512);
  return CFStringGetCString(v, buf, buf.length, kUTF8) ? buf.toString('utf8', 0, buf.indexOf(0)) : '';
}

// 같은 창인지는 CFEqual 로 판단한다(AXUIElement 는 읽을 때마다 새 객체).
let prevWin: unknown = null;
let prevId = 0;

export function readFrontMac(): RawFront | null {
  const app = copyAttr(system, 'AXFocusedApplication');
  if (!app) return null;
  try {
    const pidOut = [0];
    AXUIElementGetPid(app, pidOut);
    const win = copyAttr(app, 'AXFocusedWindow');
    if (!win) return null;

    let id: number;
    let keep = false; // true 면 이 창 객체를 prevWin 으로 보관하므로 해제하지 않는다
    if (prevWin && CFEqual(prevWin, win)) {
      id = prevId;
    } else {
      if (prevWin) CFRelease(prevWin);
      prevWin = win;
      keep = true;
      id = ++prevId;
    }

    try {
      const pos = withAttr(win, 'AXPosition', (v) => { const p = {} as { x: number; y: number }; return AXValueGetPoint(v, kAXValueCGPointType, p) ? p : null; }, null);
      const size = withAttr(win, 'AXSize', (v) => { const s = {} as { width: number; height: number }; return AXValueGetSize(v, kAXValueCGSizeType, s) ? s : null; }, null);
      if (!pos || !size) return null;
      return {
        id: `m${id}`,
        pid: pidOut[0]!,
        appName: withAttr(app, 'AXTitle', cfString, ''),
        rect: { x: pos.x, y: pos.y, w: size.width, h: size.height },
        minimized: withAttr(win, 'AXMinimized', cfBool, false),
        fullscreen: withAttr(win, 'AXFullScreen', cfBool, false),
        maximized: false,
        physical: false,
      };
    } finally {
      if (!keep) CFRelease(win);
    }
  } finally {
    CFRelease(app);
  }
}
