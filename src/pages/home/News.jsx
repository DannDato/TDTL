import { useEffect, useState } from "react";
import { NewsSkeleton } from "./HomeSkeleton.jsx";
import { tdtApiOrigin, tdtWebsite } from "../../shared/tdt-website.js";

const fallbackImage = import.meta.env.BASE_URL + "img/banner2.webp";
const dateFormat = new Intl.DateTimeFormat("es-MX", { dateStyle: "medium", timeZone: "UTC" });

function getFeaturedNews(payload) {
  const items = Array.isArray(payload) ? payload : payload?.news;
  if (!Array.isArray(items)) throw new Error("La API devolvió un formato inesperado.");

  const [featured] = items
    .filter((item) => typeof item?.title === "string" && item.title.trim())
    .map((item) => ({
      ...item,
      timestamp: Date.parse(item.fecha ?? item.createdAt) || 0,
    }))
    .sort((first, second) => second.timestamp - first.timestamp);
  return featured ?? null;
}

function NewsCard({ item }) {
  const image = typeof item.image === "string" && item.image.trim() &&
    URL.canParse(item.image, tdtApiOrigin)
    ? new URL(item.image, tdtApiOrigin)
    : null;
  const imageSource = image && (image.protocol === "https:" || image.origin === tdtApiOrigin)
    ? image.href : fallbackImage;
  const [failedSource, setFailedSource] = useState("");

  return (
    <a className="launcher-card [&_.card-content]:wrap-anywhere [&_img]:w-full [&_img]:h-[clamp(110px,_16vw,_220px)]
      [&_img]:object-cover [&_img]:object-center block [transition:border-color_150ms_ease]
      hover:border-[var(--gold)] focus-visible:border-[var(--gold)]" href={tdtWebsite+`/news`} target="_blank" rel="noreferrer">
      <img
        src={failedSource === imageSource ? fallbackImage : imageSource}
        alt=""
        onError={() => setFailedSource(imageSource)}
      />
      <div className="card-content">
        <div className="flex flex-wrap items-baseline justify-between [gap:0_8px] [&_time]:text-(--muted) [&_time]:text-[.72rem]">
          <p className="mb-1 text-(--gold)! text-[.7rem]! font-bold uppercase">{item.type || "Noticia"}</p>
          {item.timestamp !== 0 && (
            <time dateTime={new Date(item.timestamp).toISOString()}>
              {dateFormat.format(item.timestamp)}
            </time>
          )}
        </div>
        <h2>{item.title}</h2>
        {item.description && <p>{item.description}</p>}
      </div>
    </a>
  );
}

export default function News() {
  const [featured, setFeatured] = useState(undefined);
  const [loadError, setLoadError] = useState(false);
  const [request, setRequest] = useState(0);

  useEffect(() => {
    let active = true;

    async function loadNews() {
      try {
        const payload = await window.launcher.getHomeNews();
        if (active) setFeatured(getFeaturedNews(payload));
      } catch {
        if (active) setLoadError(true);
      }
    }

    loadNews();
    return () => { active = false; };
  }, [request]);

  function retry() {
    setLoadError(false);
    setRequest((previous) => previous + 1);
  }

  if (featured === undefined && !loadError) return <NewsSkeleton />;

  return (
    <section aria-label="Noticias">
      {featured ? <NewsCard key={featured.id} item={featured} /> : (
        <div className="launcher-card card-content h-full">
          <p role="status">
            {loadError ? "No se pudieron cargar las noticias." : "Todavía no hay noticias publicadas."}
          </p>
          {loadError && <button className="quiet-button mt-3" type="button" onClick={retry}>Reintentar</button>}
        </div>
      )}
    </section>
  );
}
