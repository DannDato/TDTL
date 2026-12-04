import { NavLink, Outlet } from "react-router";
import { useState } from "react";
import "./home.css";

const server = "tdt.dannprod.com";

export default function Home() {
  const [copyLabel, setCopyLabel] = useState("Copiar IP");
  const [launchMessage, setLaunchMessage] = useState("");

  async function copyServer() {
    try {
      if (window.launcher) {
        await window.launcher.copyServer();
      } else {
        await navigator.clipboard.writeText(server);
      }
      setCopyLabel("IP copiada");
    } catch {
      setCopyLabel("No se pudo copiar");
    }
  }

  return (
    <div className="launcher">
      <header className="launcher-hero">
        <div className="hero-top">
          <div className="server">
            <span className="edition">Edición 3</span>
            <code>{server}</code>
          </div>
        </div>

        <div className="hero-content flex justify-between">
          <div className="justify-start">
            <h1>Tierra de <span>Todos 3</span></h1>
            <p>Explora la Ciudadela Norte, completa metas de temporada y desbloquea emblemas junto a tu comunidad.</p>
            <p>Consulta las noticias de la edición y los requisitos del modpack.</p>
          </div>
          <div className="hero-actions justify-end">
            <button className="launch-button w-70 h-15" type="button" onClick={() => setLaunchMessage("El inicio del juego aún no está conectado.")}>
              <span aria-hidden="true">▶</span> Iniciar
            </button>
            {launchMessage && <p className="action-message" role="status">{launchMessage}</p>}  
          </div>
        </div>
        <div className="hero-cubes" aria-hidden="true"><span>⬡</span><span>⬡</span><span>⬡</span></div>
      </header>

      <div className="launcher-toolbar">
        <nav aria-label="Secciones del launcher">
          <NavLink to="/" end><span aria-hidden="true">▤</span> Noticias</NavLink>
          <NavLink to="/progreso"><span aria-hidden="true">♜</span> Progreso y emblemas</NavLink>
          <NavLink to="/ajustes"><span aria-hidden="true">⚙</span> Ajustes</NavLink>
        </nav>
        <span className="session-status">Sesión web sin conectar</span>
      </div>
      <Outlet />
    </div>
  );
}
