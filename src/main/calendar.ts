/**
 * 구글 캘린더: 로그인(OAuth 데스크톱 앱 + PKCE + 루프백) · 토큰 보관 · 일정 읽기. 설계 §8.
 * 서버 없음. 리프레시 토큰은 safeStorage(맥 키체인 · 윈도우 DPAPI)로 암호화해 userData 에 둔다.
 */
import { createHash, randomBytes } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { app, safeStorage, shell } from 'electron';
import { toMeeting } from '../core/events';
import type { Meeting, RawEvent } from '../core/types';
import { log } from './log';

const SCOPES = [
  'openid',
  'email',
  'https://www.googleapis.com/auth/calendar.events.readonly',
];
const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
const EVENTS_URL = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
const FIELDS =
  'items(id,status,summary,eventType,start,end,location,description,hangoutLink,conferenceData/entryPoints(entryPointType,uri),attendees(self,resource,displayName,email,responseStatus))';
const LOGIN_TIMEOUT_MS = 5 * 60_000;

type OAuthClient = { client_id: string; client_secret?: string };
type Stored = { refresh_token: string; email?: string };

/** 구글 콘솔에서 받은 JSON 을 그대로 넣어도 되도록 { installed: {...} } 모양도 받는다. */
export function loadOAuthClient(): OAuthClient | null {
  const envId = process.env.OHEASY_GOOGLE_CLIENT_ID;
  if (envId) return { client_id: envId, client_secret: process.env.OHEASY_GOOGLE_CLIENT_SECRET };
  const candidates = [
    join(process.resourcesPath ?? '', 'google-oauth.json'),
    join(app.getAppPath(), 'config', 'google-oauth.json'),
    join(app.getPath('userData'), 'google-oauth.json'),
  ];
  for (const p of candidates) {
    try {
      if (!existsSync(p)) continue;
      const j = JSON.parse(readFileSync(p, 'utf8'));
      const c = j.installed ?? j.web ?? j;
      if (typeof c.client_id === 'string') return { client_id: c.client_id, client_secret: c.client_secret };
    } catch (e) {
      log(`OAuth 설정 파일을 읽지 못했습니다: ${p}`, e);
    }
  }
  return null;
}

const b64url = (b: Buffer) => b.toString('base64url');

export type CalendarStatus = {
  configured: boolean;
  signedIn: boolean;
  email?: string;
  lastSync?: number;
  offline: boolean;
  error?: string;
};

export class CalendarService extends EventEmitter {
  private client = loadOAuthClient();
  private tokenFile = join(app.getPath('userData'), 'google-token.bin');
  private stored: Stored | null = null;
  private access: { token: string; exp: number } | null = null;
  private loginAbort: (() => void) | null = null;
  status: CalendarStatus = { configured: !!this.client, signedIn: false, offline: false };

  constructor() {
    super();
    this.stored = this.readToken();
    this.status.signedIn = !!this.stored;
    this.status.email = this.stored?.email;
  }

  private setStatus(p: Partial<CalendarStatus>) {
    this.status = { ...this.status, ...p };
    this.emit('status', this.status);
  }

  private readToken(): Stored | null {
    try {
      if (!existsSync(this.tokenFile) || !safeStorage.isEncryptionAvailable()) return null;
      return JSON.parse(safeStorage.decryptString(readFileSync(this.tokenFile)));
    } catch (e) {
      log('저장된 로그인 정보를 읽지 못했습니다', e);
      return null;
    }
  }

  private writeToken(s: Stored | null) {
    if (!s) return rmSync(this.tokenFile, { force: true });
    if (!safeStorage.isEncryptionAvailable()) throw new Error('이 컴퓨터에서 안전한 저장소를 쓸 수 없습니다');
    writeFileSync(this.tokenFile, safeStorage.encryptString(JSON.stringify(s)), { mode: 0o600 });
  }

