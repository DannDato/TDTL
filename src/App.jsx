import { LoadingStatus } from "./elements/LoadingSpinner.jsx";
import { createPortal } from "react-dom";
import { LogOut } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, Navigate, Route, Routes, useOutletContext } from "react-router";
import Home from "./pages/home/Home.jsx";
import InstallationProgress from "./pages/home/InstallationProgress.jsx";
import News from "./pages/home/News.jsx";
import { NewsSkeleton } from "./pages/home/HomeSkeleton.jsx";
import Login from "./pages/auth/Login.jsx";
import Settings from "./pages/settings/Settings.jsx";
import GameSetup from "./pages/settings/GameSetup.jsx";
import Gallery from './pages/gallery/Gallery.jsx';
import Progress from "./pages/progress/Progress.jsx";

import AccountStatus from "./pages/auth/AccountStatus.jsx";

function PublicHomeSections() {
  const { showSections, installation, showInstallationProgress } = useOutletContext();

  if (showSections === false) {
    return showInstallationProgress ? <InstallationProgress status={installation.status} /> : null;
  }

  return (
    <div className="relative grid min-w-0">
      <div className="grid min-w-0 [&_>_section]:grid [&_>_section]:min-w-0 [transition:opacity_.24s_ease,_visibility_.24s]
        data-[hidden=true]:opacity-0 data-[hidden=true]:invisible motion-reduce:transition-none" data-hidden={showInstallationProgress} inert={showInstallationProgress}>
        {showSections === null ? <NewsSkeleton label="Cargando el inicio…" /> : <News />}
      </div>
      <InstallationProgress status={installation.status} active={showInstallationProgress} overlay />
    </div>
  );
}

import SupportView, { useSupport } from './pages/support/SupportView.jsx';

function WindowActions({ canLogout, loggingOut, reloadBlocked, onLogout }) {
  const { open: supportOpen } = useSupport();
  const titleBar = navigator.windowControlsOverlay?.visible;
  const reloadSlot = titleBar ? document.getElementById("window-reload-slot") : null;
  const logoutSlot = titleBar ? document.getElementById("launcher-title-actions") : null;

  const reload = (
    <button
      className="quiet-button launcher-reload"
      type="button"
      aria-label="Recargar TDT"
      title="Recargar TDT"
      disabled={reloadBlocked || loggingOut || supportOpen}
      onClick={() => window.location.reload()}
    >
      <span className="launcher-reload-icon" aria-hidden="true" />
    </button>
  );
  const logout = canLogout && (
    <button
      className="quiet-button launcher-reload"
      type="button"
      aria-label="Cerrar sesión"
      title="Cerrar sesión"
      disabled={loggingOut || supportOpen}
      onClick={onLogout}
    >
      <LogOut size={15} aria-hidden="true" />
    </button>
  );

  if (reloadSlot && logoutSlot) {
    return <>{createPortal(reload, reloadSlot)}{createPortal(logout, logoutSlot)}</>;
  }
  return <div className="window-title-actions-fallback">{logout}{reload}</div>;
}

export default function App() {
  return <SupportView><LauncherApp /></SupportView>;
}

