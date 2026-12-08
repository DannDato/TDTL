import { useEffect, useRef, useState } from 'react';

export const isInstallationBusy = (phase) => ['checking', 'downloading', 'installing', 'removing'].includes(phase);

export function useInstallation() {
  const [status, setStatus] = useState({ profile: '', phase: 'checking' });
  const [installing, setInstalling] = useState(false);
  const pending = useRef(false);

  async function run(method, profile, install = false) {
    if (pending.current) return;
    pending.current = true;
    setInstalling(install);
    setStatus({ profile, phase: 'checking' });
    try {
      await window.launcher[method](profile);
    } catch (error) {
      const message = error.message?.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '');
      setStatus({ profile, phase: 'error', error: message || 'No se pudo comprobar la instalación.' });
    } finally {
      pending.current = false;
      setInstalling(false);
    }
  }

  useEffect(() => {
    const launcher = window.launcher;
    if (!launcher?.inspectInstallation || !launcher.onInstallationStatus) {
      setStatus({ profile: '', phase: 'error', error: 'Reinicia TDTL en Electron para comprobar la instalación.' });
      return;
    }
    let active = true;
    const unsubscribe = launcher.onInstallationStatus(setStatus);
    launcher.inspectInstallation().catch(() => {
      if (active) setStatus({ profile: '', phase: 'error', error: 'No se pudo comprobar la instalación.' });
    });
    return () => { active = false; unsubscribe(); };
  }, []);

  return {
    status,
    installing,
    select: (profile) => run('inspectInstallation', profile),
    install: (profile) => run('syncInstallation', profile, true),
  };
}
