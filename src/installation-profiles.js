export const installationProfiles = {
  calidad: 'Calidad',
  equilibrado: 'Equilibrado',
  rendimiento: 'Rendimiento',
};

export const defaultProfile = 'equilibrado';
export const isInstallationProfile = (value) => typeof value === 'string' && Object.hasOwn(installationProfiles, value);
