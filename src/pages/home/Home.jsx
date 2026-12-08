import { NavLink, Outlet } from "react-router";
import { useState, useEffect, useRef } from "react";
import "./home.css";
import { tdtWebsite } from "../../tdt-website.js";
import { isInstallationBusy, useInstallation } from "./useInstallation.js";

const server = new URL(tdtWebsite).hostname;
const defaultAvatar = import.meta.env.BASE_URL + "img/banner2.webp";
const actionLabels = {
  uninstalled: "Instalar",
  update: "Actualizar",
  current: "Iniciar",
  error: "Reintentar",
  unpublished: "Reintentar",
  checking: "Comprobando…",
  removing: "Eliminando…",
};

export default function Home({ user, onLogout }) {
  const installation = useInstallation();
  const [loggingOut, setLoggingOut] = useState(false);
  const [game, setGame] = useState({ phase: "idle" });
  const gameActive = ["checking", "preparing", "running"].includes(game.phase);
  const launchPending = useRef(false);
  const { profile, phase } = installation.status;
  const installing = installation.installing || phase === "downloading" || phase === "installing";
  const actionDisabled = !profile || installing || isInstallationBusy(phase) || gameActive || loggingOut;
  let actionLabel = actionLabels[phase] ?? "Selecciona un tipo de instalación";
  if (!profile && phase !== "removing") actionLabel = "Selecciona un tipo de instalación";
  if (installing) actionLabel = "Instalando…";
  if (game.phase === "checking") actionLabel = "Buscando actualizaciones…";
  if (game.phase === "preparing") actionLabel = "Preparando…";
  if (game.phase === "running") actionLabel = "Minecraft abierto";
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [showSections, setShowSections] = useState(null);
  const [settingsError, setSettingsError] = useState(null);
  const [settingsAttempt, setSettingsAttempt] = useState(0);
  const hasSettingsBridge = typeof window.launcher?.getHomeSettings === "function";

  useEffect(() => {
    const launcher = window.launcher;
    if (!launcher?.onGameStatus || !launcher.getGameStatus) return;
    let active = true;
    let notified = false;
    const unsubscribe = launcher.onGameStatus((status) => {
      notified = true;
      setGame(status);
    });
    launcher.getGameStatus().then((status) => {
      if (active && !notified) setGame(status);
    }).catch(() => {});
    return () => { active = false; unsubscribe(); };
  }, []);

  async function launchAction() {
    if (actionDisabled || launchPending.current) return;
    if (phase !== "current") {
      setGame({ phase: "idle" });
      await installation.install(profile);
      return;
    }
    if (!window.launcher?.playGame) {
      setGame({ phase: "error", message: "Reinicia TDTL para usar el arranque de Minecraft." });
      return;
    }
    launchPending.current = true;
    setGame({ phase: "checking", message: "Buscando actualizaciones…" });
    try {
      await window.launcher.playGame(profile);
    } catch (error) {
      const message = error.message?.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, "");
      setGame({ phase: "error", message: message || "No se pudo abrir Minecraft." });
    } finally {
      launchPending.current = false;
    }
  }

  async function logout() {
    setLoggingOut(true);
    try {
      await window.launcher.logout();
    } catch (error) {
      console.error("Error al cerrar la sesión remota:", error);
    } finally {
      onLogout();
    }
  }

  useEffect(() => {
    if (!hasSettingsBridge) return;

    let active = true;
    window.launcher.getHomeSettings()
      .then((enabled) => {
        if (active) setShowSections(enabled === true);
      })
      .catch((error) => {
        if (!active) return;
        console.error("Error al consultar features.home:", error);
        const message = error instanceof Error ? error.message : String(error);
        setSettingsError(message.includes("No handler registered") ? "restart" : "connection");
      });

    return () => { active = false; };
  }, [hasSettingsBridge, settingsAttempt]);

  function retrySettings() {
    setSettingsError(null);
    setSettingsAttempt((previous) => previous + 1);
  }

  const userMenuRef = useRef(null);

  function toggleUserMenu() {
    setUserMenuOpen(prev => !prev);
  }

  // Evento para detectar clic fuera del menú
  useEffect(() => {
    if (!userMenuOpen) return;

    function handleClickOutside(event) {
      if (
        userMenuRef.current &&
        !userMenuRef.current.contains(event.target)
      ) {
        setUserMenuOpen(false);
      }
    }

    document.addEventListener("pointerdown", handleClickOutside);

    return () => {
      document.removeEventListener("pointerdown", handleClickOutside);
    };
  }, [userMenuOpen]);

  return (
    <div className="launcher">
      <header className="launcher-hero">
        <div className="hero-top">
          <div className="server">
            <span className="edition">Edición 3</span>
            <code>{server}</code>
          </div>

          <div className="user-actions relative" ref={userMenuRef}>
              <button type="button" onClick={toggleUserMenu} aria-expanded={userMenuOpen}
                className="flex items-center gap-3 rounded-xl p-3 hover:bg-neutral-800 cursor-pointer">
                <span>{user.username}</span>
                <img src={user.avatarUrl || defaultAvatar} alt="" className="h-10 w-10 rounded-full object-cover" />
              </button>
              {userMenuOpen && (
                <div className="user-menu absolute right-0 z-10 mt-2 w-48 rounded-xl bg-neutral-800 p-4 shadow-lg">
                  <button type="button" className="cursor-pointer hover:text-red-500" onClick={logout} disabled={loggingOut}>
                    {loggingOut ? "Cerrando sesión…" : "Cerrar sesión"}
                  </button>
                </div>
              )}
          </div>
        </div>

        <div className="hero-content flex justify-between">
          <div className="justify-start">
            <h1>Tierra de <span>Todos 3</span></h1>
            <p>Explora la Ciudadela Norte, completa metas de temporada y desbloquea emblemas junto a tu comunidad.</p>
            <p>{showSections ? "Consulta las noticias de la edición y los requisitos del modpack." : "Consulta los requisitos del modpack en Ajustes."}</p>
          </div>
          <div className="hero-actions justify-end">
            <button className="launch-button w-70 h-15 disabled:opacity-50 disabled:cursor-default" type="button"
              disabled={actionDisabled}
              onClick={launchAction}>
              {phase === "current" && !installing && !gameActive && <span aria-hidden="true">▶</span>} {actionLabel}
            </button>
            {game.message && game.phase !== "checking" && installation.status.phase === "current" && <p className="action-message" role="status">{game.message}</p>}
          </div>
        </div>
      </header>

      <div className="launcher-toolbar ">
        <nav aria-label="Secciones del launcher" className="">
          <NavLink to="/" end><span aria-hidden="true">▤</span> {showSections ? "Noticias" : "Inicio"}</NavLink>
          <NavLink to="/progreso"><span aria-hidden="true">♜</span> Progreso y emblemas</NavLink>
          <NavLink to="/ajustes"><span aria-hidden="true">⚙</span> Ajustes</NavLink>
        </nav>
      </div>
      {!hasSettingsBridge && (
        <p className="session-status" role="status">Abre o reinicia TDTL en Electron para cargar las secciones públicas.</p>
      )}
      {settingsError && (
        <div className="session-status">
          <p role="status">
            {settingsError === "restart"
              ? "Cierra Electron y vuelve a ejecutar pnpm run start para cargar la conexión actualizada."
              : "No se pudo consultar la configuración de TierraDeTodos."}
          </p>
          {settingsError === "connection" && (
            <button className="quiet-button mt-2" type="button" onClick={retrySettings}>Reintentar</button>
          )}
        </div>
      )}
      <Outlet context={{ installation, gameActive, showSections: hasSettingsBridge && !settingsError ? showSections : false }} />
    </div>
  );
}
