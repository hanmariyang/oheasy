import { contextBridge, ipcRenderer } from 'electron';
import { CH, type RenderMsg } from '../shared/ipc';

contextBridge.exposeInMainWorld('oi', {
  onRender: (cb: (m: RenderMsg) => void) => ipcRenderer.on(CH.render, (_e, m: RenderMsg) => cb(m)),
  setInteractive: (on: boolean) => ipcRenderer.send(CH.interactive, !!on),
  ack: () => ipcRenderer.send(CH.ack),
  openLink: () => ipcRenderer.send(CH.openLink),
  openSettings: () => ipcRenderer.send(CH.openSettings),
  dragEnd: (x: number, y: number) => ipcRenderer.send(CH.dragEnd, { x, y }),
});
