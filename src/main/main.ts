import { join } from 'node:path';
import { app, BrowserWindow, ipcMain, Menu, nativeImage, shell, systemPreferences, Tray } from 'electron';
import { fmtLeft, hhmm } from '../core/schedule';
import type { Settings } from '../core/types';
import { CH, type SettingsView } from '../shared/ipc';
import { CalendarService } from './calendar';
import { Controller } from './controller';
import { log } from './log';
import { OverlayManager } from './overlay';
import { SettingsStore } from './settings-store';
import { WindowTracker } from './tracker/tracker';

const isMac = process.platform === 'darwin';

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.setAppUserModelId('co.teamsparta.oheasy');
  app.on('second-instance', () => openSettings());
  // 창을 모두 닫아도 상주한다
  app.on('window-all-closed', () => {});
  void app.whenReady().then(boot);
}

let store: SettingsStore;
let calendar: CalendarService;
let tracker: WindowTracker;
let overlays: OverlayManager;
let ctl: Controller;
let tray: Tray | null = null;
let settingsWin: BrowserWindow | null = null;

function accessibility(): SettingsView['accessibility'] {
  if (!isMac) return 'not-needed';
  return systemPreferences.isTrustedAccessibilityClient(false) ? 'granted' : 'denied';
}

function view(): SettingsView {
  return {
    settings: store.value,
    calendar: calendar.status,
    platform: process.platform,
    accessibility: accessibility(),
    trackerAvailable: tracker.available,
    version: app.getVersion(),
    hiddenUntil: ctl.hiddenUntil,
  };
}

function pushView() {
  if (settingsWin && !settingsWin.isDestroyed()) settingsWin.webContents.send(CH.view, view());
}

async function boot() {
  if (isMac) app.dock?.hide();
  log(`오이 ${app.getVersion()} 시작 (${process.platform}/${process.arch})`);

  store = new SettingsStore();
  calendar = new CalendarService();
  tracker = new WindowTracker();
  overlays = new OverlayManager(() => ctl?.render('jump'));
  ctl = new Controller(store, calendar, tracker, overlays);

  applyLoginItem(store.value.launchAtLogin);
  store.on('change', (s: Settings) => { applyLoginItem(s.launchAtLogin); pushView(); });
  calendar.on('status', () => { pushView(); updateTray(); });

  wireIpc();
  overlays.sync();
  ctl.start();
  ctl.on('tick', updateTray);
  createTray();

  // 맥: 손쉬운 사용 권한이 없으면 창 위에 못 앉는다. 허용되면 저절로 다시 읽는다.
  if (isMac && accessibility() === 'denied') {
    const t = setInterval(() => {
      if (accessibility() === 'granted') { clearInterval(t); log('손쉬운 사용 권한 허용됨'); pushView(); }
    }, 3000);
  }

  if (process.env.OHEASY_TEST_ALERT) { store.set({ leadSeconds: 10 }); ctl.testAlert(); return; } // 개발용: 바로 테스트 알림
  if (!calendar.status.signedIn || (isMac && accessibility() === 'denied')) openSettings();
}

function applyLoginItem(on: boolean) {
  if (!app.isPackaged) return; // 개발 중에는 등록하지 않는다
  try {
    app.setLoginItemSettings({ openAtLogin: on });
  } catch (e) {
    log('로그인 시 실행 설정 실패', e);
  }
}

