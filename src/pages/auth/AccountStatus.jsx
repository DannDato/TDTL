import LoadingSpinner from "../../elements/LoadingSpinner.jsx";
import { useState } from "react";
import { LogOut, MessageSquarePlus, RotateCw, UserRound } from "lucide-react";
import cancelledStamp from "../../img/cancelled.png";
import LauncherFooter from "../home/LauncherFooter.jsx";
import Gallery from "../gallery/Gallery.jsx";
import { useSupport } from "../support/SupportView.jsx";
import { tdtWebsite } from "../../shared/tdt-website.js";

function getMessage(user) {
  switch (user.status) {
    case "BANNED":
      return {
        label: "Suspendido",
        title: "Cuenta suspendida",
        description: "Tu cuenta no puede acceder al juego. Si tienes dudas sobre la suspensión, crea un reporte.",
      };
    case "INACTIVE":
    case "PENDING":
      return {
        label: user.status === "INACTIVE" ? "Inactivo" : "Pendiente",
        title: "Trámite en proceso",
        description: "Tu cuenta está en revisión. Podrás jugar cuando un administrador autorice tu acceso.",
      };
    default:
      return {
        label: user.status ? "Acceso restringido" : "Verificación pendiente",
        title: user.status ? "Tu cuenta no está activa" : "Estamos verificando tu cuenta",
        description: user.status
          ? "Consulta el estado de tu cuenta en tu perfil de Tierra de Todos."
          : "Comprueba tu conexión y consulta de nuevo el estado de tu cuenta.",
      };
  }
}

export default function AccountStatus({ user, loggingOut, onRefresh, onLogout }) {
  const [refreshing, setRefreshing] = useState(false);
  const [message, setMessage] = useState("");
  const [showGallery, setShowGallery] = useState(false);
  const { show: showSupport, unread } = useSupport();
  const banned = user.status === "BANNED";
  const { label, title, description } = getMessage(user);

  async function refresh() {
    setRefreshing(true);
    setMessage("");
    try {
      const profile = await window.launcher.getUser(true);
      onRefresh(profile);
      if (profile && profile.status !== "ACTIVE") setMessage("Tu cuenta todavía no está activa.");
    } catch {
      setMessage("No se pudo consultar el estado. Inténtalo de nuevo.");
    } finally {
      setRefreshing(false);
    }
  }

  return (
    <main className="launcher launcher-shell">
      {showGallery ? (
        <div className="account-captures-view launcher-screen-fade">
          <button type="button" className="quiet-button mb-3" onClick={() => setShowGallery(false)}>Volver al estado de la cuenta</button>
          <Gallery />
        </div>
      ) : <div className="account-status-layout">
        <section key={user.status ?? "checking"} className="account-status-card launcher-screen-fade" aria-labelledby="account-status-title" data-banned={banned}>
          <header className="account-status-heading">
            <span>Estado de la cuenta</span>
            <span className="account-status-badge">{label}</span>
          </header>
          <h1 id="account-status-title">{title}</h1>
          <p className="account-status-user">{user.username}</p>
          <p>{description}</p>
          {banned && (
            <div className="account-status-reason">
              <div><strong>Motivo de la suspensión</strong><p>{user.statusReason || "No se registró un motivo de baneo."}</p></div>
              <img src={cancelledStamp} alt="Credencial cancelada" />
            </div>
          )}
          <div className="account-status-actions">
            <button className="account-status-action account-status-action-primary" type="button" onClick={refresh} disabled={refreshing || loggingOut}>
              {refreshing ? <LoadingSpinner /> : <RotateCw size={15} aria-hidden="true" />}
              {refreshing ? "Consultando…" : "Comprobar estado"}
            </button>
            {banned ? (
              <button className="account-status-action account-status-action-secondary" type="button" onClick={() => showSupport("tickets")}>
                <MessageSquarePlus size={15} aria-hidden="true" /> Crear reporte
                {unread && <span className="ticket-unread-dot" role="img" aria-label="Respuestas sin leer" />}
              </button>
            ) : (
              <a className="account-status-action account-status-action-secondary" href={new URL("/profile", tdtWebsite).href} target="_blank" rel="noreferrer">
                <UserRound size={15} aria-hidden="true" /> Ver mi perfil
              </a>
            )}
            <button className="account-status-action account-status-action-quiet" type="button" onClick={onLogout} disabled={refreshing || loggingOut}>
              <LogOut size={15} aria-hidden="true" />
              {loggingOut ? "Cerrando sesión…" : "Cerrar sesión"}
            </button>
          </div>
          <button type="button" className="account-captures-link" onClick={() => setShowGallery(true)}>Ver mis capturas</button>
          {message && <p className="account-status-feedback" role="status">{message}</p>}
        </section>
      </div>}
      <LauncherFooter />
    </main>
  );
}
