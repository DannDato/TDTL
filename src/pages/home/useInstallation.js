import { useEffect, useState } from 'react';
import { defaultProfile } from '../../installation-profiles.js';

export function useInstallation() {
  const [status, setStatus] = useState({ profile: defaultProfile, phase: 'checking' });

  async function synchronize(profile) {
    setStatus(previous => ({ profile: profile ?? previous.profile, phase: 'checking' }));
    try {
      await window.launcher.syncInstallation(profile);
    } catch {
      setStatus(previous => ({ ...previous, phase: 'error', error: 'No se pudo iniciar la comprobación.' }));
    }
  }

  useEffect(() => {
    const launcher = window.launcher;
    if (!launcher?.syncInstallation || !launcher.onInstallationStatus) {
      setStatus({ profile: defaultProfile, phase: 'error', error: 'Reinicia TDTL en Electron para comprobar la instalación.' });
      return;
    }
    let active = true;
    const unsubscribe = launcher.onInstallationStatus(setStatus);
    launcher.syncInstallation().catch(() => {
      if (active) setStatus({ profile: defaultProfile, phase: 'error', error: 'No se pudo comprobar la instalación.' });
    });
    return () => { active = false; unsubscribe(); };
  }, []);

  return { status, synchronize };
}
