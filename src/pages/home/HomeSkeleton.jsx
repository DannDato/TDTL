export function NewsSkeleton({ label = "Cargando noticia…" }) {
  return (
    <div className="launcher-card" role="status">
      <span className="sr-only">{label}</span>
      <div className="skeleton-media" aria-hidden="true" />
      <div className="card-content skeleton-lines" aria-hidden="true">
        <span className="skeleton-line w-1/5" />
        <span className="skeleton-line w-2/3" />
        <span className="skeleton-line w-5/6" />
      </div>
    </div>
  );
}

