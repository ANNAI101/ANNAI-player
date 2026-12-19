const { contextBridge, ipcRenderer } = require('electron');

/**
 * 渲染层可见的桌面壳能力（只暴露白名单方法，不放开 Node）。
 * 网页版里这个对象不存在，调用方自行降级。
 */
contextBridge.exposeInMainWorld('annaiWindow', {
  isDesktop: true,
  platform: process.platform,
  getState: () => ipcRenderer.invoke('win:get-state'),
  applyPrefs: (prefs) => ipcRenderer.invoke('win:apply-prefs', prefs),
  enterFullscreen: (style) => ipcRenderer.invoke('win:enter-fullscreen', style),
  exitFullscreen: () => ipcRenderer.invoke('win:exit-fullscreen'),
  toggleFullscreen: (style) => ipcRenderer.invoke('win:toggle-fullscreen', style),
  setAlwaysOnTop: (value) => ipcRenderer.invoke('win:set-always-on-top', Boolean(value)),
  minimize: () => ipcRenderer.invoke('win:minimize'),
  toggleMaximize: () => ipcRenderer.invoke('win:toggle-maximize'),
  close: () => ipcRenderer.invoke('win:close'),
  onState(callback) {
    const handler = (_event, state) => callback(state);
    ipcRenderer.on('win:state', handler);
    return () => ipcRenderer.removeListener('win:state', handler);
  },
});
