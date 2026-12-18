import { useEffect, useState } from "react";
import { gameDisplayModes, gameKeySets, gameLanguages } from "../../shared/launcher-preferences.js";

export default function GamePreferencesFields({ preferences, onChange, disabled = false, deferVolume = false }) {
  const [volume, setVolume] = useState(preferences.musicVolume);

  useEffect(() => {
    if (!disabled) setVolume(preferences.musicVolume);
  }, [preferences.musicVolume, disabled]);

  function commitVolume(event) {
    const value = Number(event.currentTarget.value);
    if (deferVolume && value !== preferences.musicVolume) onChange({ musicVolume: value });
  }

  return (
    <>
      <label className="settings-control-row settings-display">
        <span>Modo de pantalla</span>
        <select className="tdt-select" value={preferences.displayMode} disabled={disabled}
          onChange={event => onChange({ displayMode: event.target.value })}>
          {Object.entries(gameDisplayModes).map(([value, { label }]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </select>
      </label>
      <label className="settings-control-row settings-display">
        <span>Idioma del juego</span>
        <select className="tdt-select" value={preferences.language} disabled={disabled}
          onChange={event => onChange({ language: event.target.value })}>
          {Object.entries(gameLanguages).map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </select>
      </label>
      <label className="settings-control-row settings-display">
        <span>Volumen de música</span>
        <span className="flex min-w-0 items-center gap-2.5">
          <input className="w-full min-w-0 cursor-pointer accent-[#386bb4] disabled:cursor-not-allowed disabled:opacity-50"
            type="range" min={0} max={100} step={1} value={volume} disabled={disabled} aria-valuetext={volume + "%"}
            onChange={event => {
              const value = Number(event.target.value);
              setVolume(value);
              if (!deferVolume) onChange({ musicVolume: value });
            }}
            onPointerUp={commitVolume} onPointerCancel={commitVolume} onKeyUp={commitVolume} onBlur={commitVolume} />
          <span className="w-10 shrink-0 text-right text-xs tabular-nums text-neutral-400">{volume}%</span>
        </span>
      </label>
      <label className="settings-control-row settings-display">
        <span>Configuración de teclas</span>
        <select className="tdt-select" value={preferences.keySet} disabled={disabled}
          onChange={event => onChange({ keySet: event.target.value })}>
          {Object.entries(gameKeySets).map(([value, { label }]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </select>
        <span className="col-start-2 -mt-1 grid gap-1 text-xs text-neutral-400" aria-live="polite">
          <span>Correr: <kbd className="font-semibold text-neutral-200">{preferences.keySet === "alternate" ? "Shift" : "Ctrl"}</kbd></span>
          <span>Agacharse: <kbd className="font-semibold text-neutral-200">{preferences.keySet === "alternate" ? "Ctrl" : "Shift"}</kbd></span>
        </span>
      </label>
    </>
  );
}
