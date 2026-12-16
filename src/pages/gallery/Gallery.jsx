import { LoadingStatus } from "../../elements/LoadingSpinner.jsx";
import { useEffect, useRef, useState } from "react";
import { Images, X } from "lucide-react";
import { installationProfiles } from "../../shared/installation-profiles.js";

const dateFormat = new Intl.DateTimeFormat("es-MX", { dateStyle: "medium", timeStyle: "short" });
const imageUrl = image => "tdt-captura://galeria/" + image.id;

function Preview({ image, onClose }) {
  const dialog = useRef(null);
  useEffect(() => { dialog.current.showModal(); }, []);

  return (
    <dialog ref={dialog} className="capture-preview" onClose={onClose}
      onClick={event => { if (event.target === event.currentTarget) onClose(); }}
      aria-label="Captura ampliada">
      <div>
        <button type="button" onClick={onClose} aria-label="Cerrar vista ampliada" autoFocus><X size={20} /></button>
        <img src={imageUrl(image)} alt="Captura de Minecraft ampliada" />
        <p>{dateFormat.format(image.createdAt)} · {installationProfiles[image.profile]}</p>
      </div>
    </dialog>
  );
}

export default function Gallery() {
  const [images, setImages] = useState(null);
  const [failed, setFailed] = useState(false);
  const [selected, setSelected] = useState(null);
  const listCaptures = useRef(null);

  useEffect(() => {
    let request = 0;
    async function load() {
      const current = ++request;
      try {
        const items = await window.launcher.listCaptures();
        if (request !== current) return;
        setImages(items);
        setFailed(false);
      } catch {
        if (request === current) setFailed(true);
      }
    }
    listCaptures.current = load;
    const unsubscribe = window.launcher?.onCapturesChanged?.(load);
    void load();
    return () => {
      request++;
      unsubscribe?.();
    };
  }, []);

  return (
    <section className="launcher-card card-content capture-gallery" aria-labelledby="capture-gallery-title">
      <header>
        <h1 id="capture-gallery-title"><Images size={20} aria-hidden="true" /> Capturas</h1>
        <p>Las capturas de Minecraft se guardan en este equipo, incluso si eliminas un perfil.</p>
      </header>
      {failed && <div role="status">No se pudieron consultar todas las capturas.{" "}
        <button type="button" className="quiet-button" onClick={() => listCaptures.current?.()}>Reintentar</button>
      </div>}
      {images === null && !failed && <LoadingStatus>Cargando capturas…</LoadingStatus>}
      {images?.length === 0 && !failed && <p className="capture-empty">Presiona F2 en Minecraft para tomar tu primera captura.</p>}
      {images?.length > 0 && (
        <div className="capture-masonry">
          {images.map(image => (
            <button key={image.id} type="button" onClick={() => setSelected(image)}>
              <img src={imageUrl(image)} alt="" loading="lazy" decoding="async" />
              <span>{dateFormat.format(image.createdAt)} · {installationProfiles[image.profile]}</span>
            </button>
          ))}
        </div>
      )}
      {selected && <Preview image={selected} onClose={() => setSelected(null)} />}
    </section>
  );
}