  /** 기본 브라우저로 구글 로그인 → 127.0.0.1 로 돌아받기 */
  async login(): Promise<void> {
    if (!this.client) throw new Error('구글 OAuth 설정이 없습니다 (config/google-oauth.json)');
    this.loginAbort?.();
    const verifier = b64url(randomBytes(48));
    const challenge = b64url(createHash('sha256').update(verifier).digest());
    const state = b64url(randomBytes(16));

    const code = await new Promise<{ code: string; redirect: string }>((resolve, reject) => {
      const server = createServer((req, res) => {
        const u = new URL(req.url ?? '/', 'http://127.0.0.1');
        if (u.pathname !== '/') { res.writeHead(404).end(); return; }
        const ok = u.searchParams.get('state') === state && u.searchParams.get('code');
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(
          `<!doctype html><meta charset="utf-8"><title>오이</title><body style="font-family:sans-serif;text-align:center;padding:60px">` +
            (ok ? '<h2>🥒 연결되었습니다</h2><p>이 창을 닫아도 됩니다.</p>' : '<h2>연결하지 못했습니다</h2><p>오이 설정에서 다시 시도해 주세요.</p>'),
        );
        done();
        if (ok) resolve({ code: u.searchParams.get('code')!, redirect });
        else reject(new Error(u.searchParams.get('error') || '로그인이 취소되었습니다'));
      });
      let redirect = '';
      const timer = setTimeout(() => { done(); reject(new Error('로그인 시간이 지났습니다')); }, LOGIN_TIMEOUT_MS);
      const done = () => { clearTimeout(timer); server.close(); this.loginAbort = null; };
      this.loginAbort = () => { done(); reject(new Error('로그인을 다시 시작했습니다')); };
      server.listen(0, '127.0.0.1', () => {
        redirect = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
        const q = new URLSearchParams({
          client_id: this.client!.client_id,
          redirect_uri: redirect,
          response_type: 'code',
          scope: SCOPES.join(' '),
          code_challenge: challenge,
          code_challenge_method: 'S256',
          access_type: 'offline',
          prompt: 'consent',
          state,
        });
        void shell.openExternal(`${AUTH_URL}?${q}`);
      });
    });

    const tok = await this.tokenRequest({
      grant_type: 'authorization_code',
      code: code.code,
      redirect_uri: code.redirect,
      code_verifier: verifier,
    });
    if (!tok.refresh_token) throw new Error('구글이 장기 토큰을 주지 않았습니다. 다시 시도해 주세요');
    const email = emailFromIdToken(tok.id_token);
    this.stored = { refresh_token: tok.refresh_token, email };
    this.writeToken(this.stored);
    this.access = { token: tok.access_token, exp: Date.now() + (tok.expires_in - 60) * 1000 };
    this.setStatus({ signedIn: true, email, error: undefined });
    log('구글 캘린더 연결됨');
  }

  async logout(): Promise<void> {
    const t = this.stored?.refresh_token;
    this.stored = null;
    this.access = null;
    this.writeToken(null);
    this.setStatus({ signedIn: false, email: undefined, lastSync: undefined });
    if (t) await fetch(`${REVOKE_URL}?token=${encodeURIComponent(t)}`, { method: 'POST' }).catch(() => {});
  }

  private async tokenRequest(params: Record<string, string>) {
    const body = new URLSearchParams({ client_id: this.client!.client_id, ...params });
    if (this.client!.client_secret) body.set('client_secret', this.client!.client_secret);
    const r = await fetch(TOKEN_URL, { method: 'POST', body });
    const j = (await r.json().catch(() => ({}))) as Record<string, any>;
    if (!r.ok) {
      const err = new Error(j.error_description || j.error || `토큰 요청 실패 (${r.status})`) as Error & { code?: string };
      err.code = j.error;
      throw err;
    }
    return j as { access_token: string; expires_in: number; refresh_token?: string; id_token?: string };
  }

  private async accessToken(): Promise<string> {
    if (this.access && this.access.exp > Date.now()) return this.access.token;
    if (!this.stored) throw new Error('로그인이 필요합니다');
    try {
      const t = await this.tokenRequest({ grant_type: 'refresh_token', refresh_token: this.stored.refresh_token });
      this.access = { token: t.access_token, exp: Date.now() + (t.expires_in - 60) * 1000 };
      return t.access_token;
    } catch (e) {
      if ((e as { code?: string }).code === 'invalid_grant') {
        // 권한을 거둬들였거나 토큰이 만료됨 → 다시 로그인
        log('구글 로그인이 만료되었습니다');
        await this.logout();
      }
      throw e;
    }
  }

  /** 지금부터 36시간 안의 일정. 실패하면 예외(호출자는 마지막 목록을 계속 쓴다). */
  async fetchUpcoming(now = Date.now()): Promise<Meeting[]> {
    if (!this.client || !this.stored) return [];
    try {
      const token = await this.accessToken();
      const q = new URLSearchParams({
        timeMin: new Date(now - 5 * 60_000).toISOString(),
        timeMax: new Date(now + 36 * 3_600_000).toISOString(),
        singleEvents: 'true',
        orderBy: 'startTime',
        maxResults: '100',
        fields: FIELDS,
      });
      const r = await fetch(`${EVENTS_URL}?${q}`, { headers: { Authorization: `Bearer ${token}` } });
      if (r.status === 401) this.access = null;
      if (!r.ok) throw new Error(`일정 읽기 실패 (${r.status})`);
      const j = (await r.json()) as { items?: RawEvent[] };
      const list = (j.items ?? []).map(toMeeting).filter((m): m is Meeting => !!m);
      this.setStatus({ lastSync: Date.now(), offline: false, error: undefined });
      return list;
    } catch (e) {
      this.setStatus({ offline: true, error: e instanceof Error ? e.message : String(e) });
      throw e;
    }
  }
}

function emailFromIdToken(idToken?: string): string | undefined {
  try {
    if (!idToken) return undefined;
    return JSON.parse(Buffer.from(idToken.split('.')[1]!, 'base64url').toString('utf8')).email;
  } catch {
    return undefined;
  }
}
