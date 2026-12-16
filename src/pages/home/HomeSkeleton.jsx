export function NewsSkeleton({ label = "Cargando noticia…" }) {
  return (
    <div className="launcher-card" role="status">
      <span className="sr-only">{label}</span>
      <div className="w-full h-[clamp(110px,_16vw,_220px)] object-cover object-center bg-[#303030]
        motion-safe:animate-[skeleton-pulse_1.4s_ease-in-out_infinite_alternate]" aria-hidden="true" />
      <div className="card-content grid gap-2" aria-hidden="true">
        <span className="h-[.85rem] rounded-[4px] bg-[#303030]
          motion-safe:animate-[skeleton-pulse_1.4s_ease-in-out_infinite_alternate] w-1/5" />
        <span className="h-[.85rem] rounded-[4px] bg-[#303030]
          motion-safe:animate-[skeleton-pulse_1.4s_ease-in-out_infinite_alternate] w-2/3" />
        <span className="h-[.85rem] rounded-[4px] bg-[#303030]
          motion-safe:animate-[skeleton-pulse_1.4s_ease-in-out_infinite_alternate] w-5/6" />
      </div>
    </div>
  );
}

