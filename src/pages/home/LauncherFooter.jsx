import { CircleHelp, MessageSquarePlus } from "lucide-react";
import { tdtWebsite } from "../../tdt-website.js";

export default function LauncherFooter() {
  return (
    <footer className="launcher-footer">
      <span className="launcher-footer-brand">Tierra de Todos <span>© {new Date().getFullYear()}</span></span>
      <nav aria-label="Ayuda del launcher">
        <a href={new URL("/tickets", tdtWebsite).href} target="_blank" rel="noreferrer">
          <MessageSquarePlus size={16} aria-hidden="true" /> Crear reporte
        </a>
        <a href={new URL("/faq", tdtWebsite).href} target="_blank" rel="noreferrer">
          <CircleHelp size={16} aria-hidden="true" /> FAQ
        </a>
      </nav>
    </footer>
  );
}
