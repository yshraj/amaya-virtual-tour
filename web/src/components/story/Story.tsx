"use client";

import { useEffect, useRef, useState } from "react";
import { DUPLEX_TOUR } from "@/lib/data/rules";
import { TYPE_AREA } from "@/lib/data/homeFacts";
import { emailHref, hasRoute, storyEnquiryMessage, useContact, validateStoryEnquiry, whatsappHref } from "@/lib/contact";
import PlanDrawing, { type PlanData } from "@/components/plan/PlanDrawing";
import { parentLabel } from "@/components/experience/navigation";
import type { Credits } from "@/lib/data/useAmaya";

/*
 * N7 project story (docs/amaya-next-phase/05_WEBSITE_EDITORIAL.md): four chapters, a time-of-day band and a footer with plans and
 * enquiry, for visitors who want to read rather than explore. Used twice:
 *  - inside the 3D view (view=story): the camera pulls back along the Neighbourhood move and this page opens on the same still;
 *  - as the static page /story/ for direct links, readable without scripts.
 * Facts only from the official sources listed in 05 §5.5; areas are super built-up areas as published (no carpet areas exist).
 * The enquiry form prepares a message for the buyer to send from their own app (D-10); it sends and stores nothing.
 */

export interface StoryProps {
  /** Time-of-day presets rendered for the hero (H1d); Day is always shown. */
  tod: string[];
  plans: { simplex: PlanData | null; duplex: PlanData | null };
  /** In the 3D view: called instead of following the links (camera moves back to the towers / opens a home). */
  onBack?: () => void;
  onHome?: (q: string) => void;
  portrait?: boolean;
  /** Licence credits (data/credits.json): the renders contain CC BY 4.0 people and vehicles, which must be credited where they appear. */
  credits?: Credits | null;
}

const LIGHT: [string, string][] = [["morning", "Morning"], ["day", "Day"], ["golden", "Golden hour"], ["sunset", "Sunset"], ["blue", "Blue hour"], ["night", "Night"]];
const HOMES = {
  simplex: "tower=B&floor=12&unit=B-1201",
  duplex: "tower=B&floor=16&unit=B-1601",
  skyvilla: "tower=B&floor=30&unit=B-30S",
};

