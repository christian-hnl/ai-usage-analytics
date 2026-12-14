import { contextBridge, ipcRenderer } from 'electron';
import type { AppState, Settings } from '../src/core/types';

const api = {
  getState: (): Promise<AppState> => ipcRenderer.invoke('state:get'),
  refresh: (): Promise<AppState> => ipcRenderer.invoke('state:refresh'),
  setSettings: (patch: Partial<Settings>): Promise<AppState> => ipcRenderer.invoke('settings:set', patch),
  setAccountKey: (id: string, key: string | null): Promise<{ ok: boolean; error: string | null }> => ipcRenderer.invoke('account:key', id, key),
  setProviderKey: (provider: 'openai' | 'cursor', key: string | null): Promise<{ ok: boolean; error: string | null }> => ipcRenderer.invoke('provider:key', provider, key),
  setStatusline: (id: string, on: boolean): Promise<{ ok: boolean; error: string | null }> => ipcRenderer.invoke('account:statusline', id, on),
  syncLogin: (url: string): Promise<{ ok: boolean; error: string | null }> => ipcRenderer.invoke('sync:login', url),
  setReviewKey: (key: string | null): Promise<{ ok: boolean; error: string | null }> => ipcRenderer.invoke('reviewkey:set', key),
  setSync: (url: string | null, token: string | null): Promise<{ ok: boolean; error: string | null }> => ipcRenderer.invoke('sync:set', url, token),
  runReview: (): Promise<AppState> => ipcRenderer.invoke('review:run'),
  openDashboard: (view?: string) => ipcRenderer.invoke('window:dashboard', view),
  hidePopover: () => ipcRenderer.invoke('window:hidePopover'),
  /** Meldet die Höhe, die der Popover-Inhalt braucht; das Fenster passt sich an. */
  fitPopover: (height: number) => ipcRenderer.invoke('window:fitPopover', height),
  quit: () => ipcRenderer.invoke('app:quit'),
  checkUpdate: (): Promise<AppState> => ipcRenderer.invoke('update:check'),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  openExternal: (url: string) => ipcRenderer.invoke('shell:open', url),
  importClaudeExport: (): Promise<{ ok: boolean; error: string | null; info?: string }> => ipcRenderer.invoke('chat:import'),
  pairExtension: (on: boolean): Promise<{ ok: boolean; error: string | null; code?: string }> => ipcRenderer.invoke('chat:pair', on),
  clearClaudeAi: (): Promise<{ ok: boolean; error: string | null }> => ipcRenderer.invoke('chat:clear'),
  onState: (cb: (s: AppState) => void) => {
    const h = (_: unknown, s: AppState) => cb(s);
    ipcRenderer.on('state', h);
    return () => { ipcRenderer.removeListener('state', h); };
  },
  onNavigate: (cb: (view: string) => void) => {
    const h = (_: unknown, v: string) => cb(v);
    ipcRenderer.on('navigate', h);
    return () => { ipcRenderer.removeListener('navigate', h); };
  },
};

contextBridge.exposeInMainWorld('tracker', api);
export type TrackerApi = typeof api;
