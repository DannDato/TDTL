const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('launcher', {
  getUnreadTicketCount: () => ipcRenderer.invoke('launcher:tickets:unread'),
  onTicketsChanged: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('launcher:tickets:changed', listener);
    return () => ipcRenderer.removeListener('launcher:tickets:changed', listener);
  },
  listCaptures: () => ipcRenderer.invoke('launcher:captures:list'),
  saveCapture: (id) => ipcRenderer.invoke('launcher:captures:save', id),
  onCapturesChanged: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('launcher:captures:changed', listener);
    return () => ipcRenderer.removeListener('launcher:captures:changed', listener);
  },
  openSupport: (page, ticketId) => ipcRenderer.invoke('launcher:support:open', page, ticketId),
  onOpenConversation: (callback) => {
    const listener = (_, ticketId) => callback(ticketId);
    ipcRenderer.on('launcher:support:conversation', listener);
    return () => ipcRenderer.removeListener('launcher:support:conversation', listener);
  },
  closeSupport: () => ipcRenderer.invoke('launcher:support:close'),
  getHomeSettings: () => ipcRenderer.invoke('launcher:home-settings'),
  getHomeNews: () => ipcRenderer.invoke('launcher:home-news'),
  getUser: (refresh) => ipcRenderer.invoke('launcher:auth:getUser', refresh),
  onUserChanged: (callback) => {
    const listener = (_, user) => callback(user);
    ipcRenderer.on('launcher:auth:changed', listener);
    return () => ipcRenderer.removeListener('launcher:auth:changed', listener);
  },
  login: (usuario, password) => ipcRenderer.invoke('launcher:auth:login', usuario, password),
  webLogin: () => ipcRenderer.invoke('launcher:auth:webLogin'),
  cancelWebLogin: () => ipcRenderer.invoke('launcher:auth:cancelWebLogin'),
  verifyAccess: (codigo) => ipcRenderer.invoke('launcher:auth:verify', codigo),
  resendAccessCode: () => ipcRenderer.invoke('launcher:auth:resend'),
  logout: (closeGame) => ipcRenderer.invoke('launcher:auth:logout', closeGame),
  syncInstallation: (profile) => ipcRenderer.invoke('launcher:installation:sync', profile),
  repairInstallation: (profile) => ipcRenderer.invoke('launcher:installation:repair', profile),
  inspectInstallation: (profile, refresh) => ipcRenderer.invoke('launcher:installation:inspect', profile, refresh),
  installationDetails: (profile) => ipcRenderer.invoke('launcher:installation:details', profile),
  restartLauncher: () => ipcRenderer.invoke('launcher:restart'),
  closeLauncher: () => ipcRenderer.invoke('launcher:close'),
  listInstallations: () => ipcRenderer.invoke('launcher:installation:list'),
  removeInstallation: (profile) => ipcRenderer.invoke('launcher:installation:remove', profile),
  playGame: (profile) => ipcRenderer.invoke('launcher:game:play', profile),
  getGameStatus: () => ipcRenderer.invoke('launcher:game:get-status'),
  getPreferences: (checkPublication = true) => ipcRenderer.invoke('launcher:preferences:get', checkPublication),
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
