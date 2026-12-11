import { useEffect, useRef, useState } from "react";
import { useOutletContext } from "react-router";
import { installationProfiles } from "../../installation-profiles.js";
import { isInstallationBusy } from "../home/useInstallation.js";
import LauncherPreferences from "./LauncherPreferences.jsx";

export default function Settings() {
  const { installation, gameActive, loggingOut, logout } = useOutletContext();
  const busy = installation.installing || isInstallationBusy(installation.status.phase);
  const [local, setLocal] = useState(null);
  const [pending, setPending] = useState(undefined);
  const [removing, setRemoving] = useState(false);
  const [repairing, setRepairing] = useState(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const confirm = useRef(null);

  useEffect(() => {
    if (busy) return;
    let active = true;
    async function load() {
      try {
        const result = await window.launcher.listInstallations();
        if (active) setLocal(result);
      } catch {
        if (active) setError("No se pudieron consultar las instalaciones locales.");
      }
    }
    load();
    return () => { active = false; };
  }, [busy]);

  function ask(profile) {
    setPending(profile);
    confirm.current.showModal();
  }

  async function remove() {
    if (pending === undefined || busy || gameActive || removing) return;
    const profile = pending;
    confirm.current.close();
    setRemoving(true);
    setMessage("");
    setError("");
    try {
      setLocal(await window.launcher.removeInstallation(profile));
      setMessage("Se eliminó la instalación de " + installationProfiles[profile] + ".");
    } catch (failure) {
      setError(failure.message?.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, "") || "No se pudo completar la eliminación.");
    } finally {
      setRemoving(false);
    }
  }

  const disabled = busy || gameActive || removing || Boolean(repairing);
  const { phase, total, received } = installation.status;
  let repairLabel = "Verificando archivos…";
  if (phase === "installing") repairLabel = "Reparando archivos…";
  if (phase === "downloading") {
    repairLabel = `Descargando archivos…${total > 0 ? ` ${Math.floor((received ?? 0) / total * 100)}%` : ""}`;
  }

  async function repair(profile) {
    if (disabled) return;
    setRepairing(profile);
    setMessage("");
    setError("");
    try {
      const { repaired } = await window.launcher.repairInstallation(profile);
      setMessage(repaired ? `Se reparó la instalación de ${installationProfiles[profile]}.`
        : `Los archivos de ${installationProfiles[profile]} están en buen estado.`);
    } catch (failure) {
      setError(failure.message?.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, "") ||
        "No se pudo verificar la instalación.");
    } finally {
      setRepairing(null);
    }
  }

  return (
    <div className="settings-page">
      <section className="settings-section settings-installations" aria-labelledby="settings-installations-title">
        <h2 id="settings-installations-title">Tus instalaciones</h2>
        {gameActive && <p>Cierra Minecraft para gestionar las instalaciones.</p>}
        {removing ? <p role="status">Eliminando archivos…</p> : message && <p role="status">{message}</p>}
        {error && <p role="alert" className="settings-error">{error}</p>}
        {!local && !error && <p role="status">Consultando instalaciones…</p>}
        {local?.versions.length === 0 && <p>No hay instalaciones locales.</p>}
        {local?.versions.length > 0 && (
          <ul className="settings-installation-list">
            {local.versions.map(({ profile, version }) => (
              <li key={profile}>
                <div className="settings-installation-name">
                  <strong>{installationProfiles[profile]}</strong>
                  {version && <p>Versión {version}</p>}
                </div>
                <div className="settings-installation-actions">
                  <button className="quiet-button settings-repair" type="button" disabled={disabled}
                    onClick={() => repair(profile)}>
                    {repairing === profile ? repairLabel : "Verificar y reparar"}
                  </button>
                  <button
                    className="quiet-button settings-remove settings-trash" type="button" disabled={disabled}
                    aria-label={`Eliminar instalación de ${installationProfiles[profile]}`}
                    title="Eliminar instalación" onClick={() => ask(profile)}
                  >
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5m4-5v5" />
                    </svg>
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
        <dialog ref={confirm} className="launcher-card card-content settings-confirm" onClose={() => setPending(undefined)} aria-labelledby="remove-installation-title">
          <h3 id="remove-installation-title">
            ¿Eliminar la instalación de {installationProfiles[pending]}?
          </h3>
          <p>Se borrarán los mods, las configuraciones y los mundos guardados de este perfil.</p>
          <div className="settings-actions">
            <button className="quiet-button" type="button" autoFocus onClick={() => confirm.current.close()}>Cancelar</button>
            <button className="quiet-button settings-remove" type="button" disabled={disabled} onClick={remove}>Eliminar</button>
          </div>
        </dialog>
      </section>
      <LauncherPreferences gameActive={gameActive} />
      <section className="settings-section settings-session" aria-labelledby="settings-session-title">
        <h2 id="settings-session-title">Sesión</h2>
        <button className="quiet-button settings-logout" type="button" disabled={loggingOut} onClick={logout}>
          {loggingOut ? "Cerrando sesión…" : "Cerrar sesión"}
        </button>
      </section>
    </div>
  );
}
