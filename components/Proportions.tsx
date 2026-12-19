import type { Grade } from "@/lib/types";
import { bandValue, GROUPS, headline, pct, proportions, sectionSources, stripTotal, type Proportions as P, type Strip } from "@/lib/section";
import { GRADE_HELP } from "@/lib/record";
import type { Place } from "@/lib/types";

function GradeTag({ g }: { g: Grade }) {
  return <span className={`grade grade-${g.toLowerCase().replace(/\s+/g, "-")}`} title={GRADE_HELP[g]}>{g}</span>;
}

const host = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return u; } };

function StripRow({ s, pr }: { s: Strip; pr: P }) {
  const share = (v: number) => (pr.isArea ? v / s.total : v / pr.scale);
  const title = s.stage === "before" ? "Before" : "After";
  return (
    <div className="xs-row">
      <div className="xs-cap"><b>{title}</b><span>{stripTotal(s)}{pr.isArea ? " of street area" : " across"}</span></div>
      <div className="xs-bar" role="img" aria-label={`${title}: ${s.bands.map((b) => `${b.label} ${bandValue(b.value, s)}`).join(", ")}`}>
        {s.bands.map((b, i) => (
          <div
            key={i}
            className={`xs-band xs-${b.group}${b.row.checked ? "" : " xs-draft"}`}
            style={{ flexBasis: `${share(b.value) * 100}%`, "--c": GROUPS[b.group].color } as React.CSSProperties}
            title={`${b.label}: ${pr.isArea ? `${b.value.toLocaleString("en-US")} m² (${bandValue(b.value, s)})` : bandValue(b.value, s)}${b.row.notes ? `. ${b.row.notes}` : ""}`}
          >
            {share(b.value) >= 0.07 && <span>{bandValue(b.value, s)}</span>}
          </div>
        ))}
        {!pr.isArea && s.total < pr.scale && <div className="xs-gap" style={{ flexBasis: `${(1 - s.total / pr.scale) * 100}%` }} />}
      </div>
      <ul className="xs-names">
        {s.bands.map((b, i) => <li key={i}><i style={{ "--c": GROUPS[b.group].color } as React.CSSProperties} />{b.label} <span>{bandValue(b.value, s)}</span></li>)}
      </ul>
    </div>
  );
}

/** "Street proportions": headline numbers and a before-and-after cross-section, drawn to one scale. */
export default function Proportions({ p }: { p: Place }) {
  const pr = proportions(p);
  if (!pr) return null;
  const heads = headline(pr);
  const sources = sectionSources(pr);
  return (
    <section className="proportions" aria-labelledby="prop-h">
      <h2 id="prop-h">Street proportions</h2>
      {heads.length > 0 && (
        <div className="xs-heads">
          {heads.map((h, i) => (
            <div key={i} className={h.checked ? "" : "xs-draft"}>
              <b>{h.label}</b>
              <span>{h.value}</span>
            </div>
          ))}
        </div>
      )}
      {(pr.before || pr.after) && (
        <>
          {[pr.before, pr.after].filter((s): s is Strip => !!s).map((s) => <StripRow key={s.stage} s={s} pr={pr} />)}
          <p className="sub xs-note">
            {pr.isArea
              ? "Shares of the street's area, from the project's own space audit."
              : `Drawn to scale, building line to building line. ${pr.before && pr.after ? `The share where people come first (walking, cycling, planting and shared space) went from ${pct(pr.before.peopleShare)} to ${pct(pr.after.peopleShare)}.` : ""}`}
          </p>
        </>
      )}
      <p className="sub xs-src">
        {sources.map((s, i) => (
          <span key={s.url}>{i ? " · " : ""}{s.grades.map((g) => <GradeTag key={g} g={g} />)} <a className="src" href={s.url} target="_blank" rel="noopener">{host(s.url)}</a></span>
        ))}
        {pr.unchecked > 0 && <span className="xs-flag"> {pr.unchecked} figure{pr.unchecked > 1 ? "s" : ""} not yet checked, shown on previews only.</span>}
      </p>
    </section>
  );
}
