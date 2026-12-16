import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { LoadingStatus } from "../../elements/LoadingSpinner.jsx";
import { installationProfiles } from "../../shared/installation-profiles.js";
import { formatDownloadSize } from "./InstallationProgress.jsx";

function bytes(value) {
  return Number.isFinite(value) ? formatDownloadSize(value) : "—";
}

function ModList({ title, mods }) {
  return (
    <details className="[&_li]:flex [&_li]:justify-between [&_li]:gap-2 [&_li]:wrap-anywhere mt-2.5
      [border-top:1px_solid_#ffffff18] pt-[7px] text-[.82rem] [&_summary]:cursor-pointer [&_ul]:max-h-[200px]
      [&_ul]:overflow-auto [&_ul]:mt-1.5 [&_li]:[padding:3px_0] [&_li_>_:last-child]:whitespace-nowrap">
      <summary>{title}{mods ? " · " + mods.length : ""}</summary>
      {mods === null ? <p>TDT no pudo leer el índice del ZIP.</p> : mods.length === 0 ? <p>Sin mods en este grupo.</p> : (
        <ul>
          {mods.map(({ fileName, sizeBytes }, index) => (
            <li key={fileName + index}><span>{fileName}</span><span>{bytes(sizeBytes)}</span></li>
          ))}
        </ul>
      )}
    </details>
  );
}

function VersionDetails({ title, version }) {
  if (!version) return <section><h3>{title}</h3><p>Sin datos de esta versión.</p></section>;

  const date = version.publishedAt ? new Date(version.publishedAt) : null;
  const fields = {
    Versión: version.version,
    Minecraft: version.minecraftVersion,
    Forge: version.forgeVersion,
    Java: version.javaVersion,
    Variante: version.graphicsVariant?.toUpperCase(),
    "Fecha de publicación": date && Number.isFinite(date.getTime()) ? date.toLocaleDateString("es-MX") : null,
    "ZIP visual": bytes(version.modpackBytes),
    "Instalador de Forge": bytes(version.forgeBytes),
  };
  return (
    <section>
      <h3>{title}</h3>
      <dl>
        {Object.entries(fields).filter(([, value]) => value != null).map(([label, value]) => (
          <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
        ))}
      </dl>
      <ModList title="Mods comunes" mods={version.commonMods} />
      <ModList title="Mods dentro del ZIP visual" mods={version.visualMods} />
      {version.launcherMods.length > 0 && <ModList title="Mods que añade TDT" mods={version.launcherMods} />}
    </section>
  );
}

function ModChanges({ changes }) {
  const groups = [
    ["Se agregan", changes.added],
    ["Se quitan", changes.removed],
    ["Cambian", changes.changed],
  ];

  return (
    <section className="mb-3.5 p-3 bg-[#ffffff08] rounded-[8px] [&_small]:text-[#b9bdc4] [&_li]:flex-wrap" aria-label="Cambios en los mods">
      <h3>Cambios en los mods</h3>
      {!changes.complete && <p>La comparación es parcial porque falta el índice de uno de los ZIP visuales.</p>}
      {groups.every(([, mods]) => mods.length === 0) ? (
        <p>{changes.complete ? "No se detectaron cambios en los mods." : "No se detectaron cambios en los grupos disponibles."}</p>
      ) : groups.map(([label, mods]) => mods.length > 0 && (
        <details key={label} className="[&_li]:flex [&_li]:justify-between [&_li]:gap-2 [&_li]:wrap-anywhere mt-2.5
          [border-top:1px_solid_#ffffff18] pt-[7px] text-[.82rem] [&_summary]:cursor-pointer [&_ul]:max-h-[200px]
          [&_ul]:overflow-auto [&_ul]:mt-1.5 [&_li]:[padding:3px_0] [&_li_>_:last-child]:whitespace-nowrap" open>
          <summary>{label} · {mods.length}</summary>
          <ul>
            {mods.map((mod, index) => mod.from ? (
              <li key={mod.from.fileName + index}>
                <span><strong>{mod.from.fileName}</strong> → {mod.to.fileName}</span>
                <small>Instalada {mod.from.version ?? "—"} · Nueva {mod.to.version ?? "—"}</small>
              </li>
            ) : <li key={mod.fileName + index}><span>{mod.fileName}</span>{mod.version && <small>{mod.version}</small>}</li>)}
          </ul>
        </details>
      ))}
    </section>
  );
}

export default function InstallationDetails({ profile }) {
  const dialog = useRef(null);
  const [open, setOpen] = useState(false);
  const [details, setDetails] = useState(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!open) return;
    let active = true;
    window.launcher.installationDetails(profile)
      .then(result => { if (active) setDetails(result); })
      .catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [open, profile]);

  function show() {
    setDetails(null);
    setError(false);
    setOpen(true);
    dialog.current.showModal();
  }

  return (
    <>
      <button type="button" className="[padding:2px_0] text-(--muted) text-[.75rem] underline underline-offset-[.2em] cursor-pointer
        disabled:opacity-55 disabled:cursor-not-allowed enabled:hover:text-[#edf3fc]
        focus-visible:text-[#edf3fc] focus-visible:[outline:1px_solid_currentColor]
        focus-visible:outline-offset-[3px]" onClick={show}
        aria-label={"Ver detalles de " + installationProfiles[profile]}>
        Ver detalles
      </button>
      <dialog className="launcher-card fixed inset-0 m-auto w-[min(720px,_calc(100%_-_28px))] max-h-[85vh] overflow-auto!
        [padding:clamp(14px,_3vw,_22px)] text-[#edf3fc] backdrop:bg-[#000a] [&_header]:flex
        [&_header]:items-center [&_header]:justify-between [&_header]:gap-3 [&_header]:mb-3 [&_h2]:font-[750]
        [&_h2]:text-[1.15rem] [&_h3]:font-bold [&_h3]:mb-2 [&_dl]:text-[.86rem] [&_dt]:text-[#b9bdc4]
        [&_dd]:m-0" ref={dialog} onClose={() => setOpen(false)}
        aria-label={"Detalles de " + installationProfiles[profile]}>
        <header>
          <h2>{installationProfiles[profile]}</h2>
          <button type="button" className="quiet-button" aria-label="Cerrar detalles" onClick={() => dialog.current.close()}>
            <X size={18} aria-hidden="true" />
          </button>
        </header>
        {error ? <p role="alert">No se pudieron consultar los detalles. Cierra esta ventana y vuelve a intentarlo.</p>
          : !details ? <LoadingStatus>Consultando detalles…</LoadingStatus>
          : <>
            {details.estimate && <dl className="flex flex-wrap [gap:8px_22px] mb-3.5">
              <div><dt>Descarga estimada</dt><dd>{bytes(details.estimate.bytes)}</dd></div>
              <div><dt>Espacio necesario</dt><dd>{bytes(details.estimate.required)}</dd></div>
              <div><dt>Espacio libre</dt><dd>{bytes(details.estimate.free)}</dd></div>
            </dl>}
            {details.modChanges && <ModChanges changes={details.modChanges} />}
            <div className="grid grid-cols-[repeat(auto-fit,_minmax(min(245px,_100%),_1fr))] gap-3.5 [&_>_section]:min-w-0
              [&_>_section]:bg-[#ffffff08] [&_>_section]:rounded-[8px] [&_>_section]:p-3 [&_dl_>_div]:flex
              [&_dl_>_div]:justify-between [&_dl_>_div]:gap-2 [&_dl_>_div]:wrap-anywhere">
              <VersionDetails title="En este equipo" version={details.installed} />
              <VersionDetails title="Publicada" version={details.published} />
            </div>
          </>}
      </dialog>
    </>
  );
}
