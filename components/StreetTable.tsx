import { keyDef, cityName, type Lenses } from "@/lib/taxonomy";
import { headline } from "@/lib/lists";
import { resultLine } from "@/lib/record";
import type { Place } from "@/lib/types";

/** A plain table of streets: the shape agents lift when asked for "examples of X". */
export default function StreetTable({ places, lenses, showCity = true, showLayer = true }: { places: Place[]; lenses: Lenses; showCity?: boolean; showLayer?: boolean }) {
  return (
    <div className="tablewrap">
      <table className="data">
        <thead>
          <tr>
            <th>Street</th>
            {showCity && <th>City</th>}
            {showLayer && <th>Layer</th>}
            <th>Status</th>
            <th>Strongest result</th>
          </tr>
        </thead>
        <tbody>
          {places.map((p) => {
            const h = headline(p);
            return (
              <tr key={p.id}>
                <td><a href={`/street/${p.id}`}><b>{p.place}</b></a>{p.hook && <div className="sub">{p.hook}</div>}</td>
                {showCity && <td>{cityName(p.city)}<div className="sub">{p.country}</div></td>}
                {showLayer && <td>{keyDef("family", p.family, lenses).label}</td>}
                <td>{keyDef("status", p.status, lenses).label}</td>
                <td>{h ? <>{h.metric}: <b>{resultLine(h)}</b><div className="sub">{h.grade}</div></> : <span className="sub">{p.records.at(-1)?.result ?? "No result yet"}</span>}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
