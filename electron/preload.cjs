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
  repairInstallation: (profile) => ipcRenderer.invoke('launcher:installation:repair', profile),
  inspectInstallation: (profile, refresh) => ipcRenderer.invoke('launcher:installation:inspect', profile, refresh),
  listInstallations: () => ipcRenderer.invoke('launcher:installation:list'),
  removeInstallation: (profile) => ipcRenderer.invoke('launcher:installation:remove', profile),
  playGame: (profile) => ipcRenderer.invoke('launcher:game:play', profile),
  getGameStatus: () => ipcRenderer.invoke('launcher:game:get-status'),
  getPreferences: () => ipcRenderer.invoke('launcher:preferences:get'),
  setPreferences: (value) => ipcRenderer.invoke('launcher:preferences:set', value),
  getCredential: () => ipcRenderer.invoke('launcher:credential:get'),
  getProgress: () => ipcRenderer.invoke('launcher:progress:get'),
  onGameStatus: (callback) => {
    const listener = (_, status) => callback(status);
    ipcRenderer.on('launcher:game:status', listener);
    return () => ipcRenderer.removeListener('launcher:game:status', listener);
  },
  onInstallationStatus: (callback) => {
    const listener = (_, status) => callback(status);
    ipcRenderer.on('launcher:installation:status', listener);
    return () => ipcRenderer.removeListener('launcher:installation:status', listener);
  },
});