function LauncherApp() {
  const [user, setUser] = useState(undefined);
  const [loggingOut, setLoggingOut] = useState(false);
  const [reloadBlocked, setReloadBlocked] = useState(false);
  const confirmLogout = useRef(null);
  const [gameActive, setGameActive] = useState(false);
  const [logoutError, setLogoutError] = useState("");
  const [initialPreferences, setInitialPreferences] = useState(null);
  const [preferencesError, setPreferencesError] = useState("");
  const [preferencesAttempt, setPreferencesAttempt] = useState(0);

  function requestLogout() {
    if (!user || loggingOut || confirmLogout.current.open) return;
    setLogoutError("");
    confirmLogout.current.showModal();
  }

  async function logout() {
    if (!user || loggingOut) return;
    setLogoutError("");
    setLoggingOut(true);
    try {
      await window.launcher.logout(gameActive);
      setUser(null);
    } catch (error) {
      setLogoutError(error.message?.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, "") || "No se pudo cerrar sesión.");
    } finally {
      setLoggingOut(false);
    }
  }

  useEffect(() => {
    let active = true;
    const unsubscribe = window.launcher?.onUserChanged?.(setUser);
    async function checkSession() {
      try {
        const profile = await window.launcher?.getUser?.();
        if (active) setUser(current => current === undefined ? profile ?? null : current);
      } catch (error) {
        console.error("Error al consultar la sesión:", error);
        if (active) setUser(current => current === undefined ? null : current);
      }
    }
    checkSession();
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, []);

  useEffect(() => {
    if (!window.launcher?.getGameStatus) return;
    let mounted = true;
    let receivedUpdate = false;
    function updateGameStatus(status) {
      setGameActive(["checking", "preparing", "running"].includes(status.phase));
    }
    const unsubscribe = window.launcher.onGameStatus(status => {
      receivedUpdate = true;
      updateGameStatus(status);
    });
    window.launcher.getGameStatus().then(status => {
      if (mounted && !receivedUpdate) updateGameStatus(status);
    }).catch(() => {});
    return () => {
      mounted = false;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (user?.status !== "ACTIVE") return;
    let active = true;
    setPreferencesError("");
    window.launcher.getPreferences(false).then(value => {
      if (active) setInitialPreferences(value);
    }).catch(() => {
      if (active) setPreferencesError("No se pudo cargar la configuración de Minecraft.");
    });
    return () => { active = false; };
  }, [user?.status, preferencesAttempt]);

  const username = user?.username;
  useEffect(() => {
    if (!username) confirmLogout.current?.close();
  }, [username]);

  useEffect(() => {
    if (!username) return;

    async function refresh() {
      try {
        await window.launcher.getUser(true);
      } catch {
        // Conserva el último estado confirmado si la API no responde.
      }
    }

    const timer = window.setInterval(refresh, 30_000);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [username]);

  let screen;
  if (user && user.status !== "ACTIVE") {
    screen = <AccountStatus user={user} loggingOut={loggingOut} onRefresh={(profile) => setUser(current =>
      current?.username === username ? profile : current
    )} onLogout={requestLogout} />;
  } else if (user && !initialPreferences) {
    screen = <main className="launcher-session-check" aria-busy={!preferencesError}>
      {preferencesError ? <section className="launcher-card card-content">
        <p role="alert">{preferencesError}</p>
        <button className="quiet-button" type="button" onClick={() => setPreferencesAttempt(value => value + 1)}>Reintentar</button>
      </section> : <LoadingStatus>Cargando ajustes…</LoadingStatus>}
    </main>;
  } else if (user && !initialPreferences.setupCompleted) {
    screen = <GameSetup preferences={initialPreferences} onComplete={setInitialPreferences} />;
  } else if (user === undefined) {
    screen = <main className="launcher-session-check" aria-busy="true"><LoadingStatus>Comprobando sesión…</LoadingStatus></main>;
  } else {
    screen = (
      <main key={user ? "home" : "login"} className="launcher-screen-fade">
        <Routes>
          <Route path="login" element={user ? <Navigate to="/" replace /> : <Login onLogin={setUser} />} />
          <Route element={user ? <Home user={user} loggingOut={loggingOut} logout={requestLogout} onReloadBlockedChange={setReloadBlocked} /> : <Navigate to="/login" replace />}>
            <Route index element={<PublicHomeSections />} />
            <Route path="progreso" element={<Progress />} />
            <Route path="capturas" element={<Gallery />} />
            <Route path="ajustes" element={<Settings />} />
            <Route path="*" element={
              <section className="launcher-card card-content">
                <h2>Pantalla no encontrada</h2>
                <Link to="/" className="underline">Volver al inicio</Link>
              </section>
            } />
          </Route>
        </Routes>
      </main>
    );
  }

  return (
    <>
      <WindowActions canLogout={Boolean(user)} loggingOut={loggingOut} reloadBlocked={reloadBlocked} onLogout={requestLogout} />
      {screen}
      <dialog ref={confirmLogout} className="launcher-card card-content settings-confirm" aria-labelledby="logout-title"
        aria-describedby="logout-description" onCancel={event => { if (loggingOut) event.preventDefault(); }}>
        <h2 id="logout-title">¿Quieres cerrar sesión?</h2>
        <p id="logout-description">{gameActive
          ? "TDT cerrará Minecraft primero. Guarda lo que estés haciendo antes de continuar."
          : "Volverás a la pantalla de acceso de TDT."}</p>
        {loggingOut && <LoadingStatus>{gameActive ? "Cerrando Minecraft…" : "Cerrando sesión…"}</LoadingStatus>}
        {logoutError && <p role="alert" className="settings-error">{logoutError}</p>}
        <div className="settings-actions">
          <button className="quiet-button" type="button" disabled={loggingOut} onClick={() => confirmLogout.current.close()}>Cancelar</button>
          <button className="quiet-button settings-remove" type="button" disabled={loggingOut} onClick={logout}>
            {gameActive ? "Cerrar Minecraft y salir de la sesión" : "Cerrar sesión"}
          </button>
        </div>
      </dialog>
    </>
  );
}
