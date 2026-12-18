import { NavLink, Outlet, useMatch, useNavigate } from "react-router";
import { useState, useEffect, useLayoutEffect, useRef } from "react";
import LoadingSpinner from "../../elements/LoadingSpinner.jsx";
import LauncherFooter from "./LauncherFooter.jsx";
import { tdtWebsite } from "../../shared/tdt-website.js";
import { isInstallationBusy, useInstallation } from "./useInstallation.js";

import HeroCredential from "./HeroCredential.jsx";
import InstallationStatus from "./InstallationStatus.jsx";

const tabClass = "rounded-[5px] px-2.5 py-1.5 text-[.8rem] font-[650] hover:bg-[#373737] aria-[current=page]:bg-[#2f2f2f]";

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

export default function Home({ user, loggingOut, logout, onReloadBlockedChange }) {
  const installation = useInstallation();
  const navigate = useNavigate();
  const isHome = Boolean(useMatch("/"));
  const isProgress = Boolean(useMatch("/progreso"));
  const isGallery = Boolean(useMatch("/capturas"));
  const isSettings = Boolean(useMatch("/ajustes"));
  const showCredential = isHome || isProgress || isGallery;
  const showInstallations = isHome || isSettings;
  const installationsPanel = useRef(null);
  const [homePanelHeight, setHomePanelHeight] = useState(null);
  const [profilePrompt, setProfilePrompt] = useState(false);
  const [dismissedCompletion, setDismissedCompletion] = useState(null);
  const [game, setGame] = useState({ phase: "idle" });
  const gameActive = ["checking", "preparing", "running"].includes(game.phase);
  const launchPending = useRef(false);
  const { profile, phase, completion, backgroundUrl, installed, profiles } = installation.status;
  const grayscaleBackground = installed === false || phase === "update" || profiles?.[profile]?.phase === "update";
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
  const preparingGame = game.phase === "checking" || game.phase === "preparing";
  const actionLoading = installing || isInstallationBusy(phase) || preparingGame;
  if (game.phase === "checking") actionLabel = "Comprobando…";
  if (game.phase === "preparing") actionLabel = "Preparando…";
  if (game.phase === "running") actionLabel = "Minecraft abierto";
  const [showSections, setShowSections] = useState(null);
  const [settingsError, setSettingsError] = useState(null);
  const [settingsAttempt, setSettingsAttempt] = useState(0);
  const hasSettingsBridge = typeof window.launcher?.getHomeSettings === "function";
  const publicSections = hasSettingsBridge && !settingsError ? showSections : false;
  const hasMainContent = !isHome || publicSections !== false || showInstallationProgress;
  const columns = isHome && hasMainContent
    ? "min-[761px]:grid-cols-[18.216rem_minmax(0,1fr)] min-[1041px]:grid-cols-[18.216rem_minmax(0,1fr)_minmax(14rem,26%)]"
    : showCredential
      ? "min-[761px]:grid-cols-[18.216rem_minmax(0,1fr)]"
      : isSettings ? "min-[761px]:grid-cols-[minmax(0,1fr)_minmax(15rem,30%)]" : "";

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
      if (!showInstallations) navigate("/ajustes");
      setProfilePrompt(true);
      return;
    }
    if (phase === "offline" || (phase === "error" && installation.status.retry !== "install")) {
      await installation.refresh(profile);
      return;
    }
    if (phase !== "current") {
      setGame({ phase: "idle" });
      if (!isHome) navigate("/");
      await installation.install(profile);
      return;
    }
    if (!window.launcher?.playGame) {
      setGame({ phase: "error", message: "Reinicia TDT para usar el arranque de Minecraft." });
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

  const reloadBlocked = installing || isInstallationBusy(phase) || gameActive;
  useLayoutEffect(() => {
    onReloadBlockedChange(reloadBlocked);
    return () => onReloadBlockedChange(false);
  }, [reloadBlocked, onReloadBlockedChange]);

  return (
    <div className="mx-auto flex min-h-(--launcher-content-height) max-w-[1440px] flex-col
      px-[clamp(12px,1.8vw,26px)] pt-[clamp(8px,1.1vw,16px)] pb-[clamp(12px,1.8vw,26px)]
      [--line:#ffffff12] [--muted:#bbc6d3] [--gold:#ffbc07] [--teal:#19d9c1]">
      <header className="relative isolate flex min-h-[clamp(250px,_33.8vw,_330px)] flex-col justify-between gap-12
        [padding:clamp(22px,_3.2vw,_46px)] overflow-hidden rounded-[16px]">
        {profile && backgroundUrl && (
          <div key={backgroundUrl} className="group/background pointer-events-none absolute inset-0 -z-1 opacity-0
            [&:has(img.is-loaded)]:animate-[hero-background-in_.55s_ease-out_both]
            motion-reduce:[&:has(img.is-loaded)]:animate-none motion-reduce:[&:has(img.is-loaded)]:opacity-100"
            data-grayscale={grayscaleBackground} aria-hidden="true">
            <img className="h-full w-full object-cover object-[center_44%] transition-[filter] duration-[400ms]
              group-data-[grayscale=true]/background:grayscale motion-reduce:transition-none" src={backgroundUrl} alt=""
              onLoad={event => event.currentTarget.classList.add("is-loaded")} />
            <div className="absolute inset-0 [background:linear-gradient(0deg,#101010c2,#10101070_66%,#10101029),linear-gradient(90deg,#14141424,#1414144a)]" />
          </div>
        )}
        <div className="flex items-center gap-3 justify-between max-[581px]:items-start">
          <div className="flex items-center gap-2 text-[.78rem] wrap-anywhere
            max-[581px]:items-start max-[581px]:flex-col">
            <span className="bg-[#292929db] [border:1px_solid_#ffffff09] rounded-[20px] text-(--gold) text-[.68rem] font-bold
              [padding:3px_8px] uppercase whitespace-nowrap">Edición 3</span>
            <code className="select-all text-[#d1dce9]">{server}</code>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 -translate-y-[clamp(10px,1.7vw,20px)] max-[581px]:flex-col max-[581px]:items-stretch">
          <div className="min-w-0 [text-shadow:0_1px_8px_#000b] text-(--muted) text-[clamp(.78rem,1.45vw,1rem)] leading-[1.45]">
            <h1 className="mb-[7px] text-[clamp(1.8rem,4vw,3.6rem)] leading-[1.03] font-[850] tracking-[-.035em] uppercase text-[#edf3fc]">Tierra de <span className="text-(--gold)">Todos 3</span></h1>
            <p>Explora la Ciudadela Norte y desbloquea emblemas.</p>
            <p>{showSections ? "Consulta las noticias de la edición y los requisitos del modpack." : "Consulta los requisitos del modpack en Ajustes."}</p>
          </div>
          <div className="grid grid-rows-[3.75rem_2rem] gap-1 [flex:0_0_min(42%,_17.5rem)] min-w-0 self-center
            max-[581px]:flex-none max-[581px]:self-start
            max-[581px]:w-[min(100%,_17.5rem)]">
            <button className="rounded-[10px] [padding:7px_12px] text-[.78rem] font-[650] cursor-pointer inline-flex justify-center
              items-center gap-[9px] min-w-0 min-h-10 bg-[#386bb4] text-white
              [&:enabled:not([data-profile-prompt]):hover]:bg-[#2f5e9f] [&[data-action=install]:enabled]:bg-(--gold)
              [&[data-action=install]:enabled]:text-[#211700] [&[data-action=install]:enabled:hover]:bg-[#ffd052]
              disabled:bg-[rgb(225_225_225_/_.24)] disabled:shadow-[inset_0_0_0_1px_rgb(255_255_255_/_.18)]
              disabled:text-[#f0f0f0] data-profile-prompt:bg-[rgb(225_225_225_/_.24)]
              data-profile-prompt:shadow-[inset_0_0_0_1px_rgb(255_255_255_/_.18)] data-profile-prompt:text-[#f0f0f0]
              disabled:cursor-not-allowed [&[data-profile-prompt]:hover]:bg-[rgb(225_225_225_/_.32)]
              enabled:active:[filter:brightness(.94)] max-[581px]:max-w-full" type="button"
              disabled={actionDisabled}
              aria-busy={actionLoading}
              data-action={phase === "uninstalled" || phase === "update" ? "install" : undefined}
              data-profile-prompt={needsProfile || undefined}
              aria-controls={needsProfile && showInstallations ? "installation-card" : undefined}
              onClick={launchAction}>
              {actionLoading ? <LoadingSpinner /> : phase === "current" && !gameActive && <span aria-hidden="true">▶</span>} {actionLabel}
            </button>
            <p className="flex items-baseline gap-[5px]
              m-0 overflow-auto wrap-anywhere
              text-[#b0b0b0] text-[.76rem] leading-[1.3]" role="status">
              {phase === "current" && game.message && (
                <span>{game.message}</span>
              )}
            </p>
          </div>
        </div>
      </header>

      <div className="relative z-1 mt-[clamp(-26px,-3.4vw,-22px)] mb-2 flex justify-center px-2 max-[801px]:mt-2 max-[581px]:mt-[-17px]">
        <nav className="flex flex-wrap items-center justify-center gap-2.5 rounded-[9px] bg-[#1e1e1e] px-2.5 py-[5px]" aria-label="Secciones del launcher">
          <NavLink className={tabClass} to="/" end><span aria-hidden="true">▤</span> Inicio</NavLink>
          <NavLink className={tabClass} to="/progreso"><span aria-hidden="true">♜</span> Progreso</NavLink>
          <NavLink className={tabClass} to="/capturas"><span aria-hidden="true">▧</span> Capturas</NavLink>
          <NavLink className={tabClass} to="/ajustes"><span aria-hidden="true">⚙</span> Ajustes</NavLink>
        </nav>
      </div>
      {isHome && !hasSettingsBridge && (
        <p className="text-(--muted) text-[.72rem]" role="status">Abre o reinicia TDT en Electron para cargar las secciones públicas.</p>
      )}
      {isHome && settingsError && (
        <div className="text-(--muted) text-[.72rem]">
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
      <div className={`group/body mb-6 grid min-w-0 grid-cols-1 gap-3 ${columns}`} data-home={isHome}
        style={homePanelHeight ? { "--home-panel-height": homePanelHeight + "px" } : undefined}>
        {showCredential && <HeroCredential username={user.username} loggingOut={loggingOut} logout={logout} />}
        {hasMainContent && (
          <div className="min-w-0 group-data-[home=true]/body:grid">
            <Outlet context={{ installation, gameActive, loggingOut, showInstallationProgress, showSections: publicSections }} />
          </div>
        )}
        {showInstallations && (
          <aside ref={installationsPanel}
            className={`relative min-w-0 group-data-[home=true]/body:grid
              group-data-[home=false]/body:before:absolute group-data-[home=false]/body:before:inset-0
              group-data-[home=false]/body:before:rounded-[13px] group-data-[home=false]/body:before:pointer-events-none
              group-data-[home=false]/body:before:[background:radial-gradient(circle,_rgb(255_255_255_/_.11)_1.15px,_transparent_1.15px)_0_0_/_9px_9px]
              group-data-[home=false]/body:before:[mask-image:linear-gradient(#000,_rgb(0_0_0_/_.7)_60%,_transparent)]
              max-[760px]:before:hidden ${isHome && hasMainContent ? "min-[761px]:max-[1040px]:col-span-full" : ""}`}
            aria-label="Panel de instalación">
            <InstallationStatus {...installation} gameActive={gameActive} game={game} loggingOut={loggingOut}
              profilePrompt={profilePrompt} setProfilePrompt={setProfilePrompt} />
          </aside>
        )}
      </div>
      <LauncherFooter />
    </div>
  );
}
