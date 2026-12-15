import { createContext, useContext, useEffect, useEffectEvent, useState } from "react";
import { ArrowLeft } from "lucide-react";

const SupportContext = createContext(null);
export const useSupport = () => useContext(SupportContext);

export default function SupportView({ children }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const [unread, setUnread] = useState(false);

  function close() {
    setOpen(false);
    setError("");
    window.launcher.closeSupport().catch(console.error);
  }

  const openConversation = useEffectEvent(ticketId => { void show("tickets", ticketId); });

  useEffect(() => {
    let requestId = 0;
    async function refreshUnread() {
      const id = ++requestId;
      try {
        const count = await window.launcher?.getUnreadTicketCount?.();
        if (id === requestId) setUnread(count > 0);
      } catch {
        // Conserva el último valor confirmado hasta reconectar.
      }
    }
    const unsubscribeConversation = window.launcher?.onOpenConversation?.(ticketId => openConversation(ticketId));
    const unsubscribeTickets = window.launcher?.onTicketsChanged?.(refreshUnread);
    const unsubscribeUser = window.launcher?.onUserChanged?.(user => {
      if (user) void refreshUnread();
      else {
        requestId++;
        setUnread(false);
        close();
      }
    });
    void refreshUnread();
    window.addEventListener("focus", refreshUnread);
    return () => {
      requestId++;
      window.removeEventListener("focus", refreshUnread);
      unsubscribeConversation?.();
      unsubscribeTickets?.();
      unsubscribeUser?.();
    };
  }, []);

  async function show(page, ticketId) {
    setOpen(true);
    setError("");
    try {
      await window.launcher.openSupport(page, ticketId);
    } catch {
      setError("No se pudo abrir la página de ayuda. Vuelve al launcher e inténtalo de nuevo.");
    }
  }

  return (
    <SupportContext.Provider value={{ show, unread, open }}>
      <div inert={open}>{children}</div>
      {open && (
        <section className="launcher-support" aria-label="Ayuda y soporte">
          <header>
            <button type="button" onClick={close}><ArrowLeft size={17} aria-hidden="true" /> Volver</button>
            <h1>Ayuda y soporte</h1>
          </header>
          {error && <p role="alert">{error}</p>}
        </section>
      )}
    </SupportContext.Provider>
  );
}
