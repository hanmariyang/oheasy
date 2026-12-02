import { EventEmitter } from 'node:events';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { app } from 'electron';
import { DEFAULT_SETTINGS, sanitizeSettings } from '../core/settings';
import type { Settings } from '../core/types';
import { log } from './log';

export class SettingsStore extends EventEmitter {
  private file = join(app.getPath('userData'), 'settings.json');
  value: Settings;

  constructor() {
    super();
    let raw: unknown = {};
    try {
      raw = JSON.parse(readFileSync(this.file, 'utf8'));
    } catch {
      /* 처음 실행 */
    }
    this.value = sanitizeSettings(raw, DEFAULT_SETTINGS);
  }

  set(patch: Partial<Settings>): Settings {
    this.value = sanitizeSettings({ ...this.value, ...patch }, this.value);
    try {
      const tmp = this.file + '.tmp';
      writeFileSync(tmp, JSON.stringify(this.value, null, 2));
      renameSync(tmp, this.file);
    } catch (e) {
      log('설정 저장 실패', e);
    }
    this.emit('change', this.value);
    return this.value;
  }
}
