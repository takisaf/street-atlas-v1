import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getLenses, getPlace, getPlaces } from "@/lib/places";
import { clusterFor } from "@/lib/fabric-server";
import { policyFor } from "@/lib/policy-server";
import { keyDef, cityName, type Lens, type Lenses } from "@/lib/taxonomy";
import type { Grade, Place } from "@/lib/types";
import { citySlug } from "@/lib/lists";
import Proportions from "@/components/Proportions";
import { fieldLabel, GRADE_HELP, resultLine, sortFacts, span, streetUrl, toJsonLd, verifiedDate, LICENSE } from "@/lib/record";

export const revalidate = 3600;
export const dynamicParams = true;

type Props = { params: Promise<{ id: string }> };

export async function generateStaticParams() {
  return (await getPlaces()).map((p) => ({ id: p.id }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const p = await getPlace((await params).id);
  if (!p) return {};
  return {
    title: `${p.place}, ${cityName(p.city)}`,
    description: p.hook ?? p.records.at(-1)?.result,
    openGraph: p.photo ? { images: [p.photo.url] } : undefined,
    alternates: { canonical: streetUrl(p), types: { "text/markdown": `${streetUrl(p)}.md` } },
  };
}

function Chip({ p, lens, lenses }: { p: Place; lens: Lens; lenses: Lenses }) {
  const d = keyDef(lens, (p as Record<string, any>)[lens], lenses);
  return <span className="chip"><i style={{ "--c": d.color } as React.CSSProperties} />{d.label}</span>;
}

function GradeTag({ g }: { g: Grade }) {
  return <span className={`grade grade-${g.toLowerCase().replace(/\s+/g, "-")}`} title={GRADE_HELP[g]}>{g}</span>;
}

function locatorUrl(p: Place, lenses: Lenses) {
  const token = process.env.NEXT_PUBLIC_MAPBOX_TOKEN;
  if (!token || p.lat == null || p.lon == null) return null;
  const color = keyDef("family", p.family, lenses).color.slice(1);
  return `https://api.mapbox.com/styles/v1/mapbox/light-v11/static/pin-l+${color}(${p.lon},${p.lat})/${p.lon},${p.lat},13.5,0/640x400@2x?access_token=${token}`;
}

export default async function StreetPage({ params }: Props) {
  const { id } = await params;
  const p = await getPlace(id);
  if (!p) notFound();

  const [all, lenses] = await Promise.all([getPlaces(), getLenses()]);
  const city = cityName(p.city);
  const sameCity = all.filter((q) => q.id !== p.id && cityName(q.city) === city);
  const sameLayer = all.filter((q) => q.id !== p.id && q.family === p.family && cityName(q.city) !== city).slice(0, 6);
  const cluster = clusterFor(p, all);
  const policy = policyFor(p);
  const loc = locatorUrl(p, lenses);
  const host = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return u; } };

  const Item = ({ q }: { q: Place }) => {
    const d = keyDef("family", q.family, lenses);
    return (
      <li><a href={`/street/${q.id}`}><i className="dot fill" style={{ "--c": d.color } as React.CSSProperties} /><span>{q.place}</span><span className="s">{cityName(q.city)}</span></a></li>
    );
  };

  return (
    <main>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(toJsonLd(p, lenses)).replace(/</g, "\\u003c") }} />
      <figure className="hero" style={{ margin: 0 }}>
        {p.photo ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={p.photo.url} alt={`${p.place}, ${p.city}`} />
            <figcaption>Photo: {p.photo.credit || host(p.photo.source)} · <a href={p.photo.source} target="_blank" rel="noopener">source</a></figcaption>
          </>
        ) : (
          <div className="pending">Photo pending. This page will not appear on the live site until a photo is added in Drive and published.</div>
        )}
      </figure>

      <section className="sheethead">
        <div>
          <div className="crumb"><a href="/">Atlas</a><span>/</span><span>{p.country}</span><span>/</span><a href={`/cities/${citySlug(p.city)}`}>{p.city}</a><span>/</span><a href={`/layers/${p.family}`}>{keyDef("family", p.family, lenses).label}</a></div>
          <h1>{p.place}</h1>
          <div className="chips"><Chip p={p} lens="family" lenses={lenses} /><Chip p={p} lens="status" lenses={lenses} /><Chip p={p} lens="evidence" lenses={lenses} /></div>
          {policy.length > 0 && (
            <div className="policy" aria-label="Policy context">
              <span className="policy-h">Policy context</span>
              {policy.map((r) => (
                <a key={r.label} className={`ptag ptag-${r.type}`} href={r.source_url || undefined} target="_blank" rel="noopener" title={[r.detail, r.status, r.source].filter(Boolean).join(" · ")}>
                  {r.label}{r.status && r.status !== "in force" ? ` (${r.status})` : ""}
                </a>
              ))}
            </div>
          )}
          <div className="facts">
            <div><b>City</b><span>{p.city}</span></div>
            <div><b>Scope</b><span>{p.scope}</span></div>
            <div><b>Who it serves</b><span>{p.records[0]?.serves}</span></div>
            <div><b>Records</b><span>{p.records.length}</span></div>
            {p.statusAsOf && <div><b>Status as of</b><span>{p.statusAsOf}</span></div>}
            {cluster && <div><b>Cluster</b><span>{cluster.name}</span></div>}
          </div>
        </div>
        {loc ? (
          // eslint-disable-next-line @next/next/no-img-element
          <div className="loc"><img src={loc} alt={`Map of ${p.place}`} /></div>
        ) : (
          <div className="loc pending">{p.lat == null ? "Multi-city study, no single pin" : "Add a Mapbox token to show the locator map"}</div>
        )}
      </section>

      <section className="body">
        <div>
          {p.hook && <p className="lede">{p.hook}</p>}

          <Proportions p={p} />

          {(p.results?.length ?? 0) > 0 && (
            <section className="results" aria-labelledby="results-h">
              <h2 id="results-h">Results</h2>
              <div className="tablewrap">
                <table className="data">
                  <thead><tr><th>What was measured</th><th>Result</th><th>Period</th><th>Grade</th></tr></thead>
                  <tbody>
                    {p.results!.map((r, i) => (
                      <tr key={i}>
                        <td>{r.metric}{r.measuredBy && <div className="sub">{[r.measuredBy, r.method].filter(Boolean).join("\u00a0·\u00a0")}</div>}</td>
                        <td className="num">{resultLine(r)}{r.notes && <div className="sub">{r.notes}</div>}</td>
                        <td className="sub">{r.period}</td>
                        <td><GradeTag g={r.grade} />{r.source && <div><a className="src" href={r.source} target="_blank" rel="noopener">{host(r.source)}</a></div>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {(p.facts?.length ?? 0) > 0 && (
            <section className="facts-sheet" aria-labelledby="facts-h">
              <h2 id="facts-h">Street facts</h2>
              <div className="tablewrap">
                <table className="data">
                  <tbody>
                    {sortFacts(p.facts!).map((f, i) => (
                      <tr key={i}>
                        <th scope="row">{fieldLabel(f.field)}</th>
                        <td>{f.grade === "Not found" ? <span className="sub">Not found</span> : span(f.before, f.after, f.unit)}{f.notes && <div className="sub">{f.notes}</div>}</td>
                        <td><GradeTag g={f.grade} />{f.source && <div><a className="src" href={f.source} target="_blank" rel="noopener">{host(f.source)}</a></div>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {((p.results?.length ?? 0) > 0 || (p.facts?.length ?? 0) > 0) && (
            <p className="sub gradenote">
              Grades: {(Object.keys(GRADE_HELP) as Grade[]).map((g, i) => <span key={g}>{i ? " · " : ""}<b>{g}</b> {GRADE_HELP[g].charAt(0).toLowerCase() + GRADE_HELP[g].slice(1)}</span>)}.
              {verifiedDate(p) && <> Last verified {verifiedDate(p)}.</>} <a href={`/street/${p.id}.md`}>Plain text version</a>.
            </p>
          )}

          <h2>Street record</h2>
          {[...p.records].reverse().map((r, i) => (
            <article className="rec" key={i}>
              <time>{r.date}</time>
              <div>
                <div className="meta">{r.type}</div>
                <p className="res">{r.result}</p>
                <a className="open" href={r.link} target="_blank" rel="noopener">Source: {host(r.link)}</a>
              </div>
            </article>
          ))}
          <p style={{ marginTop: 28 }}><a className="open" href="/">← Back to the atlas</a></p>
        </div>
        <div className="related">
          {cluster && (
            <>
              <h2>In the same cluster</h2>
              <p className="note">{cluster.name} · {cluster.area_km2} km² · working name, bounded by rail, water and open land</p>
              {cluster.neighbours.length > 0 ? <ul>{cluster.neighbours.map((q) => <Item key={q.id} q={q} />)}</ul> : <p className="note">No other atlas streets here yet.</p>}
            </>
          )}
          {sameCity.length > 0 && (<><h2>More in {city}</h2><ul>{sameCity.map((q) => <Item key={q.id} q={q} />)}</ul></>)}
          {sameLayer.length > 0 && (<><h2>Same layer elsewhere</h2><ul>{sameLayer.map((q) => <Item key={q.id} q={q} />)}</ul></>)}
        </div>
      </section>
    </main>
  );
}
