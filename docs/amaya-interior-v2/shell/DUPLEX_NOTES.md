# Duplex shell data (I-4 step 1)

Files: `duplex.json` (shell data, valid JSON), `check_duplex.py` (self-check, passes), `duplex_crops/` (crops and overlays used).
Sources: `amaya-research/screenshots/04-floor-plans/duplex-lower-5369sqft.png` and `duplex-upper-5369sqft.png` (official brochure sheets, 4752 x 3328 px). Local only; no web or artifact use.

## Frame and scale

- Local frame: +x east, +y north, +z up. Origin = SW interior corner of Bedroom 1 (lower level). Both levels share it.
- Display view used for reading: 2296 px wide. Full-res px = display px x 4752/2296 (x2.0697).
- Scale: **194.1 full-res px per metre**. Fitted on the printed lift interior (8'6" x 6'6") and Bedroom 1 (17'6" x 12'3"). Both fit within 0.2%, so this is a fit, not an independent check. Lift and bedroom 1 are the calibration rooms.
- Formula: `local x = (px + sx - 1014) / 194.1`, `local y = (2908 - (py + sy)) / 194.1`, with (sx, sy) = (0, 0) for lower and (58.5, 0) for upper.
- Upper-sheet alignment: the lift edges are 58.5 px (0.30 m) further east on the lower sheet. After the shift the lift lines up within 0.04 m and the stair footprints within 0.03 m.

## Residuals against printed sizes

| Room | Printed (m) | Drawn (m) | Status |
|---|---|---|---|
| Lift (both levels) | 2.59 x 1.98 | 2.61 x 1.97 / 2.63 x 1.97 | fit (calibration) |
| Bedroom 1 (lower) | 5.33 x 3.73 | 5.33 x 3.73 | fit (calibration) |
| Bedroom 2 (upper) | 5.33 x 3.73 | 5.36 x 3.79 | 0.06 |
| Bedroom 3 (upper) | 3.73 x 3.84 | 3.75 x 3.86 | 0.02 |
| Bedroom 4 (upper) | 3.35 x 4.88 | 3.31 x 4.90 | 0.04 |
| Toilet 1 (lower) | 3.35 x 1.91 | 3.38 x 1.99 | 0.08 |
| Toilet 2 (upper) | 5.33 x 1.91 | 5.33 x 2.00 | 0.09 |
| Toilet 3 (upper) | 3.78 x 1.68 | 3.86 x 1.71 | 0.08 |
| Toilet 4 (upper) | 2.21 x 1.52 | 2.24 x 1.57 | 0.05 |
| Vestibule | 2.29 x 2.21 | 2.29 x 2.21 | verified (nook 1243-1300 counted here) |
| Powder | 2.21 x 1.22 | 2.23 x 1.22 | 0.02 |
| Store | 2.21 x 1.52 | 2.18 x 1.55 | 0.03 |
| Wash | 3.81 x 1.68 | 3.87 x 1.68 | 0.06 |
| Dining | 4.88 x 3.81 | 4.85 x 3.81 | verified (kitchen corner as cutout) |
| Double-height living | 5.56 x 4.34 | 5.53 x 4.34 | 0.03 (bounding rect, nook cut out) |
| Double-height balcony | 2.97 x 2.51 | 2.97 x 2.54 | 0.03 |
| Balcony 17'0" x 3'6" (both) | 5.18 x 1.07 | 5.11 / 5.22 x 1.07 | 0.07 |
| Arrival court (upper) | 4.72 x 2.36 | 4.66 x 2.37 | 0.06 |
| Servant room | 2.82 x 1.83 | 2.77 x 1.81 | 0.05 |
| Kitchen | 3.35 x 4.88 | 2.69 x 4.80 | depth 0.08; width -0.66 unresolved (C4) |
| Arrival court (lower) | 4.72 x 5.79 | 4.64 x 6.05 | depth +0.26 unresolved (C5) |

Most rooms reproduce within 0.10 m. Two do not: the lower kitchen width and the lower arrival court depth. Both are flagged in the data.

## Verified vs assumed

| Item | Status | Note |
|---|---|---|
| Room rects (33 incl. hall, stair, voids) | S | display-scale reads, +-0.05 m |
| Printed sizes | S | sheet labels |
| Lift, stair and void footprints | S | sheet |
| Stair turn landing at the SOUTH end; treads run across the full width (two flights) | S | zoom crops `lower_stair_zoom.jpg`, `upper_stair_zoom.jpg` |
| Stair direction (rise from north foot on the east flight, back to upper head on the west flight) | A | from the UP / DN labels at the north end and the arrows; C1 |
| Door arcs and hinges: entry, bedroom-1 (east wall, to the hall), bedroom-2 (landing), toilet-2, bedroom-3 | S | arcs; widths ~0.9-1.0 m |
| Hall-vestibule and bedroom-4 south-leg openings | A | no wall gap drawn; open passage assumed |
| Nook between vestibule and living | S (cut) | counted in the vestibule (C2) |
| Balcony and double-height glazing | A | not drawn on the sheet |
| Floor-to-floor 3.445 m | A | from simplex.json (tower model) |
| Slab soffit 3.05, false ceiling 2.85, kitchen 2.75, door 2.4, balustrade 1.1 | A | same values as simplex; not checked for the duplex |
| Eye height 1.5 m | P | |
| Double-height void height | not asserted | `void.height_m = null` |
| Fixture boxes (`fixtures`) | S | approximate display-scale boxes, used only for clearances |
| 15 node positions and look targets | P (D4 is A: mid-height z) | |

## Conflicts and open uncertainties

- **C1 Stair direction:** a two-flight dog-leg with a turn landing at the south end (per the zoom crops). The UP/DN labels and arrows at the north end are read as above. Direction and tread count need a higher-zoom read or a site confirmation. Doc 07's "mid-landing" is consistent with the south turn landing.
- **C2 Vestibule / living nook:** the nook (display 1243-1300 x 1055-1147) is counted in the vestibule so that its printed 2.29 m width holds. The living room's bounding rect (printed 5.53 m) is cut by the same nook.
- **C3 Upper bedroom-4 door:** the arc at display 1290-1370, 605-690 lies east of toilet 4's wall. Modelled as an open passage at the bedroom-4 south leg (A). Needs a higher-zoom read.
- **C4 Kitchen width:** drawn 2.69 m vs printed 3.35 m. Depth matches (4.80 vs 4.88 m). Unresolved.
- **C5 Lower arrival court:** L-shaped (toilet 1 and the wardrobe block cut out); bounding depth 6.05 m vs printed 5.79 m. Unresolved.
- **C6 Hall strip:** lower display 990-1085 x 1055-1147, unlabelled. Treated as the link from bedroom 1 to the vestibule.

## Verification method

- `check_duplex.py` asserts: schema keys; unique room ids; 15 nodes D0-D14; aliases are the 22 exact ids of `web/public/data/tours/duplex.json`; nodes inside their room and outside cutouts; clearances (tall 0.65 m, low 0.35 m, same level only); no node inside a door swing sweep (radius = door width, swing room); every graph edge passes its named door(s) within 0.6 m of the segment, and each door lies on a wall shared by two rooms; open and same-room edges join touching rooms; stair edges reach both levels; edges <= 9 m; rect overlaps only for the voids (cutouts ignored).
- Overlays with rooms, door sweeps and graph edges: `overlay_nodes_lower.jpg`, `overlay_nodes_upper.jpg`, `overlay_edges_doors_lower.jpg`, `overlay_edges_doors_upper.jpg`.

## Nodes (D0-D14)

| Node | Level | Room | xy (m) | look_lon | z floor (m) | prov |
|---|---|---|---|---|---|---|
| D0 | lower | arrival court | 4.90, 6.00 | 47.8 | 0 | P |
| D1 | lower | vestibule | 7.36, 3.31 | 30.0 | 0 | P |
| D2 | lower | double-height living | 10.56, 1.87 | -6.1 | 0 | P |
| D3 | lower | double-height living | 8.74, 1.01 | -83.8 | 0 | P |
| D4 | lower | stair, south turn landing | 6.70, -0.25 | -86.0 | 1.72 | A |
| D5 | lower | dining | 11.41, 6.77 | -134.1 | 0 | P |
| D6 | lower | kitchen | 8.10, 10.50 | -142.2 | 0 | P |
| D7 | lower | double-height balcony | 12.26, 4.75 | 0.0 | 0 | P |
| D8 | lower | bedroom 1 | 4.20, 3.40 | 112.8 | 0 | P |
| D9 | upper | landing | 8.70, 5.40 | 78.4 | 3.445 | P |
| D10 | upper | bedroom 2 | 3.70, 3.00 | 104.9 | 3.445 | P |
| D11 | upper | toilet 2 | 2.54, 4.69 | -90.0 | 3.445 | P |
| D12 | upper | bedroom 3 | 10.90, 7.20 | -90.0 | 3.445 | P |
| D13 | upper | bedroom 4 | 8.90, 12.75 | 136.0 | 3.445 | P |
| D14 | upper | balcony | 2.54, -0.64 | 90.0 | 3.445 | P |

look_lon = -deg(atan2(dy, dx)) relative to +x (same convention as simplex.json).

| Edge | Length (m) | Passage |
|---|---|---|
| D0-D1 | 3.65 | entry door (S) |
| D1-D8 | 3.16 | bedroom-1 door (S) + hall-vestibule opening (A) |
| D1-D2 | 3.51 | open nook |
| D2-D3 | 2.01 | same room |
| D1-D4 | 3.62 | stair, east flight (A) |
| D4-D9 | 5.99 | stair, west flight (A) |
| D2-D7 | 3.34 | double-height glazing (A) |
| D7-D5 | 2.19 | open (A) |
| D5-D6 | 4.99 | open (A) |
| D9-D10 | 5.55 | bedroom-2 door (S) |
| D10-D11 | 2.05 | toilet-2 door (S) |
| D9-D12 | 2.84 | bedroom-3 door (S), via the upper hall |
| D9-D13 | 7.35 | bedroom-4 south-leg opening (A) |
| D10-D14 | 3.82 | bedroom-2 south glazing (A) |

Aliases: the 22 exact ids of `web/public/data/tours/duplex.json`. Upper `arrival-court`, `servant-room`, `servant-toilet` and `puja` have no node of their own and map to D9 (the nearest walkable node). Lower `balcony` maps to D8 via bedroom 1; upper `balcony` maps to D14.

## Crops used (duplex_crops/)

- `duplex_lower_half.jpg`, `duplex_upper_half.jpg`: the official sheets at half resolution.
- `lower_full_grid.jpg`, `upper_full_grid.jpg`, `lower_stair_dh_grid.jpg`: gridded crops from `visual-test/phase7/interiors_v2/tools/sheet_grid_duplex.py`.
- `lower_stair_zoom.jpg`, `upper_stair_zoom.jpg`: stair zoom (stair turn landing, C1).
- Overlays: `overlay_nodes_lower.jpg`, `overlay_nodes_upper.jpg`, `overlay_edges_doors_lower.jpg`, `overlay_edges_doors_upper.jpg`.

Tool: `visual-test/phase7/interiors_v2/tools/sheet_grid_duplex.py` (`lower|upper x0 y0 x1 y1 out.jpg [px_per_m]`, plus `disp_to_m`).

## P8 walkthrough audit (2026-12-01)
- Full write-up: `docs/amaya-p8/interior/duplex/FIXES.md`. Path definitions: `web/public/data/walk-duplex.json` (11 walkable segments; D10-D14 blocked).
- Shell edits: glazing notes only (`glaz-dh-living`: open passage in the render; `glaz-bed2-balcony`: closed glass, D10-D14 blocked). No door or room data changed; `check_duplex.py` passes.
- Known shell data issue (not edited): the `bed-bedroom1` and `bed-bedroom2` fixture boxes overlap the east wardrobes by 0.42 m and 0.40 m; the scene placement (beds at x 3.50) is authoritative.