function wireIpc() {
  ipcMain.on(CH.interactive, (e, on: unknown) => {
    overlays.fromSender(e.sender)?.setIgnoreMouseEvents(!on, { forward: true });
  });
  ipcMain.on(CH.ack, () => ctl.ack(false));
  ipcMain.on(CH.openLink, () => ctl.ack(true));
  ipcMain.on(CH.openSettings, () => openSettings());
  ipcMain.on(CH.dragEnd, (e, p: unknown) => {
    const id = overlays.displayOf(e.sender);
    const pt = p as { x?: unknown; y?: unknown };
    if (id != null && typeof pt?.x === 'number' && typeof pt?.y === 'number') ctl.setDragPos(id, pt.x, pt.y);
  });

  ipcMain.handle(CH.getView, () => view());
  ipcMain.handle(CH.set, (_e, patch: Partial<Settings>) => { store.set(patch); return view(); });
  ipcMain.handle(CH.login, async () => {
    try {
      await calendar.login();
      await ctl.sync();
      return { ok: true };
    } catch (e) {
      log('구글 로그인 실패', e);
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  });
  ipcMain.handle(CH.logout, async () => { await calendar.logout(); return view(); });
  ipcMain.handle(CH.testAlert, () => { ctl.testAlert(); });
  ipcMain.handle(CH.syncNow, async () => { await ctl.sync(); return view(); });
  ipcMain.handle(CH.accessibility, () => {
    if (!isMac) return;
    systemPreferences.isTrustedAccessibilityClient(true); // 시스템 안내창
    void shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility');
  });
}

function openSettings() {
  if (settingsWin && !settingsWin.isDestroyed()) {
    settingsWin.show();
    settingsWin.focus();
    return;
  }
  settingsWin = new BrowserWindow({
    width: 420,
    height: 860,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    title: '오이 설정',
    show: false,
    backgroundColor: '#F3F5EE',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, 'preload-settings.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  settingsWin.setMenu(null);
  settingsWin.once('ready-to-show', () => settingsWin?.show());
  settingsWin.on('closed', () => {
    settingsWin = null;
    if (isMac) app.dock?.hide();
  });
  // 외부 링크는 기본 브라우저로
  settingsWin.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  void settingsWin.loadFile(join(__dirname, 'renderer', 'settings.html'));
}

// ---------- 트레이 ----------

function trayIcon(alerting: boolean) {
  const dir = join(__dirname, 'icons');
  if (isMac) {
    const img = nativeImage.createFromPath(join(dir, alerting ? 'trayAlertTemplate.png' : 'trayTemplate.png'));
    img.setTemplateImage(true);
    return img;
  }
  return nativeImage.createFromPath(join(dir, alerting ? 'tray-alert.png' : 'tray.png'));
}

let lastTray = '';
function createTray() {
  tray = new Tray(trayIcon(false));
  tray.setToolTip('오이');
  if (!isMac) tray.on('click', () => openSettings());
  updateTray();
}

function updateTray() {
  if (!tray) return;
  const s = ctl.summary();
  const key = `${s.title}|${s.tooltip}|${s.alerting}|${s.today.map((m) => m.id + m.start).join()}|${ctl.hiddenUntil}`;
  if (key === lastTray) return;
  lastTray = key;

  tray.setImage(trayIcon(s.alerting));
  if (isMac) tray.setTitle(s.title ? ` ${s.title}` : '');
  tray.setToolTip(s.title ? `${s.tooltip}\n${s.title}` : s.tooltip);

  const todayItems = s.today.length
    ? s.today.slice(0, 12).map((m) => ({ label: `${hhmm(m.start)}  ${m.title}`, enabled: false }))
    : [{ label: '남은 회의 없음', enabled: false }];
  const hidden = !!ctl.hiddenUntil;
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: s.tooltip.replace(/^오이 · /, ''), enabled: false },
      { type: 'separator' },
      { label: '오늘 남은 회의', submenu: todayItems },
      { label: '설정…', click: () => openSettings() },
      { label: '테스트 알림 보기', click: () => ctl.testAlert() },
      { label: '지금 동기화', click: () => void ctl.sync() },
      hidden
        ? { label: `다시 보이기 (${fmtLeft(Math.round((ctl.hiddenUntil! - Date.now()) / 1000))} 남음)`, click: () => ctl.hide(null) }
        : { label: '오이 1시간 숨기기', click: () => ctl.hide(60 * 60_000) },
      { type: 'separator' },
      { label: '오이 종료', role: 'quit' },
    ]),
  );
}
