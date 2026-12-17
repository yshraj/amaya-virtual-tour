"use client";

import "@/styles/shell.css";

export interface TrailItem { label: string; onGo?: () => void }

/**
 * P7-C1 context line (06 section 2.1). The parent is one button ("‹ Parent", the Back control); the rest of the trail is text, so the
 * line answers "where am I" without a row of buttons. On a phone it is "‹ Parent · Current". Back semantics are C3's; this only shows them.
 */
export default function ContextLine({ trail, phone }: { trail: TrailItem[]; phone: boolean }) {
  const cur = trail[trail.length - 1];
  const parent = trail.length > 1 ? trail[trail.length - 2] : undefined;
  return (
    <>
      {parent?.onGo && <button className="p7-ctx-back" onClick={parent.onGo}>‹ {parent.label}</button>}
      {phone ? (
        <p className="p7-ctx-trail p7-ctx-phone">
          {parent && <span aria-hidden="true" className="p7-ctx-sep">·</span>}
          <span aria-current="page">{cur?.label}</span>
        </p>
      ) : (
        // the back button already names the parent: the trail starts after it, so the parent label is not shown twice
        <p className="p7-ctx-trail">
          {(parent?.onGo ? trail.slice(-1) : trail).map((c, i, arr) => (
            <span key={`${i}-${c.label}`}>
              {i > 0 && <span aria-hidden="true" className="p7-ctx-sep">›</span>}
              <span aria-current={i === arr.length - 1 ? "page" : undefined}>{c.label}</span>
            </span>
          ))}
        </p>
      )}
    </>
  );
}
