import { CircleHelp, MessageSquarePlus } from "lucide-react";
import { useSupport } from "../support/SupportView.jsx";

const footerLink = "inline-flex items-center gap-1.5 rounded-[7px] px-2 py-[5px] transition-colors duration-200 hover:bg-white/5 hover:text-white focus-visible:bg-white/5 focus-visible:text-white";

export default function LauncherFooter() {
  const { show: showSupport, unread } = useSupport();
  return (
    <footer className="mt-auto flex flex-wrap items-center justify-between gap-x-5 gap-y-2 border-t border-(--line) pt-3 pb-0.5 text-(--muted) text-[.8rem]">
      <span className="font-[650]">TDT <span className="ms-1.5 font-normal">© {new Date().getFullYear()}</span></span>
      <nav className="flex flex-wrap gap-1" aria-label="Ayuda del launcher">
        <button className={footerLink} type="button" onClick={() => showSupport("tickets")}>
          <MessageSquarePlus size={16} aria-hidden="true" /> Crear reporte
          {unread && <span className="size-[7px] shrink-0 rounded-full bg-green-400" role="img" aria-label="Respuestas sin leer" />}
        </button>
        <button className={footerLink} type="button" onClick={() => showSupport("faq")}>
          <CircleHelp size={16} aria-hidden="true" /> FAQ
        </button>
      </nav>
    </footer>
  );
}
