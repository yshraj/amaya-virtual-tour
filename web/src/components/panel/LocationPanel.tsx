import { CAT, CONF_LABEL, type LocationData } from "@/lib/data/location";

/** Location mode side panel: map / aerial switch, kinds of place, the places list and one place's facts. */
export default function LocationPanel({ data, place, cat, onPlace, onCat, view, onView }: { data: LocationData | null; place: string | null; cat: string; onPlace: (id: string | null) => void; onCat: (c: string) => void;
  view: "map" | "aerial" | null; onView: (v: "map" | "aerial") => void }) {
  if (!data) return <div className="panel-body"><h1 className="title">Location</h1><p className="lede">Loading…</p></div>;
  const cats = ["all", ...Object.keys(CAT).filter((c) => data.landmarks.some((l) => l.cat === c))];
  const list = data.landmarks.filter((l) => cat === "all" || l.cat === cat);
  const sel = data.landmarks.find((l) => l.id === place);
  return (
    <div className="panel-body">
      <h1 className="title">Location</h1>
      {view && (
        <div className="seg" role="group" aria-label="Location view">
          {([["map", "Map"], ["aerial", "Aerial"]] as const).map(([v, l]) => (
            <button key={v} className={`seg-btn${view === v ? " is-on" : ""}`} aria-pressed={view === v} onClick={() => onView(v)}>{l}</button>
          ))}
        </div>
      )}
      <p className="lede">{view === "aerial"
        ? "A cinematic look from the air. Only the towers are detailed; the surroundings are simplified. Labels show the same places and straight-line distances as the map."
        : "Beside SG Highway, between Ahmedabad and Gandhinagar. Choose a place to see where it is and how far."}</p>
      {sel ? (
        <div className="place-card" style={{ "--c": CAT[sel.cat]?.colour } as React.CSSProperties}>
          <p className="place-cat">{CAT[sel.cat]?.label}</p>
          <h2 className="place-name">{sel.name}</h2>
          <dl className="facts">
            <dt>Straight line</dt><dd><b>{sel.straightKm.toFixed(1)} km</b> {sel.dir.length ? `· ${sel.dir}` : ""}</dd>
            <dt>By road</dt><dd>{sel.roadKm !== null ? <>about {sel.roadKm} km <span className="muted">(approximate)</span></> : <span className="muted">not shown: the route in the map data is uncertain</span>}</dd>
            <dt>Source</dt><dd className="muted">{CONF_LABEL[sel.conf]}</dd>
          </dl>
          <button className="btn btn-ghost" onClick={() => onPlace(null)}>All places</button>
        </div>
      ) : (
        <>
          <div className="cat-chips" role="group" aria-label="Kinds of place">
            {cats.map((c) => (
              <button key={c} className={`cat-chip${c === cat ? " is-on" : ""}`} aria-pressed={c === cat} onClick={() => onCat(c)}
                style={{ "--c": c === "all" ? "#9a9da4" : CAT[c]?.colour } as React.CSSProperties}>{c === "all" ? "All" : CAT[c]?.label}</button>
            ))}
          </div>
          <ul className="places">
            {list.map((l) => (
              <li key={l.id}>
                <button className="place-btn" onClick={() => onPlace(l.id)} style={{ "--c": CAT[l.cat]?.colour } as React.CSSProperties}>
                  <span className="place-dot" aria-hidden="true" /><span className="place-label">{l.name}</span><span className="place-km">{l.straightKm.toFixed(1)} km</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="fineprint">{data.distanceNote} No travel times are given. Site position estimated to within about 15 m. Map data © OpenStreetMap contributors (ODbL); footprints © Microsoft (ODbL). Drawn on this device; no map service is contacted.</p>
    </div>
  );
}

