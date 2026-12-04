import { app, BrowserWindow, clipboard, ipcMain, screen, shell } from 'electron';
import { fileURLToPath } from 'node:url';

ipcMain.handle('launcher:copy-server', () => clipboard.writeText('play.tierradetodos.net'));

//creamos la ventana
const createWindow = () => {
  const workArea = screen.getPrimaryDisplay().workArea;
  const width = Math.round(workArea.width * 0.75);
  const height = Math.round(workArea.height * 0.85);
  const win = new BrowserWindow({
    width,
    height,
    x: workArea.x + Math.round((workArea.width - width) / 2),
    y: workArea.y + Math.round((workArea.height - height) / 2),
    webPreferences: {
      preload: fileURLToPath(new URL('./preload.cjs', import.meta.url))
    },
    icon: fileURLToPath(new URL('./public/img/cubo.webp', import.meta.url)),
  })
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (URL.canParse(url) && new URL(url).protocol === 'https:') {
      shell.openExternal(url).catch(console.error)
    }
    return { action: 'deny' }
  })
  if (app.isPackaged || process.argv.includes('--built')) {
    return win.loadFile(fileURLToPath(new URL('./dist/index.html', import.meta.url)))
  }
  // win.removeMenu();  
  return win.loadURL('http://localhost:5175')
}

//ejecutamos la ventana cuando esté listo
app.whenReady().then(() => {
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

//_______________EVENTOS___________________

//Salir de la aplicación cuando todas las ventanas estén cerradas
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

