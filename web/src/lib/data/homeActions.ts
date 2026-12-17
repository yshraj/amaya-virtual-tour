/*
 * The actions on a home's card, in one order, with one naming rule: verb + object ("Open the floor plan"), and Back names its level.
 * Pure: the panel renders what this returns, so the rules can be tested without a browser.
 * An action appears only when the thing it opens exists. Exactly one action is primary.
 */

export type HomeActionId = "plan" | "outlook" | "sheet" | "enquire" | "back";
export interface HomeAction { id: HomeActionId; label: string; tone: "primary" | "secondary" | "tertiary"; href?: string }

export const HOME_ACTION_LABEL = {
  plan: "Open the floor plan",
  outlook: "View from this home",
  sheet: "Open the official sales plan",
  enquire: "Enquire about this home",
} as const;

export interface HomeActionInput {
  hasPlan: boolean;
  hasOutlook: boolean;
  /** Public path of an official sheet that opens in a new tab, or null. */
  sheetHref: string | null;
  /** The floor the home was reached from (Back returns there), or null when there is none. */
  backLevel: number | null;
}

export function homeActions(i: HomeActionInput): HomeAction[] {
  const lead: HomeActionId = i.hasPlan ? "plan" : i.hasOutlook ? "outlook" : "enquire";
  const out: HomeAction[] = [];
  if (i.hasPlan) out.push({ id: "plan", label: HOME_ACTION_LABEL.plan, tone: lead === "plan" ? "primary" : "secondary" });
  if (i.hasOutlook) out.push({ id: "outlook", label: HOME_ACTION_LABEL.outlook, tone: lead === "outlook" ? "primary" : "secondary" });
  if (i.sheetHref) out.push({ id: "sheet", label: HOME_ACTION_LABEL.sheet, tone: "secondary", href: i.sheetHref });
  // Enquire is in the header on every screen and carries the chosen home, so the card repeats it only when it has nothing else to lead with.
  if (lead === "enquire") out.push({ id: "enquire", label: HOME_ACTION_LABEL.enquire, tone: "primary" });
  if (i.backLevel !== null) out.push({ id: "back", label: `Back to floor ${i.backLevel}`, tone: "tertiary" });
  return out;
}
