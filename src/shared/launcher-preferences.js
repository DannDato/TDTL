export const gameDisplayModes = {
  fullscreen: { label: "Pantalla completa", fullscreen: true, width: 0, height: 0 },
  windowed: { label: "Ventana", fullscreen: false, width: 1280, height: 720 },
  compact: { label: "Ventana pequeña", fullscreen: false, width: 854, height: 480 },
};

export const defaultLauncherPreferences = Object.freeze({
  launcherAction: "keep",
  displayMode: "windowed",
  restoreLauncher: false,
  memoryGiB: null,
  graphicsMode: "auto",
});
