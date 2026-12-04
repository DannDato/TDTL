const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('launcher', {
  copyServer: () => ipcRenderer.invoke('launcher:copy-server'),
});
