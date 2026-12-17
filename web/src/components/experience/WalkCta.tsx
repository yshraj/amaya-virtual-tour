"use client";

/** The next step once a home is chosen: step inside in 3D. One clear action, top centre under the navigation.
 *  `needsHome`: a tower or floor is chosen but no home yet. The action stays visible, says what is missing, and never chooses for the buyer. */
export default function WalkCta({ onClick, label = "Step inside", note, needsHome = false }: { onClick: () => void; label?: string; note?: string; needsHome?: boolean }) {
  return (
    <div className={`walk-cta ui-layer${needsHome ? " is-wait" : ""}`}>
      <button type="button" className="walk-cta-btn" onClick={onClick} data-testid="walk-cta" aria-disabled={needsHome || undefined}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M10 8.5v7l6-3.5z" /></svg>
        <span>{label}</span>
      </button>
      {note && <p className="walk-cta-note" role={needsHome ? "status" : undefined}>{note}</p>}
    </div>
  );
}
