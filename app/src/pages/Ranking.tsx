import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useAccount } from "wagmi";
import { loadPet, useChainQuery, type PetView } from "../hooks";
import { RowSkeleton, short } from "../components/common";
import { PixelIcon, type PixelIconName } from "../components/PixelIcons";

type SortKey = "overall" | "level" | "stats" | "tournaments" | "battles";

type RankedPet = {
  view: PetView;
  level: number;
  statSum: number;
  trophyCount: number;
  opponentsBeaten: number;
  tournamentPts: number;
  pvpWins: number;
  pveWins: number;
  score: number;
};

const MEDAL_ICONS: readonly PixelIconName[] = ["medal1", "medal2", "medal3"];

function metricFor(r: RankedPet, sort: SortKey): { badge: string; value: string; unit: string; detail: string } {
  const battlePts = r.pvpWins * 80 + r.pveWins * 25;
  switch (sort) {
    case "level":
      return {
        badge: `Lv ${r.level}`,
        value: `Lv ${r.level}`,
        unit: `${Number(r.view.pet.xp)} XP`,
        detail: `Gesamt: ${r.score} Pkt. · ${r.statSum} Stats`,
      };
    case "stats":
      return {
        badge: `${r.statSum} Stats`,
        value: `${r.statSum}`,
        unit: "Attribute",
        detail: `Lv ${r.level} · Gesamt: ${r.score} Pkt.`,
      };
    case "tournaments":
      return {
        badge: `${r.tournamentPts} Turnier-Pkt.`,
        value: `${r.tournamentPts}`,
        unit: "Turnier-Pkt.",
        detail: `${r.trophyCount} Siege${r.opponentsBeaten > 0 ? ` (${r.opponentsBeaten} Gegner)` : ""}`,
      };
    case "battles":
      return {
        badge: `${battlePts} Kampf-Pkt.`,
        value: `${battlePts}`,
        unit: "Kampf-Pkt.",
        detail: `${r.pvpWins} Duelle · ${r.pveWins} Bosse`,
      };
    default:
      return {
        badge: `${r.score} Pkt.`,
        value: `${r.score}`,
        unit: "Gesamt-Pkt.",
        detail: `Turniere: ${r.trophyCount}${r.opponentsBeaten > 0 ? ` (${r.opponentsBeaten} G.)` : ""} · ${r.pvpWins}D / ${r.pveWins}B`,
      };
  }
}

/** Sichtbarer Meilenstein-Titel anhand des Levels */
export function milestoneFor(level: number): { title: string; icon: PixelIconName; cls: string } | null {
  if (level >= 50) return { title: "Legende", icon: "crown", cls: "milestone-lv50" };
  if (level >= 30) return { title: "Meister", icon: "star", cls: "milestone-lv30" };
  if (level >= 15) return { title: "Champion", icon: "bolt", cls: "milestone-lv15" };
  if (level >= 5) return { title: "Abenteurer", icon: "shield", cls: "milestone-lv5" };
  return null;
}

