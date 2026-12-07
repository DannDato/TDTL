import { installationProfiles } from "../../installation-profiles.js";

const statusLabels = {
  checking: "Comprobando instalación…",
  downloading: "Descargando…",
  installing: "Instalando…",
  current: "Todo al día",
  unpublished: "Sin versión publicada",
  error: "Error de instalación",
};

export default function InstallationStatus({ status, synchronize }) {
  const { phase, profile, artifact, version, received, total, error } = status;
  const busy = phase === "checking" || phase === "downloading" || phase === "installing";
  const showProgress = total > 0 && (phase === "downloading" || phase === "installing");
  const percent = showProgress ? Math.floor(received / total * 100) : 0;

  return (
    <section className="launcher-card card-content installation-status" aria-labelledby="installation-title">
      <h2 id="installation-title">Estado de instalación</h2>
      <label className="installation-profile">
        Perfil de rendimiento
        <select value={profile} disabled={busy} onChange={(event) => synchronize(event.target.value)}>
          {Object.entries(installationProfiles).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <p role="status" data-status={phase}>
        <span className="installation-dot" aria-hidden="true" />
        {statusLabels[phase]} {artifact && busy ? `· ${artifact}` : ""}
      </p>
      {showProgress && <div className="installation-progress">
        <progress aria-label="Progreso de descarga" max={total} value={received} />
        <span>{percent}%</span>
      </div>}
      {version && <p>Versión {version}</p>}
      {phase === "error" && <p className="installation-error">{error}</p>}
      {!busy && <button className="quiet-button" type="button" onClick={() => synchronize(profile)}>
        {phase === "error" ? "Reintentar" : "Buscar actualizaciones"}
      </button>}
    </section>
  );
}
