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

export default function InstallationProgress({ status, active = true, overlay = false }) {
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
    <section className={`launcher-card card-content grid content-[safe_center] gap-2.5 ${overlay
      ? "absolute inset-0 overflow-y-auto [transition:opacity_.24s_ease,visibility_.24s] data-[active=false]:opacity-0 data-[active=false]:invisible motion-reduce:transition-none"
      : "motion-safe:animate-[download-fade-in_.24s_ease_both]"}`} data-active={active} inert={!active}
      aria-label="Instalación del juego">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="m-0 text-[#f5f5f5]! text-[.95rem]!
            font-semibold [&_>_span]:inline-block
            [&_>_span]:animate-[download-fade-in_.22s_ease_both] motion-reduce:[&_>_span]:animate-none" role="status">
            <span key={stage} className={done ? "text-green-400" : undefined}>
              {done && <span aria-hidden="true">✓ </span>}{stage}
            </span>
          </p>
          {hasDownload && <p className="m-0 text-(--muted)! text-[.82rem]!">{formatDownloadSize(downloaded)} de {formatDownloadSize(total)}</p>}
        </div>
        {hasDownload && <span className="text-[1.35rem] font-bold text-green-400" aria-hidden="true">{percent}%</span>}
      </div>
      <div className="h-[9px] overflow-hidden rounded-[999px] bg-[#383f37]" role="progressbar"
        aria-label={done ? "Instalación completada" : hasDownload ? "Progreso total de descarga" : "Preparación de la instalación"}
        aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
        <div className={`h-full rounded-[inherit] bg-green-400 [transition:width_.35s_cubic-bezier(.22,1,.36,1)] motion-reduce:transition-none ${percent === undefined
          ? "w-[30%] motion-safe:animate-[download-pending_1.4s_ease-in-out_infinite_alternate]" : ""}`} style={percent !== undefined ? { width: `${percent}%` } : undefined} />
      </div>
      {showEstimate && (
        <p className="flex flex-wrap justify-between
          [gap:2px_12px] m-0 text-[.78rem]!
          tabular-nums animate-[download-fade-in_.22s_ease_both]
          motion-reduce:animate-none">
          <span>{number.format(bytesPerSecond / 1_000_000)} MB/s</span>
          <span>≈ {formatRemaining((total - downloaded) / bytesPerSecond)} restantes</span>
        </p>
      )}
    </section>
  );
}
