import { useEffect, useRef, useState } from "react";
import { useOutletContext } from "react-router";
import { installationProfiles } from "../../installation-profiles.js";
import { isInstallationBusy } from "../home/useInstallation.js";

export default function Settings() {
  const { installation, gameActive } = useOutletContext();
  const busy = installation.installing || isInstallationBusy(installation.status.phase);
  const [local, setLocal] = useState(null);
  const [pending, setPending] = useState(undefined);
  const [removing, setRemoving] = useState(false);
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

  const disabled = busy || gameActive || removing;

  return (
    <section className="launcher-card card-content settings-installations">
      {/* <h2>Ajustes</h2> */}
      <h2>Tus instalaciones</h2>
      {gameActive && <p>Cierra Minecraft para poder eliminar una instalación.</p>}
      {removing ? <p role="status">Eliminando archivos…</p> : message && <p role="status">{message}</p>}
      {error && <p role="alert" className="settings-error">{error}</p>}
      {!local && !error && <p role="status">Consultando instalaciones…</p>}
      {local?.versions.length === 0 && <p>No hay instalaciones locales.</p>}
      {local?.versions.length > 0 && (
        <ul className="settings-installation-list">
          {local.versions.map(({ profile, version }) => (
            <li key={profile}>
              <div>
                <strong>{installationProfiles[profile]}</strong>
                {version && <p>Versión {version}</p>}
              </div>
              <button
                className="quiet-button settings-remove settings-trash" type="button" disabled={disabled}
                aria-label={`Eliminar instalación de ${installationProfiles[profile]}`}
                title="Eliminar instalación" onClick={() => ask(profile)}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5m4-5v5" />
                </svg>
              </button>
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
  );
}
