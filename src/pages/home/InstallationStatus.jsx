import { useEffect, useRef, useState } from "react";
import InstallationDetails from "./InstallationDetails.jsx";
import LoadingSpinner from "../../elements/LoadingSpinner.jsx";
import { installationProfiles } from "../../shared/installation-profiles.js";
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

export default function InstallationStatus({ status, select, refresh, installing, gameActive, game, loggingOut, profilePrompt, setProfilePrompt }) {
  const { phase, profile, artifact, installed, installedVersion, localVersion, incomplete,
    availableVersion, estimate, error, profiles = {} } = status;
  const busy = installing || isInstallationBusy(phase);
  const profileStatuses = Object.values(profiles);
  const installedCount = profileStatuses.filter(entry => entry.installed).length;
  const [updateCheck, setUpdateCheck] = useState("idle");
  const checkingUpdates = updateCheck === "checking";
  const preparingGame = game.phase === "checking" || game.phase === "preparing";
  const loading = busy || checkingUpdates || preparingGame;
  const statusText = preparingGame ? game.message : checkingUpdates ? "Comprobando actualizaciones…" : statusLabels[phase];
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
    try {
      await refresh(profile);
    } finally {
      setUpdateCheck("done");
    }
  }

  return (
    <section ref={card} id="installation-card" className="launcher-card card-content sticky top-3 z-1 flex min-h-[clamp(15rem,24vw,19rem)] flex-col items-stretch gap-2.5
      group-data-[home=true]/body:static group-data-[home=false]/body:min-h-[var(--home-panel-height,clamp(15rem,24vw,19rem))]
      max-[761px]:static! max-[761px]:min-h-[auto]! [&_p]:flex [&_p]:items-center [&_p]:gap-2 [&_button]:self-start
      [&.is-pulsing]:animate-[installation-pulse_.7s_ease-out] motion-reduce:[&.is-pulsing]:animate-none" aria-labelledby="installation-title">
      <div className="flex items-baseline justify-between flex-wrap [gap:2px_12px]">
        <h2 id="installation-title">Instalacion</h2>
        {profile && <InstallationDetails key={profile} profile={profile} />}
      </div>
      <label className="grid gap-1 text-[.82rem] text-(--muted)">
        Perfil de juego
        <select className="tdt-select" ref={profileSelect} value={profile} disabled={busy || gameActive}
          onChange={(event) => select(event.target.value)}>
          <option value="" disabled hidden>Selecciona un perfil</option>
          {Object.entries(installationProfiles).map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </select>
      </label>
      <p role="status" data-status={phase} className="group/status font-semibold">
        {loading ? <LoadingSpinner /> : <span className="w-2 h-2 [flex:0_0_8px] rounded-[50%] bg-[#a3a3a3] group-data-[status=downloading]/status:bg-[#6195dc]
          group-data-[status=installing]/status:bg-[#6195dc] group-data-[status=error]/status:bg-[#f3a5a5]
          group-data-[status=update]/status:bg-[#f2bb58] group-data-[status=repair]/status:bg-[#f2bb58]
          group-data-[status=current]/status:bg-(--teal)" aria-hidden="true" />}
        {statusText} {artifact && busy ? `· ${artifact}` : ""}
      </p>
      {profile && phase !== "checking" && (
        <dl className="grid gap-[5px] m-0 text-[.8rem] [&_div]:flex [&_div]:flex-wrap [&_div]:justify-between
          [&_div]:[gap:4px_8px] [&_dt]:text-(--muted) [&_dd]:m-0 [&_dd]:wrap-anywhere">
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
          <div className="grid gap-[5px] pt-2 [border-top:1px_solid_var(--line)] [&_dl]:m-0 [&_dd]:m-0 [&_dd]:tabular-nums">
            <dl className="[&_div]:flex [&_div]:flex-wrap [&_div]:items-baseline [&_div]:justify-between [&_div]:[gap:3px_10px]
              [&_div]:text-[.8rem] [&_dd]:text-[1rem] [&_dd]:font-bold">
              <div>
                <dt>Descarga estimada</dt>
                <dd>{estimate.bytes === null ? "—" : estimate.bytes === 0 ? "Sin descarga" : formatDownloadSize(estimate.bytes)}</dd>
              </div>
            </dl>
            <dl className="flex flex-wrap [gap:2px_12px] text-(--muted) text-[.72rem] [&_div]:flex [&_div]:gap-1" aria-label="Espacio en disco">
              <div><dt>Necesario</dt><dd>{estimate.required === null ? "—" : formatDownloadSize(estimate.required)}</dd></div>
              <div><dt>Libre</dt><dd>{estimate.free === null ? "—" : formatDownloadSize(estimate.free)}</dd></div>
            </dl>
          </div>
          {diskBlocked && (
            <>
              <p className="wrap-anywhere text-[#f3a5a5]!">
                {estimate.unavailable ? "No se pudo calcular el espacio necesario."
                  : `Libera al menos ${formatDownloadSize(estimate.required - estimate.free)} en el disco de instalación.`}
              </p>
              <button className="quiet-button inline-flex items-center gap-[.4rem] text-[.8rem]! font-[650] disabled:opacity-55
                disabled:cursor-not-allowed" type="button"
                disabled={checkingUpdates || gameActive || loggingOut} onClick={() => refresh(profile)}>
                Volver a comprobar espacio
              </button>
            </>
          )}
        </>
      )}
      {(phase === "error" || phase === "offline") && error && !diskBlocked && (
        <p className="wrap-anywhere text-[#f3a5a5]!">{error}</p>
      )}
      {phase === "offline" && installedCount === 0 && (
        <button type="button" className="quiet-button inline-flex items-center gap-[.4rem] text-[.8rem]! font-[650] disabled:opacity-55
          disabled:cursor-not-allowed" disabled={gameActive || loggingOut}
          onClick={() => refresh(profile)}>
          Reintentar
        </button>
      )}
      {(phase === "select" || installedCount > 0) && (
        <footer className="grid justify-items-start gap-1.5 mt-auto [&_p]:text-[.72rem]!">
          {phase === "select" && (
            <p>{installedCount ? `${installedCount} de 3 perfiles instalados en este equipo.` : "Aún no hay perfiles instalados en este equipo."}</p>
          )}
          {installedCount > 0 && (
            <>
              {updateCheck === "done" && !busy && <p role="status">{updateMessage}</p>}
              <button className="quiet-button inline-flex items-center gap-[.4rem] text-[.8rem]! font-[650] disabled:opacity-55
                disabled:cursor-not-allowed" type="button"
                disabled={checkingUpdates || busy || gameActive || loggingOut} onClick={checkUpdates}>
                {checkingUpdates ? <LoadingSpinner /> : <span aria-hidden="true">↻</span>} {checkingUpdates ? "Comprobando…" : "Comprobar actualizaciones"}
              </button>
            </>
          )}
        </footer>
      )}
    </section>
  );
}
