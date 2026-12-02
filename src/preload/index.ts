import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { NovaApi, SystemStats } from '@shared/types'

// The only bridge between the UI and the system. Every call is a narrow, typed IPC request.
const api: NovaApi = {
  getConfig: () => ipcRenderer.invoke('config:get'),
  saveConfig: (config) => ipcRenderer.invoke('config:save', config),
  launch: (itemId) => ipcRenderer.invoke('item:launch', itemId),
  reveal: (itemId) => ipcRenderer.invoke('item:reveal', itemId),
  scanApps: (force) => ipcRenderer.invoke('apps:scan', force),
  scanGames: (force) => ipcRenderer.invoke('games:scan', force),
  pickPaths: (kind) => ipcRenderer.invoke('paths:pick', kind),
  pickImage: () => ipcRenderer.invoke('image:pick'),
  fetchFavicon: (url) => ipcRenderer.invoke('favicon:fetch', url),
  onStats: (callback) => {
    const listener = (_e: IpcRendererEvent, stats: SystemStats): void => callback(stats)
    ipcRenderer.on('stats:update', listener)
    ipcRenderer.send('stats:subscribe', true)
    return () => {
      ipcRenderer.removeListener('stats:update', listener)
      ipcRenderer.send('stats:subscribe', false)
    }
  },
  setStatsActive: (active) => ipcRenderer.send('stats:active', active),
  getNotes: () => ipcRenderer.invoke('notes:get'),
  saveNotes: (data) => ipcRenderer.invoke('notes:save', data),
  saveNotesSync: (data) => {
    ipcRenderer.sendSync('notes:save-sync', data)
  },
  getAppInfo: () => ipcRenderer.invoke('app:info'),
  openDataFolder: () => ipcRenderer.invoke('app:open-data-folder'),
  backupExport: () => ipcRenderer.invoke('backup:export'),
  backupChooseRestore: () => ipcRenderer.invoke('backup:choose-restore'),
  backupApplyRestore: () => ipcRenderer.invoke('backup:apply-restore')
}

contextBridge.exposeInMainWorld('api', api)
