"use client";

/*
 * The loading presentation of the live 3D walk. A drawing of the home's own walls (lib/live3d/loaderPlan.ts, from the same nav data as the mini-plan) is
 * drawn in as the files really arrive; the supporting line names the stage that is running and the megabytes fetched so far. Nothing here is animated to
 * look busy: when no bytes move, the drawing holds still, and after a while the message says so and offers a retry or the photo walkthrough.
 * Stages shown are the viewer's real ones: preparing (code and plan data), rooms (shell model), furniture, lighting (high-quality light map), entering.
 */
import type { LoadInfo } from "@/lib/live3d/viewer";
import { LOADER_PLAN } from "@/lib/live3d/loaderPlan";

const STAGES: { id: LoadInfo["stage"]; label: string }[] = [{ id: "rooms", label: "Rooms" }, { id: "furniture", label: "Furniture" }, { id: "lighting", label: "Lighting" }, { id: "ready", label: "Enter" }];
const ORDER: LoadInfo["stage"][] = ["prepare", "rooms", "furniture", "lighting", "ready"];
const mb = (b: number) => (b / 1048576).toFixed(1);

export default function LiveLoader({ home, info, leaving, slow, stalled, onPhoto, onRetry }: {
  home?: { title: string; sub: string }; info: LoadInfo | null; leaving: boolean; slow: boolean; stalled: boolean; onPhoto: () => void; onRetry: () => void;
}) {
  const stage = leaving ? "ready" : info?.stage ?? "prepare";
  const p = leaving ? 1 : info && info.total ? Math.min(1, info.loaded / info.total) : 0;
  const at = ORDER.indexOf(stage);
  const line = stalled ? "This is taking longer than it should."
    : stage === "prepare" ? "Preparing your walkthrough"
    : stage === "ready" ? "Opening the doors"
    : `${stage === "rooms" ? "Building the rooms" : stage === "furniture" ? "Setting out the furniture" : info?.retry ? `Finishing the lighting, trying again (${info.retry + 1} of 3)` : "Finishing the lighting"} · ${mb(info!.loaded)} of ${mb(info!.total)} MB`;
  const [x, y, w, h] = LOADER_PLAN.viewBox;
  return (
    // while it dissolves over the live view it must not take the keyboard or the pointer
    <div className={`lw-load${leaving ? " is-leaving" : ""}`} inert={leaving} data-testid="live-walk-loading" data-stage={stage}>
      <div className="lw-poster" aria-hidden="true" />
      <div className="lw-load-center">
        {home && <p className="lw-home-sub">{home.title} · {home.sub}</p>}
        <svg className="lw-plan" viewBox={`${x} ${y} ${w} ${h}`} aria-hidden="true" focusable="false">
          <path className="lw-plan-ghost" d={LOADER_PLAN.d} />
          <path className={`lw-plan-line${stage === "prepare" ? " is-waiting" : ""}`} d={LOADER_PLAN.d} pathLength={1} style={{ strokeDashoffset: 1 - p }} />
        </svg>
        <h2 className="lw-load-title">Getting your home ready for its close-up.</h2>
        {/* the megabyte count changes many times a second: it is not announced; only the stage (and a stall) is */}
        <p className="sr-only" role="status" aria-live="polite">{stalled ? "Loading has stalled. You can try again." : stage === "prepare" ? "Preparing your walkthrough." : stage === "ready" ? "Entering the walkthrough." : `Loading: ${STAGES.find((x) => x.id === stage)?.label ?? ""}.`}</p>
        <p className="lw-load-line" data-testid="live-load-line" aria-hidden="true">{line}</p>
        <ol className="lw-stages" aria-label="Loading stages">
          {STAGES.map((s) => { const i = ORDER.indexOf(s.id); return <li key={s.id} className={i < at ? "is-done" : i === at ? "is-on" : ""} aria-current={i === at ? "step" : undefined}>{s.label}</li>; })}
        </ol>
        <p className="lw-load-note" data-testid="live-load-note">{stalled ? "No new data has arrived for a while. You can try again, or use the photo walkthrough." : slow ? "Still working. This connection is a little slow, and the photo walkthrough is ready now." : "\u00a0"}</p>
        <div className="lw-load-actions">
          {stalled && <button type="button" className="lw-load-btn" onClick={onRetry} data-testid="live-walk-retry-load">Try again</button>}
          <button type="button" className={stalled ? "lw-load-btn is-quiet" : "lw-link"} onClick={onPhoto} data-testid="live-walk-photo">Use the photo walkthrough instead</button>
        </div>
      </div>
    </div>
  );
}
