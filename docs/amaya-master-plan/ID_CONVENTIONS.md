# ID conventions: decisions, discrepancies and defects

Date: 2026-11-24 (housekeeping R-15, approved by you).

## The problem

Four separate lists all used IDs of the form "D-n". The same ID could mean different things:

| ID as written | In the master-plan decision log | In the Phase 1 discrepancy log |
|---|---|---|
| D-18 | Priority order (towers first) | Plate is mirror-symmetric |
| D-19 | Tower detailing track | Cam-04 re-solved |
| D-20 | Own map data only, no tiles | Upper duplex trace |

## The fix

Each list gets its own prefix. Old documents are not rewritten: completed phase deliverables keep their original text, and the table below translates. New documents use the prefixed form.

| List | Where it lives | Old form | Prefixed form | Example |
|---|---|---|---|---|
| Project decisions | `docs/amaya-master-plan/DECISIONS_AND_OPEN_QUESTIONS.md`, plus decisions recorded in the Phase 1, 3 and 4 reports | D-1 … D-20 | **DEC-n** | D-20 (map) becomes DEC-20 |
| Discrepancies (sources disagree) | `docs/phase1/DISCREPANCY_LOG.md` | D-01 … D-12, D-18 … D-25 | **DISC-nn** | D-25 (core boxes) becomes DISC-25 |
| Phase 2 defect ledger | `docs/phase2/PHASE2_GATE_REPORT.md` §5 and the final3 snapshot | D-1 … D-13 | **P2DEF-n** | D-4 becomes P2DEF-4 |
| Phase 3 autonomous decisions | `docs/phase3/PHASE3_COMPLETION_REPORT.md` | D1 … D11 | **P3DEC-n** | D1 becomes P3DEC-1 |
| Revised-direction decisions | `docs/amaya-revised-direction/DECISIONS_REQUIRED.md` | R-1 … R-16 | **R-n** (unchanged; already unique) | R-12 |
| Visual audit gaps | `docs/phase4/VISUAL_AUDIT.md` | G-01 … G-17 | **G-nn** (unchanged; already unique) | G-16 |
| GV0 preview decisions | `docs/amaya-revised-direction/v0/V0_RESULTS.md` | — | **V0-n** | V0-1 |
| V2 approach decisions | `docs/amaya-revised-direction/v2_assets/ASSET_RESEARCH.md` | — | **V2-n** | V2-1 |

The numbers are kept as they are, so old references translate one-to-one by adding the prefix. Phase 1 deliberately skipped discrepancy numbers D-13 to D-17 because those were decision numbers; under the new scheme DISC-13 to DISC-17 simply do not exist.

## Rule from now on

When writing a new document or log entry, use the prefixed form. When quoting an old document, write the prefixed form and, if helpful, the original in brackets: "DISC-25 (written D-25 in the Phase 1 log)".

## Which list does an old "D-n" belong to?

| Old ID | Belongs to |
|---|---|
| D-1 … D-17 with no other context | Decision log (DEC-n). Phase 1 decisions D-16 and D-17 also live here |
| D-01 … D-12 (two digits, leading zero) | Discrepancy log (DISC-nn) |
| D-18, D-19, D-20 | **Check the document.** In master-plan and Phase 3/4 documents: decisions. In the Phase 1 discrepancy log and the Phase 1 completion report's discrepancy sections: discrepancies |
| D-21 … D-25 | Discrepancy log (DISC-nn) |
| D-1 … D-13 inside the Phase 2 gate report | Phase 2 defect ledger (P2DEF-n) |
| D1 … D11 (no hyphen) | Phase 3 autonomous decisions (P3DEC-n) |

## Additions 2026-11-24 (clashes found in the master-plan audit)

| Looks like | Means | How to write it |
|---|---|---|
| G1–G6 | Phase gates | "gate G3" |
| G-01…G-17 | Visual-audit gaps (`docs/phase4/VISUAL_AUDIT.md`) | always with the hyphen and two digits |
| M1–M8 | Phase 4 web milestones | "M3" |
| D-19 M1–M6 | D-19 detailing steps (superseded, absorbed into V1) | "D-19 M2" |
| V0–V4 | Visual-track milestones | "V1 (tower completion)" |
| "V1 product" | The demonstrable buyer experience | "V1 experience" |
| V1b, PF | Look presets | "V1b look", "PF look" |
| DH v2 / v2b | Double-height preview variants | "DH v2b" |
| S1, S2 | Cinematic settings from V0 | "setting S2" |
| S0–S2e | V2 preview build steps | "V2 step S2c" |
| L1–L5 | Later stages after V1 | "stage L3" |
| Current plan | `docs/AMAYA_V1_IMPLEMENTATION_ROADMAP.md` | — |
