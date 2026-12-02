/**
 * 화면(모니터)마다 투명 · 테두리 없음 · 항상 위 · 클릭 통과 창을 하나씩 띄운다. 설계 §7.
 * 창 크기는 그 화면의 workArea(메뉴 막대 · Dock · 작업 표시줄 제외)와 같다.
 */
import { join } from 'node:path';
import { app, BrowserWindow, screen, type Display } from 'electron';
import { CH, type RenderMsg } from '../shared/ipc';

export class OverlayManager {
  private wins = new Map<number, BrowserWindow>();
  private ready = new Set<number>();
  private pending = new Map<number, RenderMsg>();
  private alerting = false;

  constructor(private onReady: () => void) {
    screen.on('display-added', () => this.sync());
    screen.on('display-removed', () => this.sync());
    screen.on('display-metrics-changed', () => this.sync());
  }

  sync(): void {
    const displays = screen.getAllDisplays();
    const ids = new Set(displays.map((d) => d.id));
    for (const [id, w] of this.wins) {
      if (!ids.has(id)) {
        w.destroy();
        this.wins.delete(id);
        this.ready.delete(id);
      }
    }
    for (const d of displays) {
      const w = this.wins.get(d.id);
      if (!w) this.create(d);
      else {
        const b = w.getBounds();
        const a = d.workArea;
        if (b.x !== a.x || b.y !== a.y || b.width !== a.width || b.height !== a.height) w.setBounds(a);
      }
    }
    this.onReady();
  }

  private create(d: Display): void {
    const a = d.workArea;
    const w = new BrowserWindow({
      x: a.x,
      y: a.y,
      width: a.width,
      height: a.height,
      transparent: true,
      backgroundColor: '#00000000',
      frame: false,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      focusable: false,
      skipTaskbar: true,
      hasShadow: false,
      roundedCorners: false,
      show: false,
      alwaysOnTop: true,
      title: '오이',
      webPreferences: {
        preload: join(__dirname, 'preload-overlay.js'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        backgroundThrottling: false,
      },
    });
    w.setIgnoreMouseEvents(true, { forward: true });
    this.applyLevel(w);
    if (process.platform === 'darwin') {
      w.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: false, skipTransformProcessType: true });
    }
    w.webContents.on('did-finish-load', () => {
      this.ready.add(d.id);
      w.showInactive();
      const m = this.pending.get(d.id);
      if (m) w.webContents.send(CH.render, m);
      this.onReady();
    });
    void w.loadFile(join(__dirname, 'renderer', 'overlay.html'));
    this.wins.set(d.id, w);
    if (process.platform === 'darwin') app.dock?.hide();
  }

  private applyLevel(w: BrowserWindow) {
    if (process.platform === 'darwin') w.setAlwaysOnTop(true, this.alerting ? 'screen-saver' : 'floating');
    else w.setAlwaysOnTop(true, 'screen-saver');
  }

  setAlerting(on: boolean): void {
    if (this.alerting === on) return;
    this.alerting = on;
    for (const w of this.wins.values()) this.applyLevel(w);
  }

  /** 한 화면에만 오이를 보이고, 나머지는 숨긴다. */
  render(displayId: number, msg: RenderMsg): void {
    for (const [id, w] of this.wins) {
      const m: RenderMsg = id === displayId ? msg : { ...msg, visible: false, alert: null, chip: null };
      this.pending.set(id, m);
      if (this.ready.has(id) && !w.isDestroyed()) w.webContents.send(CH.render, m);
    }
  }

  fromSender(sender: Electron.WebContents): BrowserWindow | null {
    for (const w of this.wins.values()) if (w.webContents === sender) return w;
    return null;
  }

  displayOf(sender: Electron.WebContents): number | null {
    for (const [id, w] of this.wins) if (w.webContents === sender) return id;
    return null;
  }
}
