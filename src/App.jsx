import { useEffect, useState } from "react";
import { Link, Navigate, Route, Routes, useOutletContext } from "react-router";
import Home from "./pages/home/Home.jsx";
import InstallationProgress from "./pages/home/InstallationProgress.jsx";
import News from "./pages/home/News.jsx";
import { NewsSkeleton } from "./pages/home/HomeSkeleton.jsx";
import Login from "./pages/auth/Login.jsx";
import Settings from "./pages/settings/Settings.jsx";
import Progress from "./pages/progress/Progress.jsx";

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

export default function App() {
  const [user, setUser] = useState(undefined);

  useEffect(() => {
    let active = true;
    async function checkSession() {
      try {
        const profile = await window.launcher?.getUser?.();
        if (active) setUser(profile ?? null);
      } catch (error) {
        console.error("Error al consultar la sesión:", error);
        if (active) setUser(null);
      }
    }
    checkSession();
    return () => { active = false; };
  }, []);

  if (user === undefined) return <main className="launcher"><p role="status">Comprobando sesión…</p></main>;

  return (
    <main>
      <Routes>
        <Route path="login" element={user ? <Navigate to="/" replace /> : <Login onLogin={setUser} />} />
        <Route element={user ? <Home user={user} onLogout={() => setUser(null)} /> : <Navigate to="/login" replace />}>
          <Route index element={<PublicHomeSections />} />
          <Route path="progreso" element={<Progress />} />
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
