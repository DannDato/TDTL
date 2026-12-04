import { Link, Route, Routes } from "react-router";
import Home from "./pages/home/Home.jsx";
import News from "./pages/home/News.jsx";

export default function App() {
  return (
    <main>
      <Routes>
        <Route element={<Home />}>
          <Route index element={<News />} />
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
              <Link to="/" className="underline">Volver a noticias</Link>
            </section>
          } />
        </Route>
      </Routes>
    </main>
  );
}
