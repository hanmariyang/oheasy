import type { Settings } from '../core/types';
import type { SettingsView } from '../shared/ipc';

type Api = {
  get(): Promise<SettingsView>;
  set(p: Partial<Settings>): Promise<SettingsView>;
  login(): Promise<{ ok: boolean; error?: string }>;
  logout(): Promise<SettingsView>;
  testAlert(): Promise<void>;
  syncNow(): Promise<SettingsView>;
  openAccessibility(): Promise<void>;
  onView(cb: (v: SettingsView) => void): void;
};
const api = (window as unknown as { oheasy: Api }).oheasy;
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const leadLabel = (s: number) => (s >= 60 ? `${Math.floor(s / 60)}분${s % 60 ? ` ${s % 60}초` : ''} 전` : `${s}초 전`);
const scaleLabel = (v: number) => `${v < 0.9 ? '작게' : v <= 1.1 ? '보통' : '크게'} ${Math.round(v * 100)}%`;
const POS_HINT: Record<Settings['position'], string> = {
  window: '지금 쓰는 창의 윗변에 걸터앉아 창을 따라다녀요. 최대화 창이면 구석에서 기다려요.',
  corner: '화면 오른쪽 아래, Dock · 작업 표시줄 바로 위에서 기다려요.',
  drag: '오이지를 끌어서 원하는 자리에 두세요. 화면마다 따로 기억해요.',
};

let busy = false;

function apply(v: SettingsView) {
  const s = v.settings;
  const c = v.calendar;

  $('perm').hidden = v.accessibility !== 'denied';

  const cal = $('calState');
  cal.className = 'cal' + (c.signedIn ? ' on' : '');
  cal.textContent = !c.configured
    ? '구글 연결 설정이 없어요 (README 의 「구글 OAuth 준비」 참고)'
    : c.signedIn
      ? `연결됨${c.email ? ` · ${c.email}` : ''}${c.offline ? ' · 오프라인' : ''}${c.lastSync ? ` · ${new Date(c.lastSync).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })} 동기화` : ''}`
      : '연결 안 됨';
  $('calErr').hidden = !c.error;
  $('calErr').textContent = c.error ?? '';
  $<HTMLButtonElement>('bLogin').hidden = c.signedIn;
  $<HTMLButtonElement>('bLogin').disabled = !c.configured || busy;
  $('bSync').hidden = !c.signedIn;
  $('bLogout').hidden = !c.signedIn;

  $<HTMLInputElement>('lead').value = String(s.leadSeconds);
  $('leadVal').textContent = leadLabel(s.leadSeconds);
  $<HTMLInputElement>('online').checked = s.onlineAlert;
  $<HTMLInputElement>('room').checked = s.showRoom;
  for (const b of $('pos').querySelectorAll<HTMLButtonElement>('button')) b.classList.toggle('on', b.dataset.v === s.position);
  $('posHint').textContent = POS_HINT[s.position];
  if (s.position === 'window' && v.accessibility === 'denied') $('posHint').textContent += ' (권한 허용 전에는 구석에 있어요)';
  if (!v.trackerAvailable && s.position === 'window') $('posHint').textContent = '이 컴퓨터에서는 창 위치를 읽을 수 없어 구석에 있어요.';
  $<HTMLInputElement>('scale').value = String(s.scale);
  $('scaleVal').textContent = scaleLabel(s.scale);
  $<HTMLInputElement>('login').checked = s.launchAtLogin;
  $('foot').textContent = `오이 ${v.version} · ${v.platform === 'darwin' ? 'macOS' : v.platform === 'win32' ? 'Windows' : v.platform}`;
}

const set = async (p: Partial<Settings>) => apply(await api.set(p));

$<HTMLInputElement>('lead').addEventListener('input', (e) => {
  $('leadVal').textContent = leadLabel(Number((e.target as HTMLInputElement).value));
});
$<HTMLInputElement>('lead').addEventListener('change', (e) => void set({ leadSeconds: Number((e.target as HTMLInputElement).value) }));
$<HTMLInputElement>('scale').addEventListener('input', (e) => {
  const v = Number((e.target as HTMLInputElement).value);
  $('scaleVal').textContent = scaleLabel(v);
  void set({ scale: v }); // 움직이는 대로 바로 크기가 바뀐다
});
$<HTMLInputElement>('online').addEventListener('change', (e) => void set({ onlineAlert: (e.target as HTMLInputElement).checked }));
$<HTMLInputElement>('room').addEventListener('change', (e) => void set({ showRoom: (e.target as HTMLInputElement).checked }));
$<HTMLInputElement>('login').addEventListener('change', (e) => void set({ launchAtLogin: (e.target as HTMLInputElement).checked }));
for (const b of $('pos').querySelectorAll<HTMLButtonElement>('button'))
  b.addEventListener('click', () => void set({ position: b.dataset.v as Settings['position'] }));

$('bLogin').addEventListener('click', async () => {
  busy = true;
  $('bLogin').textContent = '브라우저에서 로그인해 주세요…';
  $<HTMLButtonElement>('bLogin').disabled = true;
  const r = await api.login();
  busy = false;
  $('bLogin').textContent = '구글 계정 연결';
  if (!r.ok) { $('calErr').hidden = false; $('calErr').textContent = r.error ?? '연결하지 못했습니다'; }
  apply(await api.get());
});
$('bLogout').addEventListener('click', async () => apply(await api.logout()));
$('bSync').addEventListener('click', async () => apply(await api.syncNow()));
$('bTest').addEventListener('click', () => void api.testAlert());
$('bPerm').addEventListener('click', () => void api.openAccessibility());

api.onView(apply);
void api.get().then(apply);
