import { useEffect, useState } from "react";
import { publicTdtImageUrl, tdtWebsite } from "../../shared/tdt-website.js";
import Credencial from "../progress/Credencial.jsx";

const statusLabels = { ACTIVE: "Activo", PENDING: "Pendiente", INACTIVE: "Inactivo", BANNED: "Suspendido" };

export default function HeroCredential({ username, loggingOut, logout }) {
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
    <aside className="min-w-0 self-start w-[min(100%,_18.216rem)] max-[761px]:justify-self-start" aria-label="Tu credencial">
      {credential ? (
        <div className="[zoom:.76176]">
          <Credencial user={{ ...credential, avatarUrl: avatar, mc_skin_head: null }}
            currentStatus={{ label: statusLabels[status] ?? "Desconocido", color: credential.statusColor || "#8a8a8a" }}
            isInactiveStatus={status === "INACTIVE"} isCancelledStatus={status === "BANNED"} readOnly />
        </div>
      ) : (
        <div className="launcher-card grid place-content-center justify-items-center gap-2 min-h-[24.84rem] p-3 text-(--muted)
          text-[.82rem] text-center">
          <p role="status">{credential === undefined ? "Cargando credencial…" : "No se pudo cargar tu credencial."}</p>
          {credential === null && <button className="quiet-button" type="button" onClick={() => {
            setCredential(undefined);
            setAttempt(value => value + 1);
          }}>Reintentar</button>}
        </div>
      )}
      {/* <div className="flex flex-wrap items-baseline justify-between [gap:4px_12px] [padding:6px_4px_0] text-(--muted) text-[.75rem]">
        <a className="py-0.5 underline underline-offset-[.2em] hover:text-[#edf3fc] focus-visible:text-[#edf3fc] focus-visible:outline focus-visible:outline-offset-[3px]" href={tdtWebsite + "/profile"} target="_blank" rel="noreferrer">Perfil</a>
        <button type="button" className="cursor-pointer py-0.5 underline underline-offset-[.2em] hover:text-[#edf3fc] focus-visible:text-[#edf3fc]
          focus-visible:outline focus-visible:outline-offset-[3px] disabled:cursor-not-allowed disabled:opacity-55" disabled={loggingOut} onClick={logout}>
          {loggingOut ? "Cerrando sesión…" : "Cerrar sesión"}
        </button>
      </div> */}
    </aside>
  );
}
