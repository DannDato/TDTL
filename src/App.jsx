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
import Gallery from './pages/gallery/Gallery.jsx';
import Progress from "./pages/progress/Progress.jsx";

import AccountStatus from "./pages/auth/AccountStatus.jsx";

function PublicHomeSections() {
  const { showSections, installation, showInstallationProgress } = useOutletContext();

  if (showSections === false) {
    return showInstallationProgress ? <InstallationProgress status={installation.status} /> : null;
  }

  return (
    <div className="news-slot">
      <div className="news-content" data-hidden={showInstallationProgress} inert={showInstallationProgress}>
        {showSections === null ? <NewsSkeleton label="Cargando el inicio…" /> : <News />}
      </div>
      <InstallationProgress status={installation.status} active={showInstallationProgress} />
    </div>
  );
}

import SupportView, { useSupport } from './SupportView.jsx';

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

  function requestLogout() {
    if (user && !loggingOut) confirmLogout.current.showModal();
  }

  async function logout() {
    confirmLogout.current.close();
    if (!user || loggingOut) return;
    setLoggingOut(true);
    try {
      await window.launcher.logout();
    } catch (error) {
      console.error("Error al cerrar la sesión remota:", error);
    } finally {
      setUser(null);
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
  } else if (user === undefined) {
    screen = <main className="launcher-session-check" aria-busy="true"><p role="status">Comprobando sesión…</p></main>;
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
        aria-describedby="logout-description">
        <h2 id="logout-title">¿Quieres cerrar sesión?</h2>
        <p id="logout-description">Volverás a la pantalla de acceso de TDT.</p>
        <div className="settings-actions">
          <button className="quiet-button" type="button" onClick={() => confirmLogout.current.close()}>Cancelar</button>
          <button className="quiet-button settings-remove" type="button" onClick={logout}>Cerrar sesión</button>
        </div>
      </dialog>
    </>
  );
}
