import { contextBridge, ipcRenderer } from 'electron';
import type { Settings } from '../core/types';
import { CH, type SettingsView } from '../shared/ipc';

contextBridge.exposeInMainWorld('oheasy', {
  get: (): Promise<SettingsView> => ipcRenderer.invoke(CH.getView),
  set: (patch: Partial<Settings>): Promise<SettingsView> => ipcRenderer.invoke(CH.set, patch),
  login: (): Promise<{ ok: boolean; error?: string }> => ipcRenderer.invoke(CH.login),
  logout: (): Promise<SettingsView> => ipcRenderer.invoke(CH.logout),
  testAlert: (): Promise<void> => ipcRenderer.invoke(CH.testAlert),
  syncNow: (): Promise<SettingsView> => ipcRenderer.invoke(CH.syncNow),
  openAccessibility: (): Promise<void> => ipcRenderer.invoke(CH.accessibility),
  onView: (cb: (v: SettingsView) => void) => ipcRenderer.on(CH.view, (_e, v: SettingsView) => cb(v)),
});
