import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { app } from 'electron';

/** 로그는 userData/logs/oheasy.log 에. 일정 제목 · 창 제목은 남기지 않는다(설계 §10-3). */
let file: string | null = null;

export function log(msg: string, err?: unknown): void {
  const line = `[${new Date().toISOString()}] ${msg}${err ? ` :: ${err instanceof Error ? err.message : String(err)}` : ''}`;
  console.log(line);
  try {
    if (!file) {
      const dir = join(app.getPath('userData'), 'logs');
      mkdirSync(dir, { recursive: true });
      file = join(dir, 'oheasy.log');
    }
    appendFileSync(file, line + '\n');
  } catch {
    /* 로그 실패는 무시 */
  }
}
