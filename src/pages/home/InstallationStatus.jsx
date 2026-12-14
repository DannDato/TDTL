import { useEffect, useRef, useState } from "react";
import { installationProfiles } from "../../installation-profiles.js";
import { isInstallationBusy } from "./useInstallation.js";
import { formatDownloadSize } from "./InstallationProgress.jsx";

const statusLabels = {
  select: "Elige el perfil que quieres jugar",
  checking: "Consultando versiones…",
  downloading: "Descargando…",
  installing: "Instalando…",
  removing: "Eliminando instalación…",
  uninstalled: "Disponible para instalar",
  repair: "Instalación incompleta",
  update: "Actualización disponible",
  current: "Listo para jugar",
  unpublished: "Sin versión publicada",
  offline: "No se pudo consultar la versión en línea",
  error: "Error de instalación",
};

export default function InstallationStatus({ status, select, refresh, installing, gameActive, loggingOut, profilePrompt, setProfilePrompt }) {
  const { phase, profile, artifact, installed, installedVersion, localVersion, incomplete,
    availableVersion, estimate, error, profiles = {} } = status;
  const busy = installing || isInstallationBusy(phase);
  const profileStatuses = Object.values(profiles);
  const installedCount = profileStatuses.filter(entry => entry.installed).length;
  const [updateCheck, setUpdateCheck] = useState("idle");
  const checkingUpdates = updateCheck === "checking";
  const updates = profileStatuses.filter(entry => entry.phase === "update").length;
  const checkIncomplete = phase === "error" || profileStatuses.some(entry => entry.phase === "offline" || entry.phase === "error");
  const updateMessage = checkIncomplete ? "No se pudieron comprobar todos los perfiles."
    : updates === 0 ? "¡Todo está actualizado!"
    : updates === 1 ? "1 actualización disponible." : `${updates} actualizaciones disponibles.`;
  const diskBlocked = estimate && (estimate.unavailable || estimate.free < estimate.required);
  const card = useRef(null);
  const profileSelect = useRef(null);

  useEffect(() => {
    if (!profilePrompt) return;
    setProfilePrompt(false);
    if (busy || gameActive) return;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    profileSelect.current.focus({ preventScroll: true });
    card.current.scrollIntoView({ block: "nearest", behavior: reducedMotion ? "instant" : "smooth" });
    if (!reducedMotion) {
      const element = card.current;
      element.classList.remove("is-pulsing");
      void element.offsetWidth;
      element.classList.add("is-pulsing");
    }
  }, [busy, gameActive, profilePrompt, setProfilePrompt]);

  async function checkUpdates() {
    setUpdateCheck("checking");
    await refresh(profile);
    setUpdateCheck("done");
  }

  return (
    <section ref={card} id="installation-card" className="launcher-card card-content installation-status" aria-labelledby="installation-title">
      <h2 id="installation-title">Instalaciones</h2>
      <label className="installation-profile">
        Perfil de juego
        <select className="tdt-select" ref={profileSelect} value={profile} disabled={busy || gameActive}
          onChange={(event) => select(event.target.value)}>
          <option value="" disabled hidden>Selecciona un perfil</option>
          {Object.entries(installationProfiles).map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </select>
      </label>
      <p role="status" data-status={phase} className="installation-state">
        <span className="installation-dot" aria-hidden="true" />
        {statusLabels[phase]} {artifact && busy ? `· ${artifact}` : ""}
      </p>
      {profile && phase !== "checking" && (
        <dl className="installation-versions">
          <div>
            <dt>En este equipo</dt>
            <dd>{installed ? installedVersion ?? "Instalado" : incomplete ? localVersion ?? "Incompleta" : phase === "error" && !localVersion ? "—" : "Sin instalar"}</dd>
          </div>
          <div>
            <dt>Publicada</dt>
            <dd>{availableVersion ?? (phase === "unpublished" ? "Ninguna" : "—")}</dd>
          </div>
        </dl>
      )}
      {!busy && estimate && (
        <>
          <div className="installation-disk">
            <dl className="installation-download-size">
              <div>
                <dt>Descarga estimada</dt>
                <dd>{estimate.bytes === null ? "—" : estimate.bytes === 0 ? "Sin descarga" : formatDownloadSize(estimate.bytes)}</dd>
              </div>
            </dl>
            <dl className="installation-disk-details" aria-label="Espacio en disco">
              <div><dt>Necesario</dt><dd>{estimate.required === null ? "—" : formatDownloadSize(estimate.required)}</dd></div>
              <div><dt>Libre</dt><dd>{estimate.free === null ? "—" : formatDownloadSize(estimate.free)}</dd></div>
            </dl>
          </div>
          {diskBlocked && (
            <>
              <p className="installation-error">
                {estimate.unavailable ? "No se pudo calcular el espacio necesario."
                  : `Libera al menos ${formatDownloadSize(estimate.required - estimate.free)} en el disco de instalación.`}
              </p>
              <button className="quiet-button installation-check-updates" type="button"
                disabled={checkingUpdates || gameActive || loggingOut} onClick={() => refresh(profile)}>
                Volver a comprobar espacio
              </button>
            </>
          )}
        </>
      )}
      {(phase === "error" || phase === "offline") && error && !diskBlocked && (
        <p className="installation-error">{error}</p>
      )}
      {phase === "offline" && installedCount === 0 && (
        <button type="button" className="quiet-button installation-check-updates" disabled={gameActive || loggingOut}
          onClick={() => refresh(profile)}>
          Reintentar
        </button>
      )}
      {(phase === "select" || installedCount > 0) && (
        <footer className="installation-footer">
          {phase === "select" && (
            <p>{installedCount ? `${installedCount} de 3 perfiles instalados en este equipo.` : "Aún no hay perfiles instalados en este equipo."}</p>
          )}
          {installedCount > 0 && (
            <>
              {updateCheck === "done" && !busy && <p role="status">{updateMessage}</p>}
              <button className="quiet-button installation-check-updates" type="button"
                disabled={checkingUpdates || busy || gameActive || loggingOut} onClick={checkUpdates}>
                <span aria-hidden="true">↻</span> {checkingUpdates ? "Comprobando…" : "Comprobar actualizaciones"}
              </button>
            </>
          )}
        </footer>
      )}
    </section>
  );
}
