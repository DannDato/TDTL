import { useEffect, useState } from "react";
import { Link, Navigate, Route, Routes, useOutletContext } from "react-router";
import Home from "./pages/home/Home.jsx";
import InstallationStatus from "./pages/home/InstallationStatus.jsx";
import News from "./pages/home/News.jsx";
import { NewsSkeleton } from "./pages/home/HomeSkeleton.jsx";
import Login from "./pages/auth/Login.jsx";

function PublicHomeSections() {
  const { showSections, installation } = useOutletContext();

  return (
    <div className="news-grid">
      {showSections === null && <NewsSkeleton label="Cargando el inicio…" />}
      {showSections === true && <News />}
      <InstallationStatus {...installation} />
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
          <Route path="progreso" element={
            <section className="launcher-card card-content">
              <h2>Progreso y emblemas</h2>
              <p>Tu progreso aparecerá cuando el launcher se conecte a tu sesión web.</p>
            </section>
          } />
          <Route path="ajustes" element={
            <section className="launcher-card card-content">
              <h2>Ajustes</h2>
              <p>Requisitos del modpack de referencia: 6 GB de RAM y Java 21.</p>
            </section>
          } />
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
