import { NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { useState, useEffect, useLayoutEffect, useRef } from "react";
import LauncherFooter from "./LauncherFooter.jsx";
import { tdtWebsite } from "../../tdt-website.js";
import { isInstallationBusy, useInstallation } from "./useInstallation.js";

import HeroCredential from "./HeroCredential.jsx";
import InstallationStatus from "./InstallationStatus.jsx";

const server = new URL(tdtWebsite).hostname;
const actionLabels = {
  uninstalled: "Instalar",
  repair: "Reparar",
  update: "Actualizar",
  current: "Iniciar",
  error: "Reintentar",
  offline: "Reintentar consulta",
  unpublished: "Sin versión publicada",
  checking: "Comprobando…",
  removing: "Eliminando…",
};

export default function Home({ user, onLogout }) {
  const installation = useInstallation();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const isHome = pathname === "/";
  const installationsPanel = useRef(null);
  const [homePanelHeight, setHomePanelHeight] = useState(null);
  const [profilePrompt, setProfilePrompt] = useState(false);
  const [dismissedCompletion, setDismissedCompletion] = useState(null);
  const [loggingOut, setLoggingOut] = useState(false);
  const [game, setGame] = useState({ phase: "idle" });
  const gameActive = ["checking", "preparing", "running"].includes(game.phase);
  const launchPending = useRef(false);
  const { profile, phase, completion } = installation.status;
  const installing = installation.installing || phase === "downloading" || phase === "installing";
  const { estimate, retry } = installation.status;
  const checksDisk = ["uninstalled", "update", "repair"].includes(phase) || (phase === "error" && retry === "install");
  const diskBlocked = checksDisk && Boolean(estimate?.unavailable || (estimate && estimate.free < estimate.required));
  const showCompletion = phase === "current" && Boolean(completion) && completion.id !== dismissedCompletion;
  const showInstallationProgress = showCompletion || (installing && phase !== "error" && phase !== "unpublished");
  const actionBlocked = phase === "unpublished" || installing || isInstallationBusy(phase) || gameActive || loggingOut || diskBlocked;
  const needsProfile = !profile && phase === "select" && !actionBlocked;
  const actionDisabled = actionBlocked || (!profile && !needsProfile && phase !== "error");
  let actionLabel = actionLabels[phase] ?? "Selecciona un tipo de instalación";
  if (diskBlocked) actionLabel = estimate.unavailable ? "Comprobar espacio" : "Espacio insuficiente";
  if (phase === "select") actionLabel = "Selecciona un tipo de instalación";
  if (installing) actionLabel = "Instalando…";
  if (gameActive) actionLabel = "Iniciar";
  const [showSections, setShowSections] = useState(null);
  const [settingsError, setSettingsError] = useState(null);
  const [settingsAttempt, setSettingsAttempt] = useState(0);
  const hasSettingsBridge = typeof window.launcher?.getHomeSettings === "function";

  useLayoutEffect(() => {
    if (!isHome) return;
    const panel = installationsPanel.current;
    const wide = window.matchMedia("(min-width: 761px)");
    const measure = () => {
      if (wide.matches) setHomePanelHeight(panel.getBoundingClientRect().height);
    };
    const observer = new ResizeObserver(measure);
    measure();
    observer.observe(panel);
    return () => observer.disconnect();
  }, [isHome]);

  useEffect(() => {
    if (!completion) return;
    const timer = setTimeout(() => setDismissedCompletion(completion.id), 3000);
    return () => clearTimeout(timer);
  }, [completion]);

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
    if (needsProfile) {
      setProfilePrompt(true);
      return;
    }
    if (phase === "offline" || (phase === "error" && installation.status.retry !== "install")) {
      await installation.refresh(profile);
      return;
    }
    if (phase !== "current") {
      setGame({ phase: "idle" });
      if (pathname !== "/") navigate("/");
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
    if (loggingOut) return;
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

  return (
    <div className="launcher launcher-shell">
      <button className="quiet-button launcher-reload" type="button" aria-label="Recargar launcher" title="Recargar launcher"
        disabled={installing || isInstallationBusy(phase) || gameActive || loggingOut}
        onClick={() => window.location.reload()}>
        <span className="launcher-reload-icon" aria-hidden="true" />
      </button>
      <div className="launcher-masthead">
        <header className="launcher-hero" style={installation.status.backgroundUrl
          ? { "--version-background": `url(${JSON.stringify(installation.status.backgroundUrl)})` }
          : undefined}>
          <div className="hero-top">
            <div className="server">
              <span className="edition">Edición 3</span>
              <code>{server}</code>
            </div>
          </div>

          <div className="hero-content flex justify-between">
            <div className="justify-start">
              <h1>Tierra de <span>Todos 3</span></h1>
              <p>Explora la Ciudadela Norte y desbloquea emblemas.</p>
              <p>{showSections ? "Consulta las noticias de la edición y los requisitos del modpack." : "Consulta los requisitos del modpack en Ajustes."}</p>
            </div>
            <div className="hero-actions">
              <button className="launch-button" type="button"
                disabled={actionDisabled}
                data-action={phase === "uninstalled" || phase === "update" ? "install" : undefined}
                data-profile-prompt={needsProfile || undefined}
                aria-controls={needsProfile ? "installation-card" : undefined}
                onClick={launchAction}>
                {phase === "current" && !installing && !gameActive && <span aria-hidden="true">▶</span>} {actionLabel}
              </button>
              <p className="action-message" role="status">
                {phase === "current" && game.message && (
                  <>
                    {(game.phase === "checking" || game.phase === "preparing") && <span className="action-spinner" aria-hidden="true" />}
                    <span>{game.message}</span>
                  </>
                )}
              </p>
            </div>
          </div>
        </header>
        <HeroCredential username={user.username} />
      </div>

      <div className="launcher-toolbar">
        <nav aria-label="Secciones del launcher gap-5">
          <NavLink to="/" end><span aria-hidden="true">▤</span> Inicio</NavLink>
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
      <div className="launcher-body" data-home={isHome}
        style={homePanelHeight ? { "--home-panel-height": homePanelHeight + "px" } : undefined}>
        <div className="launcher-tab-content">
          <Outlet context={{ installation, gameActive, loggingOut, logout, showInstallationProgress,
            showSections: hasSettingsBridge && !settingsError ? showSections : false }} />
        </div>
        <aside ref={installationsPanel} className="launcher-installations" aria-label="Panel de instalación">
          <InstallationStatus {...installation} gameActive={gameActive} loggingOut={loggingOut}
            profilePrompt={profilePrompt} setProfilePrompt={setProfilePrompt} />
        </aside>
      </div>
      <LauncherFooter />
    </div>
  );
}