export default function Ranking() {
  const { address } = useAccount();
  const [sort, setSort] = useState<SortKey>("overall");
  const [onlyMine, setOnlyMine] = useState(false);

  const { data: rows, isLoading } = useChainQuery<RankedPet[]>(["globalRanking"], async (pc, c) => {
    const total = Number((await pc.readContract({ ...c.PetNFT, functionName: "totalMinted" })) as bigint);
    const ids = Array.from({ length: total }, (_, i) => BigInt(i + 1));

    // In 20er-Bloecken laden (viem buendelt automatisch per JSON-RPC-Batch)
    const pets: PetView[] = [];
    for (let i = 0; i < ids.length; i += 20) {
      const chunk = await Promise.all(ids.slice(i, i + 20).map((id) => loadPet(pc, c, id)));
      for (const p of chunk) {
        if (p && !p.egg && !p.dead) pets.push(p);
      }
    }

    const out: RankedPet[] = [];
    for (let i = 0; i < pets.length; i += 16) {
      const batch = await Promise.all(
        pets.slice(i, i + 16).map(async (view) => {
          const bal = Number(
            ((await pc
              .readContract({ ...c.Trophy, functionName: "balanceOf", args: [view.account] })
              .catch(() => 0n)) as bigint),
          );
          let tournamentPts = 0;
          let opponentsBeaten = 0;
          if (bal > 0) {
            const tids = await Promise.all(
              Array.from({ length: bal }, (_, k) =>
                pc.readContract({
                  ...c.Trophy,
                  functionName: "tokenOfOwnerByIndex",
                  args: [view.account, BigInt(k)],
                }) as Promise<bigint>,
              ),
            );
            const infos = await Promise.all(
              tids.map(
                (tid) =>
                  pc.readContract({ ...c.Trophy, functionName: "info", args: [tid] }) as Promise<
                    readonly [bigint, `0x${string}`, bigint, number]
                  >,
              ),
            );
            for (const info of infos) {
              const entrants = Number(info[3] ?? 1);
              tournamentPts += 150 + entrants * 50;
              opponentsBeaten += Math.max(0, entrants - 1);
            }
          }

          let pvpWins = 0;
          let pveWins = 0;
          if (c.PetProgression) {
            const [pvp, pve] = await Promise.all([
              pc
                .readContract({ ...c.PetProgression, functionName: "pvpWins", args: [view.id] })
                .catch(() => 0n) as Promise<bigint>,
              pc
                .readContract({ ...c.PetProgression, functionName: "pveWins", args: [view.id] })
                .catch(() => 0n) as Promise<bigint>,
            ]);
            pvpWins = Number(pvp);
            pveWins = Number(pve);
          }

          const level = Number(view.pet.level);
          const statSum = view.pet.stats.reduce((acc, s) => acc + Number(s), 0);
          const score = level * 100 + statSum * 3 + tournamentPts + pvpWins * 80 + pveWins * 25;
          return {
            view,
            level,
            statSum,
            trophyCount: bal,
            opponentsBeaten,
            tournamentPts,
            pvpWins,
            pveWins,
            score,
          };
        }),
      );
      out.push(...batch);
    }
    return out;
  }, true, { staleTime: 90_000, persistKey: "globalRanking", persistMaxAgeMs: 30 * 60_000 });

  const sorted = useMemo(() => {
    if (!rows) return [];
    const list = [...rows].sort((a, b) => {
      switch (sort) {
        case "level":
          return b.level - a.level || Number(b.view.pet.xp) - Number(a.view.pet.xp) || b.score - a.score;
        case "stats":
          return b.statSum - a.statSum || b.score - a.score;
        case "tournaments":
          return b.tournamentPts - a.tournamentPts || b.trophyCount - a.trophyCount || b.score - a.score;
        case "battles":
          return b.pvpWins * 80 + b.pveWins * 25 - (a.pvpWins * 80 + a.pveWins * 25) || b.score - a.score;
        default:
          return b.score - a.score || b.level - a.level;
      }
    });
    return list;
  }, [rows, sort]);

  const visible = useMemo(() => {
    if (!onlyMine || !address) return sorted.map((r, i) => ({ ...r, rank: i + 1 }));
    const me = address.toLowerCase();
    return sorted.map((r, i) => ({ ...r, rank: i + 1 })).filter((r) => r.view.owner.toLowerCase() === me);
  }, [sorted, onlyMine, address]);

  const top3 = !onlyMine ? visible.slice(0, 3) : [];

  return (
    <div className="stack">
      <section className="card hero">
        <div className="row between wrap">
          <div>
            <h2 style={{ margin: 0 }} className="row">
              <PixelIcon name="trophy" size={22} /> Globales Pet-Ranking
            </h2>
            <p className="small muted mb-0">
              Die stärksten Pets auf der Blockchain – bewertet nach Level, Attributen, Turniersiegen (inkl. Gegnerzahl),
              1v1-Duellen und Boss-Kämpfen.
            </p>
          </div>
          {address && (
            <button
              type="button"
              className={`btn small ${onlyMine ? "primary" : "ghost"}`}
              onClick={() => setOnlyMine((v) => !v)}
            >
              {onlyMine ? "✓ Nur meine Pets" : "Nur meine Pets"}
            </button>
          )}
        </div>

        <div className="row wrap mt-2" style={{ gap: 8 }}>
          {(
            [
              ["overall", "trophy", "Gesamt"],
              ["level", "star", "Level"],
              ["stats", "bolt", "Attribute"],
              ["tournaments", "crown", "Turniere"],
              ["battles", "sword", "Duelle & Bosse"],
            ] as readonly [SortKey, PixelIconName, string][]
          ).map(([id, icon, label]) => (
            <button
              key={id}
              type="button"
              className={`chip ${sort === id ? "active" : ""}`}
              onClick={() => setSort(id)}
            >
              <PixelIcon name={icon} size={14} /> {label}
            </button>
          ))}
        </div>

        <details className="tech-box">
          <summary>Wie werden die Ranking-Punkte berechnet?</summary>
          <ul className="xs muted" style={{ paddingLeft: 18, margin: "6px 0 0" }}>
            <li>
              <strong>Level:</strong> <code>Level × 100</code> Punkte
            </li>
            <li>
              <strong>Attribute (STR + AGI + INT + VIT):</strong> <code>Summe × 3</code> Punkte
            </li>
            <li>
              <strong>Arena-Turniersiege:</strong> je Trophäe <code>150 + Teilnehmerzahl × 50</code> Punkte (ein Sieg
              gegen 10 Gegner bringt 650 Punkte, gegen 2 Gegner 250 Punkte!)
            </li>
            <li>
              <strong>1v1-Skill-Duelle:</strong> <code>Siege × 80</code> Punkte
            </li>
            <li>
              <strong>PvE-Boss-Kämpfe:</strong> <code>Siege × 25</code> Punkte
            </li>
          </ul>
        </details>
      </section>

      {isLoading ? (
        <section className="card">
          <p className="muted xs mb-2">Lade alle Pets &amp; Trophäen von der Blockchain…</p>
          <RowSkeleton count={6} />
        </section>
      ) : visible.length === 0 ? (
        <section className="card">
          <p className="muted small mb-0">Noch keine aktiven Pets gefunden.</p>
        </section>
      ) : (
        <>
          {top3.length > 0 && (
            <section className="ranking-podium">
              {top3.map((r, idx) => {
                const mine = !!address && r.view.owner.toLowerCase() === address.toLowerCase();
                const ms = milestoneFor(r.level);
                const met = metricFor(r, sort);
                return (
                  <Link
                    key={r.view.id.toString()}
                    to={`/pet/${r.view.id}`}
                    className={`card ranking-podium-card rank-${idx + 1} ${mine ? "mine" : ""} ${ms?.cls ?? ""}`}
                  >
                    <div className="row between">
                      <PixelIcon name={MEDAL_ICONS[idx]} size={24} />
                      <span className="badge gold">{met.badge}</span>
                    </div>
                    <div className="ranking-podium-art">
                      <img src={r.view.image} alt={r.view.name} className="pixel" />
                    </div>
                    <strong className="nft-name">{r.view.name}</strong>
                    <div className="xs muted">
                      Lv {r.level} · {r.statSum} Stats · {String(r.view.attrs.Seltenheit)}
                    </div>
                    {ms && (
                      <span className="badge cyan row">
                        <PixelIcon name={ms.icon} size={12} /> {ms.title}
                      </span>
                    )}
                    <div className="xs muted">{met.detail}</div>
                    <div className={`podium-step step-${idx + 1} pixel-font`}>#{idx + 1}</div>
                  </Link>
                );
              })}
            </section>
          )}

          <section className="card">
            <div className="ranking-list">
              {visible.map((r) => {
                const mine = !!address && r.view.owner.toLowerCase() === address.toLowerCase();
                const ms = milestoneFor(r.level);
                const met = metricFor(r, sort);
                return (
                  <Link
                    key={r.view.id.toString()}
                    to={`/pet/${r.view.id}`}
                    className={`ranking-row ${mine ? "mine" : ""}`}
                  >
                    <span className="ranking-pos pixel-font">
                      {r.rank <= 3 ? <PixelIcon name={MEDAL_ICONS[r.rank - 1]} size={20} /> : `#${r.rank}`}
                    </span>
                    <img src={r.view.image} alt={r.view.name} className="ranking-avatar pixel" />
                    <div className="grow" style={{ minWidth: 0 }}>
                      <div className="row wrap" style={{ gap: 6 }}>
                        <strong className="nft-name">{r.view.name}</strong>
                        <span className={`lv tier-${String(r.view.attrs.Seltenheit ?? "Common").toLowerCase()}`}>
                          Lv {r.level}
                        </span>
                        {ms && (
                          <span title={`Meilenstein: ${ms.title}`}>
                            <PixelIcon name={ms.icon} size={14} />
                          </span>
                        )}
                        {mine && <span className="badge ok">Deins</span>}
                      </div>
                      <div className="xs muted">
                        {String(r.view.attrs.Spezies)} · Stats {r.statSum} · Turniere {r.trophyCount}
                        {r.opponentsBeaten > 0 ? ` (${r.opponentsBeaten} Gegner)` : ""} · PvP {r.pvpWins} · Bosse{" "}
                        {r.pveWins} · {short(r.view.owner)}
                      </div>
                    </div>
                    <div style={{ textAlign: "right" }}>
                      <strong className="pixel-font small" style={{ color: "var(--accent)" }}>
                        {met.value}
                      </strong>
                      <div className="xs muted">{met.unit}</div>
                      {address && !mine && (
                        <Link
                          to={`/duelle?tab=duel&target=${r.view.owner}&targetName=${encodeURIComponent(r.view.name)}`}
                          className="btn ghost small"
                          style={{ marginTop: 4, padding: "2px 8px", fontSize: "0.72rem" }}
                          onClick={(e) => e.stopPropagation()}
                          title={`${r.view.name} direkt zum 1v1-Duell herausfordern`}
                        >
                          Duell
                        </Link>
                      )}
                    </div>
                  </Link>
                );
              })}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
