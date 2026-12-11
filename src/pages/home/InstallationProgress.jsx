import { useEffect, useState } from "react";

const number = new Intl.NumberFormat("es-MX", { maximumFractionDigits: 1 });
const smallNumber = new Intl.NumberFormat("es-MX", { maximumFractionDigits: 3 });
const units = ["KB", "MB", "GB", "TB"];

export function formatDownloadSize(bytes) {
  let size = bytes / 1000;
  let unit = 0;
  while (size >= 1000 && unit < units.length - 1) {
    size /= 1000;
    unit += 1;
  }
  const formatter = size < 1 ? smallNumber : number;
  return `${formatter.format(size)} ${units[unit]}`;
}

function formatRemaining(seconds) {
  const rounded = seconds > 15 ? Math.ceil(seconds / 5) * 5 : Math.max(1, Math.ceil(seconds));
  if (rounded >= 3600) return `${Math.floor(rounded / 3600)} h ${Math.floor(rounded % 3600 / 60)} min`;
  if (rounded >= 60) return `${Math.floor(rounded / 60)} min ${rounded % 60} s`;
  return `${rounded} s`;
}

export default function InstallationProgress({ status, active = true }) {
  const { phase, total, received, artifact, bytesPerSecond, completion } = status;
  const [stalled, setStalled] = useState(false);
  const done = phase === "current" && Boolean(completion);
  const hasDownload = total > 0;
  const downloaded = hasDownload ? Math.min(total, received ?? 0) : 0;
  const percent = done ? 100 : hasDownload ? Math.floor(downloaded / total * 100) : undefined;
  const showEstimate = phase === "downloading" && bytesPerSecond > 0 && downloaded < total && !stalled;
  let stage = "Preparando descarga";
  if (phase === "downloading") stage = artifact ? `Descargando ${artifact}` : "Descargando";
  if (phase === "installing") stage = artifact ? `Instalando ${artifact}` : "Finalizando instalación";
  if (done) stage = completion.kind === "update" ? "¡Actualización completada!" : "¡Instalación completada!";

  useEffect(() => {
    setStalled(false);
    if (!active || phase !== "downloading" || !(bytesPerSecond > 0)) return;
    const timer = setTimeout(() => setStalled(true), 3500);
    return () => clearTimeout(timer);
  }, [active, phase, artifact, received, bytesPerSecond]);

  return (
    <section className="launcher-card card-content launcher-download" data-active={active} inert={!active}
      aria-label="Instalación del juego">
      <div className="launcher-download-details">
        <div>
          <p className="launcher-download-stage" role="status">
            <span key={stage} className={done ? "text-green-400" : undefined}>
              {done && <span aria-hidden="true">✓ </span>}{stage}
            </span>
          </p>
          {hasDownload && <p>{formatDownloadSize(downloaded)} de {formatDownloadSize(total)}</p>}
        </div>
        {hasDownload && <span className="launcher-download-percent text-green-400" aria-hidden="true">{percent}%</span>}
      </div>
      <div className="launcher-download-track" role="progressbar"
        aria-label={done ? "Instalación completada" : hasDownload ? "Progreso total de descarga" : "Preparación de la instalación"}
        aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
        <div className="launcher-download-fill bg-green-400" style={percent !== undefined ? { width: `${percent}%` } : undefined} />
      </div>
      {showEstimate && (
        <p className="launcher-download-estimate">
          <span>{number.format(bytesPerSecond / 1_000_000)} MB/s</span>
          <span>≈ {formatRemaining((total - downloaded) / bytesPerSecond)} restantes</span>
        </p>
      )}
    </section>
  );
}