export default function Story({ tod, plans, onBack, onHome, portrait = false, credits = null }: StoryProps) {
  const go = (q: string) => (e: React.MouseEvent) => { if (onHome) { e.preventDefault(); onHome(q); } };
  const back = (e: React.MouseEvent) => { if (onBack) { e.preventDefault(); onBack(); } };
  const band = useRef<HTMLDivElement>(null);
  // the one motion on the page: a slow pan of the elevation band while it passes (none with reduced motion)
  useEffect(() => {
    const el = band.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const sc = el.closest(".story-scroll") ?? window;
    const img = el.querySelector("img");
    const on = () => {
      const r = el.getBoundingClientRect(), vh = window.innerHeight;
      const t = Math.max(0, Math.min(1, (vh - r.top) / (vh + r.height)));
      if (img) img.style.transform = `translate3d(0, ${(-6 + t * 12).toFixed(2)}%, 0) scale(1.14)`;
    };
    on(); sc.addEventListener("scroll", on, { passive: true }); window.addEventListener("resize", on);
    return () => { sc.removeEventListener("scroll", on); window.removeEventListener("resize", on); };
  }, []);
  const lights = LIGHT.filter(([k]) => k === "day" || tod.includes(k));
  const cover = portrait ? "/renders/NBHD_P.webp" : "/renders/NBHD.webp";

  return (
    <article className="story" data-testid="story">
      {/* Fix phase (BUG-10): no separate story header. The shared AMAYA navigation (SiteNav, wordmark, Towers / Find a home / Story, Enquire) stays on
          top; these are only the in-page anchors of this long page. */}
      <nav className="st-index glass" aria-label="On this page">
        <a href="#towers">The towers</a>
        <a href="#homes">Homes</a>
        <a href="#location">Location</a>
        <a href="#enquire">Contact</a>
      </nav>

      <section className="st-cover" aria-label="AMAYA">
        <picture>
          <source media="(orientation: portrait)" srcSet="/renders/NBHD_P.webp" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={cover} alt="Artist's impression: the three AMAYA towers among their neighbourhood beside SG Highway" />
        </picture>
        <div className="st-cover-t">
          <h1>AMAYA</h1>
          <p>Three towers of thirty storeys beside SG Highway, Gota. Simplex and duplex homes, and Sky Villas on the 30th floor.</p>
        </div>
        <p className="st-scroll" aria-hidden="true"><i />Scroll to read</p>
      </section>

      <section className="st-ch" id="towers">
        <p className="st-n">1 The towers</p>
        <div className="st-txt">
          <h2>A 122 metre elevation, three times over</h2>
          <p className="st-lede">Three towers stand in one row parallel to the highway, each thirty storeys high, with double-height shared rooms on the ground floor.</p>
          <table className="st-facts">
            <tbody>
              <tr><th scope="row">Towers</th><td>3</td></tr>
              <tr><th scope="row">Storeys</th><td>30</td></tr>
              <tr><th scope="row">Elevation</th><td>122 m</td></tr>
              <tr><th scope="row">Homes</th><td>3 and 4 bedroom</td></tr>
            </tbody>
          </table>
        </div>
        <figure className="st-pic">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/story/crown.webp" srcSet="/story/crown_960.webp 960w, /story/crown.webp 2000w" sizes="(max-width: 760px) 100vw, 55vw" alt="The crown of a tower with its glass corner rooms" loading="lazy" />
          <figcaption>Developer render, brochure p03.</figcaption>
        </figure>
      </section>

      <section className="st-band" ref={band} aria-label="The east elevation">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/story/elevation.webp" srcSet="/story/elevation_960.webp 960w, /story/elevation.webp 1468w" sizes="100vw" alt="The three towers seen from SG Highway" loading="lazy" />
        <p className="st-cap">The east elevation, facing SG Highway. Developer render.</p>
      </section>

      <section className="st-ch" id="homes">
        <p className="st-n">2 The homes</p>
        <div className="st-txt">
          <h2>Four homes to a floor, each on a corner</h2>
          <p className="st-lede">Every home has a private lift and an arrival court. The living and dining room runs along the long side of the tower, with a balcony the length of the room.</p>
        </div>
        <figure className="st-pic">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/story/living.webp" srcSet="/story/living_960.webp 960w, /story/living.webp 1652w" sizes="(max-width: 760px) 100vw, 55vw" alt="Living and dining room of a 3 bedroom home" loading="lazy" />
          {/* Sprint 1 (D): the render is the way into the real thing: the same living room, walked */}
          <a className="st-walk" href={`/?${HOMES.simplex}&view=tour`} onClick={go(`${HOMES.simplex}&view=tour`)}>Walk this home<span aria-hidden="true"> →</span></a>
          <figcaption>Developer interior render, 3 BHK living and dining.</figcaption>
        </figure>
        <div className="st-types">
          <div className="st-type">
            <h3>3 BHK simplex</h3>
            <p className="st-sba">{TYPE_AREA.simplex} super built-up area</p>
            <div className="st-plan">{plans.simplex ? <PlanDrawing plan={plans.simplex} corner="SE" labels={false} title="Plan of the 3 BHK simplex" /> : null}</div>
            <p className="st-links"><a href={`/?${HOMES.simplex}&view=tour`} onClick={go(`${HOMES.simplex}&view=tour`)}>Step inside the simplex</a>
              <a href={`/?${HOMES.simplex}&view=plan`} onClick={go(`${HOMES.simplex}&view=plan`)}>Open the plan</a></p>
          </div>
          <div className="st-type">
            <h3>Duplex</h3>
            <p className="st-sba">{TYPE_AREA.duplex} super built-up area, on two levels</p>
            <div className="st-plan">{plans.duplex ? <PlanDrawing plan={plans.duplex} corner="SE" labels={false} title="Plan of the duplex, lower level" /> : null}</div>
            <p className="st-links">{DUPLEX_TOUR && <a href={`/?${HOMES.duplex}&view=tour`} onClick={go(`${HOMES.duplex}&view=tour`)}>Step inside the duplex</a>}
              <a href={`/?${HOMES.duplex}&view=plan`} onClick={go(`${HOMES.duplex}&view=plan`)}>Open the plan</a></p>
          </div>
          <div className="st-type">
            <h3>Sky Villa</h3>
            <p className="st-sba">{TYPE_AREA.skyvilla} super built-up area, on the 30th floor</p>
            <div className="st-plan is-img">
              {/* WP-U2 (J-25): a tap opens the full official sheet (the 960 px image is a preview only) */}
              <a href="/story/plan_skyvilla.webp" target="_blank" rel="noopener" className="st-plan-link" aria-label="Official sales plan of the Sky Villa, full size (opens in a new tab)">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/story/plan_skyvilla_960.webp" alt="Official sales plan of the Sky Villa" loading="lazy" />
              </a>
            </div>
            <p className="st-links"><a href={`/?${HOMES.skyvilla}`} onClick={go(HOMES.skyvilla)}>Find it on the tower</a></p>
          </div>
        </div>
        <p className="st-note">Plans of the simplex and duplex are redrawn from the official sales plans; the Sky Villa plan is the official sheet. Not technical drawings.</p>
      </section>

      <section className="st-tod" aria-label="From first light to late evening">
        <h2>From first light to late evening</h2>
        <p>The highway view of the towers through one day, rendered for the site&apos;s true sun positions. The same control changes the light.</p>
        <div className="st-strip">
          {lights.map(([k, l]) => (
            <figure key={k}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={k === "day" ? "/renders/H1d_1600.webp" : `/renders/H1d_tod_${k}_1600.webp`} alt={`The towers at ${l.toLowerCase()}`} loading="lazy" />
              <figcaption>{l}</figcaption>
            </figure>
          ))}
        </div>
        {(tod.includes("blue") || tod.includes("night")) && <p className="st-small">Artist&apos;s impressions. Which homes are lit, and the crown, podium and street lighting, are illustrative.</p>}
      </section>

      <section className="st-ch" id="shared">
        <p className="st-n">3 Shared spaces</p>
        <div className="st-txt">
          <h2>Double-height rooms at the foot of each tower</h2>
          <p className="st-lede">The ground floor holds the shared rooms, from the pool and gym to a banquet hall and a sports café.</p>
        </div>
        <div className="st-amen">
          {([["lobby", "Entrance foyer"], ["cafe", "Sports café"], ["banquet", "Banquet hall"], ["toddler", "Toddlers' area"], ["garden", "Garden"]] as const).map(([k, l]) => (
            <figure key={k}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/story/${k}_960.webp`} srcSet={`/story/${k}_960.webp 960w, /story/${k}.webp 2000w`} sizes="(max-width: 760px) 100vw, 40vw" alt={l} loading="lazy" />
              <figcaption>{l}</figcaption>
            </figure>
          ))}
        </div>
        <ul className="st-list" aria-label="Shared spaces, all double height">
          <li>Swimming pool and deck</li><li>Gym</li><li>Entrance foyer</li><li>Banquet hall</li><li>Sports café</li><li>Game zone</li><li>Toddlers&apos; area</li>
        </ul>
        <p className="st-note">Developer renders. Amenity list from the brochure and the official website.</p>
      </section>

      <section className="st-ch" id="location">
        <p className="st-n">4 Location</p>
        <div className="st-txt">
          <h2>On SG Highway, Gota</h2>
          <p className="st-lede">The towers face the highway from about 200 metres back (our estimate from map data). Travel times as published by the developer:</p>
          <table className="st-times">
            <tbody>
              <tr><th scope="row">SG Highway</th><td>5 to 7 min</td></tr>
              <tr><th scope="row">Multispeciality hospital</th><td>5 to 10 min</td></tr>
              <tr><th scope="row">Metro station</th><td>15 to 20 min</td></tr>
              <tr><th scope="row">Palladium Mall</th><td>15 to 20 min</td></tr>
              <tr><th scope="row">Railway station</th><td>18 to 20 min</td></tr>
              <tr><th scope="row">Airport</th><td>20 to 25 min</td></tr>
            </tbody>
          </table>
        </div>
        <figure className="st-pic">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/renders/TOP_1600.webp" alt="The site from above, north up" loading="lazy" />
          <figcaption>Our render from above. Surroundings are indicative.</figcaption>
        </figure>
      </section>

      <footer className="st-foot" id="enquire">
        <div className="st-fgrid">
          <div>
            <h2>See it for yourself</h2>
            <p>Walk round the towers, choose a floor and find a home.</p>
            <a className="st-re3d" href="/" onClick={back}>{parentLabel.story()}</a>
          </div>
          <div>
            <h3>Floor plans</h3>
            <ul className="st-plans">
              <li><a href={`/?${HOMES.simplex}&view=plan`} onClick={go(`${HOMES.simplex}&view=plan`)}>3 BHK simplex</a></li>
              <li><a href={`/?${HOMES.duplex}&view=plan`} onClick={go(`${HOMES.duplex}&view=plan`)}>Duplex, both levels</a></li>
              <li><a href={`/?${HOMES.skyvilla}`} onClick={go(HOMES.skyvilla)}>Sky Villa</a></li>
            </ul>
          </div>
          <Enquiry />
        </div>
        <div className="st-legal">
          <span>Artist&apos;s impressions. Surroundings are indicative. Not an offer. Prices, availability and carpet areas are not shown.</span>
          <span>RERA registration number to be added before publication. Developer images shown for review; publication needs the developer&apos;s permission.</span>
          <span>Shankus Realty, Aristo Lifespaces, DEVI Developers</span>
          {credits && (
            <details className="st-credits">
              <summary>Credits</summary>
              <p>{credits.mapLine}</p>
              <p>Developer renders and plan sheets: Shankus Realty, Aristo Lifespaces, DEVI Developers (brochure and official website).</p>
              <p>{credits.ccByNote}</p>
              <ul>{credits.ccBy.map((c) => <li key={c}>{c}</li>)}</ul>
              {credits.cc0?.length ? <><p>{credits.cc0Note}</p><ul>{credits.cc0.map((c) => <li key={c}>{c}</li>)}</ul></> : null}
            </details>
          )}
        </div>
      </footer>
    </article>
  );
}

/**
 * Story enquiry (D-10): validates, then prepares the same hand-off as the Enquire dialog: a message in the buyer's own words that opens in their
 * WhatsApp or email app once the owner has configured a route (public/data/contact.json), otherwise a message to copy. Nothing is sent or stored by
 * this site, and the buyer's input is never thrown away: it stays on screen until they leave or write another one.
 */
function Enquiry() {
  const contact = useContact();
  const [ready, setReady] = useState<null | { name: string; message: string }>(null);
  const [copied, setCopied] = useState(false);
  const [err, setErr] = useState<Record<string, string>>({});
  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const v = { name: String(f.get("name") ?? ""), contact: String(f.get("contact") ?? ""), home: String(f.get("home") ?? ""), consent: !!f.get("consent") };
    const er = validateStoryEnquiry(v);
    setErr(er);
    if (!Object.keys(er).length) { setReady({ name: v.name.trim(), message: storyEnquiryMessage(v) }); setCopied(false); }
  };
  if (ready) {
    const routed = contact !== null && hasRoute(contact);
    const copy = () => { navigator.clipboard?.writeText(ready.message).then(() => setCopied(true), () => setCopied(false)); };
    return (
      <div className="st-form" role="status">
        <h3>Enquire</h3>
        <p className="st-thanks">Your message is ready, {ready.name}.</p>
        <p className="st-msg">{ready.message}</p>
        <div className="st-actions">
          {contact?.whatsapp && <a className="st-send" href={whatsappHref(contact.whatsapp, ready.message)} target="_blank" rel="noopener noreferrer">Message on WhatsApp<span className="sr-only"> (opens in a new tab)</span></a>}
          {contact?.email && <a className="st-send" href={emailHref(contact.email, ready.message)}>Send by email</a>}
          <button className="st-send" type="button" onClick={copy}>{copied ? "Message copied" : "Copy message"}</button>
        </div>
        <p className="st-small" data-testid={routed ? "story-enquiry-routed" : "story-enquiry-pending"}>
          {routed ? "Your own app opens with this message. Nothing is sent or stored by this site." : "This is a prototype, so no sales WhatsApp or email is connected and nothing has been sent. Copy the message to keep it."}
        </p>
        <button className="st-link" type="button" onClick={() => setReady(null)}>Write another message</button>
      </div>
    );
  }
  return (
    <form className="st-form" method="dialog" onSubmit={submit} noValidate aria-label="Enquire">
      <h3>Enquire</h3>
      <label>Name<input name="name" autoComplete="name" aria-invalid={!!err.name} aria-describedby={err.name ? "e-name" : undefined} /></label>
      {err.name && <p className="st-err" id="e-name">{err.name}</p>}
      <label>Phone or email<input name="contact" autoComplete="email" inputMode="email" aria-invalid={!!err.contact} aria-describedby={err.contact ? "e-contact" : undefined} /></label>
      {err.contact && <p className="st-err" id="e-contact">{err.contact}</p>}
      <label>Home you are interested in
        <select name="home" defaultValue="">
          <option value="">Not sure yet</option><option>3 BHK simplex</option><option>Duplex</option><option>Sky Villa</option>
        </select>
      </label>
      <label className="st-check"><input type="checkbox" name="consent" aria-invalid={!!err.consent} /> The developer&apos;s sales team may contact me about AMAYA.</label>
      {err.consent && <p className="st-err">{err.consent}</p>}
      <button className="st-send" type="submit">Prepare my message</button>
      <p className="st-small">Your message opens in your own WhatsApp or email app. This site sends and stores nothing.</p>
      <noscript><p className="st-small">The form needs JavaScript.</p></noscript>
    </form>
  );
}
