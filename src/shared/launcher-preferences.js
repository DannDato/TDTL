export const gameDisplayModes = {
  fullscreen: { label: "Pantalla completa", fullscreen: true, width: 0, height: 0 },
  windowed: { label: "Ventana maximizada", fullscreen: false, width: 1280, height: 720, maximize: true },
  compact: { label: "Ventana pequeña", fullscreen: false, width: 854, height: 480 },
};

export const gameLanguages = {
  es_mx: "Español (México)",
  es_es: "Español (España)",
  en_us: "English (US)",
};

export const gameKeySets = {
  classic: { label: "Clásico", sprint: "control", sneak: "shift" },
  alternate: { label: "Alternativo", sprint: "shift", sneak: "control" },
};

export const defaultLauncherPreferences = Object.freeze({
  launcherAction: "keep",
  displayMode: "windowed",
  restoreLauncher: false,
  memoryGiB: null,
  graphicsMode: "auto",
  language: "es_mx",
  musicVolume: 0,
  keySet: "classic",
});
