import { useState } from "react";
import { LoadingStatus } from "../../elements/LoadingSpinner.jsx";
import GamePreferencesFields from "./GamePreferencesFields.jsx";

export default function GameSetup({ preferences, onComplete }) {
  const [draft, setDraft] = useState(preferences);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function submit(event) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      const saved = await window.launcher.setPreferences({ ...draft, setupCompleted: true });
      onComplete(saved);
    } catch (failure) {
      setError(failure.message?.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, "") || "No se pudieron guardar tus ajustes.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="launcher-session-check launcher-screen-fade px-4 py-8">
      <section className="launcher-card w-full max-w-xl rounded-2xl p-6 sm:p-8" aria-labelledby="game-setup-title">
        <h1 id="game-setup-title" className="text-2xl font-bold text-white">Configura Minecraft</h1>
        <p className="mt-2 mb-4 text-sm text-neutral-400">Elige cómo quieres jugar. Puedes cambiar estos ajustes en cualquier momento desde TDT.</p>
        <form onSubmit={submit} aria-busy={saving}>
          <GamePreferencesFields preferences={draft} disabled={saving}
            onChange={changes => setDraft(current => ({ ...current, ...changes }))} />
          {error && <p className="mt-3 text-sm text-red-300" role="alert">{error}</p>}
          <button type="submit" className="mt-6 flex w-full items-center justify-center rounded-xl bg-[#386bb4] px-6 py-3 font-medium text-white shadow-md transition duration-300 enabled:cursor-pointer enabled:hover:bg-[#2f5e9f] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#85b3ee] disabled:opacity-55" disabled={saving}>
            {saving ? <LoadingStatus>Guardando ajustes…</LoadingStatus> : "Guardar y continuar"}
          </button>
        </form>
      </section>
    </main>
  );
}
