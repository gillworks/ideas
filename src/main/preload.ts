import { contextBridge, ipcRenderer } from 'electron';
const names = ['load', 'commit', 'saveFile', 'unfurl', 'openExternal', 'revealFile', 'snapshot', 'listHistory', 'getHistory', 'exportText', 'backup', 'setTheme', 'dataPath'];
const api: Record<string, any> = Object.fromEntries(names.map(n => [n, (...a: any[]) => ipcRenderer.invoke(n, ...a)]));
api.onMenu = (cb: (c: string) => void) => { const f = (_: any, c: string) => cb(c); ipcRenderer.on('menu', f); return () => ipcRenderer.off('menu', f); };
contextBridge.exposeInMainWorld('api', api);
