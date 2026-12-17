"use client";

import { useState } from "react";
import Dialog from "@/components/ui/Dialog";
import { typeLabel } from "@/lib/data/rules";
import { homeName } from "@/components/plan/PlanView";
import type { UnitInfo } from "@/lib/data/register";
import { emailHref, enquiryMessage, hasRoute, useContact, whatsappHref, type EnquiryHome } from "@/lib/contact";

const homeOf = (u: UnitInfo): EnquiryHome => ({ id: u.id, title: `${homeName(u)} ${typeLabel(u)}`, tower: u.tower, floors: u.levels });

/**
 * Enquire (D-10): a message that already names the home, sent from the buyer's own WhatsApp or email app.
 * The site sends nothing and stores nothing. A route appears only when public/data/contact.json holds a valid value for it;
 * until then the dialog says so plainly and offers "Copy message", never a dead link.
 */
export default function Enquire({ u, onClose }: { u: UnitInfo | null; onClose: () => void }) {
  const contact = useContact();
  const [copied, setCopied] = useState(false);
  const message = enquiryMessage(u ? homeOf(u) : null);
  const copy = () => { navigator.clipboard?.writeText(message).then(() => setCopied(true), () => setCopied(false)); };
  const ready = contact !== null;
  const routed = ready && hasRoute(contact);
  return (
    <Dialog label={u ? "Enquire about this home" : "Enquire about AMAYA"} onClose={onClose} className="enquire">
      <h2>{u ? "Enquire about this home" : "Enquire about AMAYA"}</h2>
      {u && <p className="enq-home">{typeLabel(u)} <span className="enq-ref">Tower {u.tower} · {u.levels.length > 1 ? `floors ${u.levels.join("–")}` : `floor ${u.levels[0]}`} · {u.id}</span></p>}
      <p className="enq-label sr-only" id="enq-msg-label">Your message</p>
      <p className="enq-message" aria-labelledby="enq-msg-label">{message}</p>
      <div className="actions enq-actions">
        {ready && contact.whatsapp && <a className="btn" href={whatsappHref(contact.whatsapp, message)} target="_blank" rel="noopener noreferrer" data-autofocus>Message on WhatsApp<span className="sr-only"> (opens in a new tab)</span></a>}
        {ready && contact.email && <a className={`btn${contact.whatsapp ? " btn-ghost" : ""}`} href={emailHref(contact.email, message)} data-autofocus={contact.whatsapp ? undefined : true}>Send by email</a>}
        <button className={`btn${routed ? " btn-ghost" : ""}`} onClick={copy} data-autofocus={ready && !routed ? true : undefined}>{copied ? "Message copied" : "Copy message"}</button>
        <button className="btn btn-tertiary enq-close" onClick={onClose}>Close</button>
      </div>
      {ready && !routed && (
        <p className="enq-pending" role="status" data-testid="enquire-pending">This is a prototype, so no sales WhatsApp or email is connected. Copy the message to keep it; nothing is sent from this page.</p>
      )}
      {routed && <p className="enq-pending">Your own app opens with this message. Nothing is sent or stored by this site.</p>}
    </Dialog>
  );
}
