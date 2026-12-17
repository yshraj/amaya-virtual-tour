import { describe, expect, it } from "vitest";
import { normaliseTour } from "@/lib/tour2/levels";
import { entryNodeId, parseTour, resolveNode, roomRows, type Tour } from "@/lib/tour2/model";
import { ENTRY_NODE, nodeLabel, notShownNames, POSITIONS, roomNoteText, stairLabel } from "@/lib/tour2/names";
import simplexData from "../../public/data/tours/simplex2.json";
import duplexData from "../../public/data/tours/duplex2.json";

// WP-U3: buyer names, one room list, the coverage note (G-7), the entry room (G-1) and the room notes (ux/02 §2.7-2.9)
const simplex = normaliseTour(parseTour(simplexData)) as Tour;
const duplex = normaliseTour(parseTour(duplexData)) as Tour;

describe("one room list with buyer names", () => {
  it("the simplex lists each room once, 'Living and dining' among them", () => {
    const names = roomRows(simplex).map((r) => r.name);
    expect(names.filter((n) => n === "Living and dining")).toHaveLength(1);
    expect(new Set(names).size).toBe(names.length);
    // the order follows the data's room order; the set is what matters here
    expect([...names].sort()).toEqual(["Arrival court", "Balcony", "Bedroom 1", "Bedroom 2", "Bedroom 3", "Kitchen", "Living and dining", "Toilet 2", "Vestibule"]);
  });

  it("the duplex lists 'Double-height living' once as a room, with two positions", () => {
    const row = roomRows(duplex).filter((r) => r.name === "Double-height living");
    expect(row).toHaveLength(1);
    expect(row[0]!.nodes.map((n) => n.id)).toEqual(["D2", "D3"]);
    expect(nodeLabel(duplex, duplex.nodes.find((n) => n.id === "D2")!)).toBe("Double-height living · sofa side");
    expect(nodeLabel(duplex, duplex.nodes.find((n) => n.id === "D3")!)).toBe("Double-height living · stair side");
  });

  it("a room with one viewpoint gets no position", () => {
    expect(nodeLabel(simplex, simplex.nodes.find((n) => n.id === "S5")!)).toBe("Kitchen");
    expect(POSITIONS.S5).toBeUndefined();
  });

  it("the duplex rows split by level: lower and upper", () => {
    const rows = roomRows(duplex);
    const sorted = (xs: string[]) => [...xs].sort();
    expect(sorted(rows.filter((r) => r.level === 0).map((r) => r.name))).toEqual(
      sorted(["Arrival court", "Vestibule", "Double-height living", "Stair", "Dining", "Kitchen", "Double-height balcony", "Bedroom 1"]));
    expect(sorted(rows.filter((r) => r.level === 1).map((r) => r.name))).toEqual(
      sorted(["Upper landing", "Bedroom 2", "Toilet 2", "Bedroom 3", "Bedroom 4", "Upper balcony"]));
  });
});

describe("not shown from a viewpoint (G-7), computed from the data", () => {
  it("the simplex lists the rooms without a viewpoint, by buyer name", () => {
    expect([...notShownNames(simplex, 0, 1)].sort()).toEqual(["Duct", "Powder", "Private lift", "South balcony", "Store", "Toilet", "Wash"]);
  });

  it("the duplex lists the rooms of each level without a viewpoint; circulation is not listed", () => {
    const lower = notShownNames(duplex, 0, 2);
    const upper = notShownNames(duplex, 1, 2);
    expect(lower).toEqual(["Private lift", "Powder", "Store", "Duct", "Wash", "Toilet 1", "South balcony"]);
    expect(upper).not.toContain("Upper hall");
    expect(upper).toContain("Lift lobby");
    expect(upper).toContain("Puja");
  });
});

describe("the room a URL asks for (never a silent rewrite)", () => {
  it("entry: the living room of each home (G-1)", () => {
    expect(ENTRY_NODE).toEqual({ simplex: "S2", duplex: "D2" });
    expect(entryNodeId(simplex)).toBe("S2");
    expect(entryNodeId(duplex)).toBe("D2");
  });

  it("a removed room (no viewpoint) keeps its URL and reports the room", () => {
    expect(resolveNode(simplex, "toilet")).toEqual({ id: "S2", canonical: false, note: "no-viewpoint", room: "toilet" });
    expect(resolveNode(simplex, "powder")).toMatchObject({ note: "no-viewpoint", room: "powder" });
    expect(resolveNode(duplex, "lower-powder")).toMatchObject({ note: "no-viewpoint", room: "L-powder" });
    expect(resolveNode(duplex, "upper-puja")).toMatchObject({ note: "no-viewpoint", room: "U-puja" });
  });

  it("balcony-2 (the south balcony, no viewpoint) shows the balcony with a note", () => {
    expect(resolveNode(simplex, "balcony-2")).toEqual({ id: "S6", canonical: false, note: "no-viewpoint", room: "balcony-south" });
  });

  it("a valid alias is still rewritten (canonical false, no note)", () => {
    expect(resolveNode(duplex, "lower-bedroom-1")).toEqual({ id: "D8", canonical: false, note: null });
  });

  it("an unknown room opens the entry room with a note", () => {
    expect(resolveNode(simplex, "xyz")).toEqual({ id: "S2", canonical: false, note: "unknown" });
  });

  it("note copy names the room and the room shown", () => {
    const s6 = simplex.nodes.find((n) => n.id === "S6")!;
    expect(roomNoteText(simplex, "no-viewpoint", "balcony-south", s6)).toBe("South balcony is not shown from a viewpoint. Showing the balcony.");
    expect(roomNoteText(simplex, "unknown", undefined, simplex.nodes.find((n) => n.id === "S2")!)).toBe(
      "That room is not in this walkthrough. Showing the living and dining.");
  });
});

describe("stair labels say the way the stair goes", () => {
  it("up and down", () => {
    expect(stairLabel(0, 1)).toBe("Stair · up to the upper level");
    expect(stairLabel(1, 0)).toBe("Stair · down to the lower level");
  });
});
