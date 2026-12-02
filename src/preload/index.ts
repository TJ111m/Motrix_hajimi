import { contextBridge, ipcRenderer } from 'electron'
import type { HajimiApi } from '../shared/types'

const api: HajimiApi = {
  getInfo: () => ipcRenderer.invoke('hajimi:getInfo'),
  getFreeSpace: (dir) => ipcRenderer.invoke('hajimi:getFreeSpace', dir),
  chooseDirectory: (current) =>
    ipcRenderer.invoke('hajimi:chooseDirectory', current),
  start: (options) => ipcRenderer.invoke('hajimi:start', options),
  getStatus: () => ipcRenderer.invoke('hajimi:getStatus'),
  pause: () => ipcRenderer.invoke('hajimi:pause'),
  resume: () => ipcRenderer.invoke('hajimi:resume'),
  openTarget: () => ipcRenderer.invoke('hajimi:openTarget'),
  quit: () => ipcRenderer.invoke('hajimi:quit'),
}

contextBridge.exposeInMainWorld('hajimi', api)
