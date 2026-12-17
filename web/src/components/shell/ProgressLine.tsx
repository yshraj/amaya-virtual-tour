"use client";

import "@/styles/shell.css";
import { useWalkChrome } from "@/lib/tour2/chrome";
import { CHAPTERS, segmentStates } from "@/components/shell/chapters";
import { PROGRESS_LABEL, PROGRESS_VISITED } from "@/components/experience/text";
// P7-D5: the guided journey fills the slot with its progress through the recorded walk (null when there is no walk)
import { useJourneyActive, useWalkProgress } from "@/components/walk/progressStore";

/** The walkthrough progress line (06 section 3): four chapter segments and the current room. Information only, not a control. Shown only while the walkthrough publishes its chrome. */
export default function ProgressLine() {
  const walk = useWalkChrome();
  const walkP = useWalkProgress();
  // the guided journey names its chapter in its own rail: the tour caption under the line is not repeated while it runs
  const journey = useJourneyActive();
  // one progress signal in walk mode: while the guided journey runs, its own rail (the walk's ticks) carries the chapter
  if (!walk || journey) return null;
  const states = segmentStates(walk.room);
  return (
    <div className="p7-progress" data-testid="p7-progress" data-walk-progress={walkP === null ? undefined : walkP.toFixed(3)}>
      {walkP !== null && <span className="p7-progress-fill" aria-hidden="true" style={{ transform: `scaleX(${walkP})` }} />}
      <ol className="p7-progress-bar" aria-label={PROGRESS_LABEL}>
        {CHAPTERS.map((c, i) => (
          <li key={c.id} className={`p7-seg is-${states[i]}`} aria-current={states[i] === "current" ? "step" : undefined}>
            <span className="sr-only">{states[i] === "past" ? `${c.label}, ${PROGRESS_VISITED}` : c.label}</span>
          </li>
        ))}
      </ol>
      {walk.room && !journey && <p className="p7-progress-room">{walk.room.split(" · ")[0]}</p>}
    </div>
  );
}
