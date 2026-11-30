import { useState } from "react";
import { useQuery } from "@tanstack/react-query";

type Manifest = { title: string; items: { label: string; file: string }[] }[];

export default function Galerie() {
  const [filter, setFilter] = useState<string>("all");
  const { data } = useQuery({
    queryKey: ["galerie-manifest"],
    queryFn: async () => (await fetch("/gallery/manifest.json")).json() as Promise<Manifest>,
    staleTime: Infinity,
  });

  const sections = data ? (filter === "all" ? data : data.filter((s) => s.title === filter)) : [];

  return (
    <>
      <h2>🖼️ Pet-Galerie</h2>
      <p className="muted small">
        Entdecke alle möglichen Tierarten, seltenen Fusions-Mischlinge, Entwicklungsstufen und Accessoires!
      </p>

      {data && (
        <div className="row wrap" style={{ marginBottom: 16 }}>
          <button className={`chip small ${filter === "all" ? "active" : ""}`} onClick={() => setFilter("all")}>
            ✨ Alle
          </button>
          {data.map((s) => (
            <button
              key={s.title}
              className={`chip small ${filter === s.title ? "active" : ""}`}
              onClick={() => setFilter(s.title)}
            >
              {s.title} ({s.items.length})
            </button>
          ))}
        </div>
      )}

      {sections.map(({ title, items }) => (
        <section key={title} style={{ marginBottom: 20 }}>
          <h3>{title}</h3>
          <div className="gal3d">
            {items.map((it) => (
              <figure key={it.label}>
                <img className="pixel" src={`/gallery/${it.file}`} alt={it.label} loading="lazy" />
                <figcaption>{it.label}</figcaption>
              </figure>
            ))}
          </div>
        </section>
      ))}
    </>
  );
}
