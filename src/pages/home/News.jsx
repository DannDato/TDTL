import { useState } from "react";

export default function News() {
  const [verificationMessage, setVerificationMessage] = useState("");

  return (
    <section className="news-grid" aria-label="Noticias">
      <article className="launcher-card event-card">
        <img src={import.meta.env.BASE_URL + "img/banner2.webp"} alt="" />
        <div className="card-content">
          <p className="card-label event-label">Evento de comunidad · Ejemplo</p>
          <h2>Torneo de construcción en Ciudadela Norte</h2>
          <p>Reúne a tu comunidad y desbloquea el emblema dorado de Arquitecto.</p>
        </div>
      </article>
      <article className="launcher-card release-card">
        <div className="card-content">
          <p className="card-label release-label">Notas de versión · Ejemplo</p>
          <h2>Optimización de shaders y nuevos comandos de comunidad</h2>
          <ul>
            <li>Menor consumo de RAM al cargar chunks.</li>
            <li>Correcciones en solicitudes de ingreso a comunidades.</li>
            <li>Sincronización de emblemas equipados.</li>
          </ul>
        </div>
        <div className="release-footer">
          <span role="status">{verificationMessage || "Modpack pendiente de verificar"}</span>
          <button className="quiet-button" type="button" onClick={() => setVerificationMessage("La verificación del modpack aún no está conectada.")}>
            Verificar archivos
          </button>
        </div>
      </article>
    </section>
  );
}
