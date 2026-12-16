import { LoadingStatus } from "../../elements/LoadingSpinner.jsx";
import { useEffect, useState } from "react";
import { publicTdtImageUrl } from "../../shared/tdt-website.js";

function Medal({ source, color }) {
  const [failed, setFailed] = useState(false);
  const url = !failed && publicTdtImageUrl(source);

  return (
    <span className="progress-medal" aria-hidden="true" style={/^#[\da-f]{6}$/i.test(color ?? "") ? { color } : undefined}>
      {url ? <img src={url} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} /> : "✦"}
    </span>
  );
}

function Achievements({ items }) {
  return (
    <section className="launcher-card card-content">
      <h2>Logros</h2>
      {items.length === 0 && <p>Todavía no hay logros disponibles.</p>}
      {items.length > 0 && <ul className="progress-achievements">
        {items.map(item => {
          const goal = Math.max(Number(item.goal) || 1, 1);
          const progress = item.isReached ? goal : Math.max(0, Math.min(Number(item.progress) || 0, goal));
          const secret = item.isSecret && !item.isReached;

          return (
            <li key={item.id} className="progress-achievement">
              <Medal key={item.icon} source={secret ? null : item.icon} />
              <div className="progress-item-text">
                <h3>{item.name}</h3>
                <p>{item.description}</p>
                {!secret && item.prizeEmblem?.name && <p className="progress-item-meta">Premio: {item.prizeEmblem.name}</p>}
                {item.isReached && <span className="progress-achieved">Completado</span>}
              </div>
              <div className="progress-achievement-meter">
                <progress className="accent-green-400" aria-label={`Progreso de ${item.name}`} max={goal} value={progress} />
                <span>{progress} / {goal}</span>
              </div>
            </li>
          );
        })}
      </ul>}
    </section>
  );
}

export default function Progress() {
  const [data, setData] = useState(null);
  const [request, setRequest] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const result = await window.launcher.getProgress();
        if (active) setData(result);
      } catch {
        if (active) setData(null);
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => { active = false; };
  }, [request]);

  const summary = data?.stats?.summary;
  const failed = !loading && (!summary || !data?.achievements);

  return (
    <section className="progress-page" aria-label="Progreso y emblemas" aria-busy={loading}>
      {loading && <LoadingStatus className="session-status">Cargando tu progreso…</LoadingStatus>}
      {failed && <div className="progress-heading">
        <p role="alert" className="progress-error">No se pudieron cargar todos los datos de progreso.</p>
        <button className="quiet-button" type="button" onClick={() => {
          setLoading(true);
          setRequest(value => value + 1);
        }}>Reintentar</button>
      </div>}
      {summary && <dl className="launcher-card progress-summary">
        <div><dt>Logros obtenidos</dt><dd>{summary.achievedAchievements} / {summary.totalAchievements}</dd></div>
        <div><dt>Emblemas obtenidos</dt><dd>{summary.emblemsAchieved}</dd></div>
        <div><dt>Progreso de logros</dt><dd>{summary.achievementCompletion}%</dd></div>
      </dl>}
      {data?.achievements && <Achievements items={data.achievements.achievements ?? []} />}
    </section>
  );
}
