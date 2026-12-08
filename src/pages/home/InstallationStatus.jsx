import { installationProfiles } from "../../installation-profiles.js";
import { isInstallationBusy } from "./useInstallation.js";

const statusLabels = {
  select: "Selecciona un perfil para comenzar",
  checking: "Comprobando instalación…",
  downloading: "Descargando…",
  installing: "Instalando…",
  removing: "Eliminando instalación…",
  uninstalled: "Sin instalar",
  update: "Actualización disponible",
  current: "Listo para jugar",
  unpublished: "No se ha publicado esta version...",
  error: "Error de instalación",
};

export default function InstallationStatus({ status, select, installing, gameActive }) {
  const { phase, profile, artifact, version, availableVersion, received, total, error } = status;
  const busy = installing || isInstallationBusy(phase);
  const showProgress = total > 0 && (phase === "downloading" || phase === "installing");
  const percent = showProgress ? Math.floor(received / total * 100) : 0;

  return (
    <section className="launcher-card card-content installation-status" aria-labelledby="installation-title">
      <h2 id="installation-title">Instalaciones</h2>
      <label className="installation-profile">
        Perfil de rendimiento
        <select value={profile} disabled={busy || gameActive} onChange={(event) => select(event.target.value)}>
          <option value="">Selecciona un tipo de instalación</option>
          {Object.entries(installationProfiles).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <p role="status" data-status={phase} className={`pt-3`}>
        <span className={`installation-dot`} aria-hidden="true" />
        {statusLabels[phase]} {artifact && busy ? `· ${artifact}` : ""}
      </p>
      {showProgress && <div className="installation-progress">
        <progress aria-label="Progreso de descarga" max={total} value={received} />
        <span>{percent}%</span>
      </div>}
      {version && <p>Versión {version}{availableVersion && ` → ${availableVersion}`}</p>}
      {phase === "error" && <p className="installation-error">{error}</p>}
    </section>
  );
}
