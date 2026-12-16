import { LoadingStatus } from "../../elements/LoadingSpinner.jsx";
import { useEffect, useRef, useState } from "react";
import { graphicsModes, graphicsRecommendation, graphicsVendorNames } from "../../shared/graphics-modes.js";
import Switch from "../../elements/Switch.jsx";
import { defaultLauncherPreferences, gameDisplayModes } from "../../shared/launcher-preferences.js";

const windowActions = [
  ["minimize", "Minimizar al abrir Minecraft"],
  ["close", "Cerrar al abrir Minecraft"],
];

export default function LauncherPreferences({ gameActive, lifecycleDisabled }) {
  const [preferences, setPreferences] = useState(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const pending = useRef(false);
  const [lifecycleAction, setLifecycleAction] = useState(null);
  const [lifecycleError, setLifecycleError] = useState("");

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const value = await window.launcher.getPreferences();
        if (active) setPreferences(value);
      } catch {
        if (active) setError("No se pudieron leer los ajustes del launcher.");
      }
    }
    load();
    return () => { active = false; };
  }, [attempt]);

  async function save(changes) {
    if (pending.current || gameActive || !preferences) return;
    pending.current = true;
    setSaving(true);
    setError("");
    try {
      setPreferences(await window.launcher.setPreferences({ ...preferences, ...changes }));
    } catch (failure) {
      setError(failure.message?.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, "") || "No se pudieron guardar los ajustes. Vuelve a intentarlo.");
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }

  async function changeLauncher(action) {
    if (lifecycleAction || lifecycleDisabled || saving || gameActive) return;
    setLifecycleAction(action);
    setLifecycleError("");
    try {
      await window.launcher[action]();
    } catch (failure) {
      setLifecycleError(failure.message?.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, "") || "No se pudo completar la acción en TDT.");
      setLifecycleAction(null);
    }
  }

  if (!preferences) {
    return (
      <section className="settings-section">
        <h2>Ajustes del launcher</h2>
        {error ? <>
          <p className="settings-error" role="alert">{error}</p>
          <button className="quiet-button" type="button" onClick={() => {
            setError("");
            setAttempt(current => current + 1);
          }}>Reintentar</button>
        </> : <LoadingStatus>Cargando ajustes…</LoadingStatus>}
      </section>
    );
  }

  const disabled = saving || gameActive;
  const canRestore = Object.keys(defaultLauncherPreferences).some(key => preferences[key] !== defaultLauncherPreferences[key]);
  return (
    <div className="settings-preferences">
      <section className="settings-section settings-graphics" aria-labelledby="graphics-preferences-title">
        <h2 id="graphics-preferences-title">Gráficos</h2>
        <label className="settings-control-row settings-display">
          <span>Variante gráfica de Calidad</span>
          <select className="tdt-select" value={preferences.graphicsMode ?? "auto"} disabled={disabled} aria-describedby="graphics-recommendation graphics-help"
            onChange={event => save({ graphicsMode: event.target.value })}>
            {Object.entries(graphicsModes).map(([value, label]) => (
              <option key={value} value={value}>
                {label}{value === "auto" && preferences.detectedGraphics ? " (" + graphicsVendorNames[preferences.detectedGraphics] + ")" : ""}
              </option>
            ))}
          </select>
        </label>
        <p id="graphics-recommendation" className="settings-graphics-note" role="status">
          {graphicsRecommendation(preferences)}
        </p>
        <p id="graphics-help" className="settings-graphics-note">
          Deja Automática para que TDT elija los shaders y ajustes visuales de Calidad según tu gráfica.
          Si tu PC tiene dos gráficas o ves errores visuales, elige AMD o NVIDIA según la que use Minecraft.
          Con General usas los ajustes base de Calidad.
        </p>
      </section>
      <div className="settings-preference-grid">
        <section className="settings-section" aria-labelledby="launcher-preferences-title">
          <h2 id="launcher-preferences-title">Launcher</h2>
          {windowActions.map(([action, label]) => (
            <div key={action} className="settings-control-row">
              <span>{label}</span>
              <Switch label={label} checked={preferences.launcherAction === action} disabled={disabled}
                onChange={checked => save({ launcherAction: checked ? action : "keep" })} />
            </div>
          ))}
          {preferences.launcherAction !== "keep" && (
            <div className="settings-control-row">
              <span>Volver al launcher al cerrar Minecraft</span>
              <Switch label="Volver al launcher al cerrar Minecraft" checked={preferences.restoreLauncher}
                disabled={disabled} onChange={restoreLauncher => save({ restoreLauncher })} />
            </div>
          )}
          <div className="settings-launcher-actions">
            <button className="quiet-button" type="button" disabled={disabled || lifecycleDisabled || Boolean(lifecycleAction)}
              onClick={() => changeLauncher("restartLauncher")}>Reiniciar TDT</button>
            {!gameActive && (
              <button className="quiet-button" type="button" disabled={disabled || lifecycleDisabled || Boolean(lifecycleAction)}
                onClick={() => changeLauncher("closeLauncher")}>Cerrar TDT</button>
            )}
          </div>
          {lifecycleError && <p role="alert" className="settings-error">{lifecycleError}</p>}
        </section>
        <section className="settings-section" aria-labelledby="game-preferences-title">
          <h2 id="game-preferences-title">Minecraft</h2>
          <label className="settings-control-row settings-display">
            <span>Modo de pantalla al iniciar</span>
            <select className="tdt-select" value={preferences.displayMode} disabled={disabled}
              onChange={event => save({ displayMode: event.target.value })}>
              {Object.entries(gameDisplayModes).map(([value, { label }]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </label>
          <label className="settings-control-row settings-display">
            <span>Memoria RAM para Minecraft</span>
            <select className="tdt-select" value={preferences.memoryGiB ?? ""} disabled={disabled}
              onChange={event => save({ memoryGiB: event.target.value ? Number(event.target.value) : null })}>
              <option value="">Automática</option>
              {Array.from({ length: Math.max(0, (preferences.maxMemoryGiB ?? 0) - 1) }, (_, index) => index + 2)
                .map(size => <option key={size} value={size}>{size} GB</option>)}
            </select>
          </label>
        </section>
      </div>
      <div className="settings-preference-footer">
        {gameActive ? <p role="status">Cierra Minecraft para cambiar los ajustes.</p>
          : saving && <p role="status">Guardando ajustes…</p>}
        {error && <p className="settings-error" role="alert">{error}</p>}
        <button className="quiet-button" type="button" disabled={disabled || !canRestore}
          onClick={() => save(defaultLauncherPreferences)}>Restablecer ajustes</button>
      </div>
    </div>
  );
}
