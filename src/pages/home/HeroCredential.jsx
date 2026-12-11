import { useEffect, useState } from "react";
import { publicTdtImageUrl } from "../../tdt-website.js";
import Credencial from "../progress/Credencial.jsx";

const statusLabels = { ACTIVE: "Activo", PENDING: "Pendiente", INACTIVE: "Inactivo", BANNED: "Suspendido" };

export default function HeroCredential({ username }) {
  const [credential, setCredential] = useState(undefined);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const result = await window.launcher.getCredential();
        if (active) setCredential(result?.user ?? null);
      } catch {
        if (active) setCredential(null);
      }
    }
    load();
    return () => { active = false; };
  }, [username, attempt]);

  const status = String(credential?.status ?? "").toUpperCase();
  const avatar = publicTdtImageUrl(credential?.avatarUrl) ?? publicTdtImageUrl(credential?.mc_skin_head);

  return (
    <aside className="hero-credential" aria-label="Tu credencial">
      {credential ? (
        <div className="hero-credential-content">
          <Credencial user={{ ...credential, avatarUrl: avatar, mc_skin_head: null }}
            currentStatus={{ label: statusLabels[status] ?? "Desconocido", color: credential.statusColor || "#8a8a8a" }}
            isInactiveStatus={status === "INACTIVE"} isCancelledStatus={status === "BANNED"} readOnly />
        </div>
      ) : (
        <div className="launcher-card hero-credential-status">
          <p role="status">{credential === undefined ? "Cargando credencial…" : "No se pudo cargar tu credencial."}</p>
          {credential === null && <button className="quiet-button" type="button" onClick={() => {
            setCredential(undefined);
            setAttempt(value => value + 1);
          }}>Reintentar</button>}
        </div>
      )}
    </aside>
  );
}
