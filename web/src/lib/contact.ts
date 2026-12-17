/*
 * Enquiry routes (decision D-10: a prefilled WhatsApp or email message, no server, nothing stored).
 * The destinations come from public/data/contact.json, so the owner can fill them in without a rebuild. Until they do, the enquiry
 * dialog says the route is pending and offers only "Copy message". A destination that fails validation is treated as missing:
 * the site never renders a broken or placeholder link.
 * Pure functions only (testable without a browser); the one fetch lives in useContact.
 */
import { useEffect, useState } from "react";

export interface ContactConfig {
  /** International number, digits only after normalising (for example "919876543210"), or null while pending. */
  whatsapp: string | null;
  /** Sales team address, or null while pending. */
  email: string | null;
}

export const NO_CONTACT: ContactConfig = { whatsapp: null, email: null };

/** "+91 98765 43210" -> "919876543210". Returns null unless the result is 8 to 15 digits (E.164 length), so a typo never becomes a link. */
export function normaliseWhatsapp(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const digits = raw.replace(/[\s()+-]/g, "");
  return /^\d{8,15}$/.test(digits) ? digits : null;
}

export function normaliseEmail(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const v = raw.trim();
  return /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]{2,}$/.test(v) ? v : null;
}

export function parseContact(raw: unknown): ContactConfig {
  if (!raw || typeof raw !== "object") return NO_CONTACT;
  const r = raw as Record<string, unknown>;
  return { whatsapp: normaliseWhatsapp(r.whatsapp), email: normaliseEmail(r.email) };
}

export interface EnquiryHome { id: string; title: string; tower: string; floors: number[] }

/** The prefilled message. It names the home and asks for details; it states no price, area or availability. */
export function enquiryMessage(home: EnquiryHome | null): string {
  if (!home) return "Hello, I would like to know more about AMAYA. Please share the details of the homes and a time when I can visit.";
  const floor = home.floors.length > 1 ? `floors ${home.floors.join("-")}` : `floor ${home.floors[0]}`;
  return `Hello, I am interested in AMAYA: ${home.title} (reference ${home.id}), Tower ${home.tower}, ${floor}. Please share the details and a time when I can visit.`;
}

export interface StoryEnquiry { name: string; contact: string; home: string }

/** The message the /story form prepares: the buyer's own words, so nothing they typed is lost. It states no price, area or availability. */
export function storyEnquiryMessage(e: StoryEnquiry): string {
  const interest = e.home ? `I am interested in the ${e.home}.` : "I would like to know more about the homes.";
  return `Hello, my name is ${e.name.trim()}. ${interest} Please contact me on ${e.contact.trim()} with the details and a time when I can visit AMAYA.`;
}

/** Validates the /story form fields. Returns one message per invalid field (empty object when valid). */
export function validateStoryEnquiry(e: { name: string; contact: string; consent: boolean }): Record<string, string> {
  const er: Record<string, string> = {};
  if (!e.name.trim()) er.name = "Enter your name.";
  const c = e.contact.trim();
  if (!normaliseEmail(c) && !normaliseWhatsapp(c)) er.contact = "Enter a phone number or an email address.";
  if (!e.consent) er.consent = "Tick the box so the sales team may contact you.";
  return er;
}

export const whatsappHref = (number: string, message: string): string => `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
export const emailHref = (address: string, message: string, subject = "AMAYA enquiry"): string =>
  `mailto:${address}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(message)}`;

/** Which routes exist right now. */
export const hasRoute = (c: ContactConfig): boolean => !!(c.whatsapp || c.email);

let cache: Promise<ContactConfig> | null = null;
/** Reads /data/contact.json once per page. A missing or malformed file means "pending" (never an error the buyer sees). */
export function useContact(): ContactConfig | null {
  const [c, setC] = useState<ContactConfig | null>(null);
  useEffect(() => {
    cache ??= fetch("/data/contact.json").then((r) => (r.ok ? r.json() : null)).then(parseContact).catch(() => NO_CONTACT);
    let live = true;
    cache.then((v) => live && setC(v));
    return () => { live = false; };
  }, []);
  return c;
}
