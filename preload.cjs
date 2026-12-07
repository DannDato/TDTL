const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('launcher', {
  copyServer: () => ipcRenderer.invoke('launcher:copy-server'),
  getHomeSettings: () => ipcRenderer.invoke('launcher:home-settings'),
  getHomeNews: () => ipcRenderer.invoke('launcher:home-news'),
  getUser: () => ipcRenderer.invoke('launcher:auth:getUser'),
  login: (usuario, password) => ipcRenderer.invoke('launcher:auth:login', usuario, password),
  webLogin: () => ipcRenderer.invoke('launcher:auth:webLogin'),
  cancelWebLogin: () => ipcRenderer.invoke('launcher:auth:cancelWebLogin'),
  verifyAccess: (codigo) => ipcRenderer.invoke('launcher:auth:verify', codigo),
  resendAccessCode: () => ipcRenderer.invoke('launcher:auth:resend'),
  logout: () => ipcRenderer.invoke('launcher:auth:logout'),
  syncInstallation: (profile) => ipcRenderer.invoke('launcher:installation:sync', profile),
  onInstallationStatus: (callback) => {
    const listener = (_, status) => callback(status);
    ipcRenderer.on('launcher:installation:status', listener);
    return () => ipcRenderer.removeListener('launcher:installation:status', listener);
  },
});
