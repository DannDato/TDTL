import { CircleHelp, MessageSquarePlus } from "lucide-react";
import { useSupport } from "../../SupportView.jsx";

export default function LauncherFooter() {
  const { show: showSupport, unread } = useSupport();
  return (
    <footer className="launcher-footer">
      <span className="launcher-footer-brand">TDT <span>© {new Date().getFullYear()}</span></span>
      <nav aria-label="Ayuda del launcher">
        <button type="button" onClick={() => showSupport("tickets")}>
          <MessageSquarePlus size={16} aria-hidden="true" /> Crear reporte
          {unread && <span className="ticket-unread-dot" role="img" aria-label="Respuestas sin leer" />}
        </button>
        <button type="button" onClick={() => showSupport("faq")}>
          <CircleHelp size={16} aria-hidden="true" /> FAQ
        </button>
      </nav>
    </footer>
  );
}
