import { describe, expect, it } from "vitest";
import { emailHref, enquiryMessage, hasRoute, normaliseEmail, normaliseWhatsapp, NO_CONTACT, parseContact, storyEnquiryMessage, validateStoryEnquiry, whatsappHref } from "@/lib/contact";

describe("enquiry contact routes", () => {
  it("normalises a WhatsApp number to digits and rejects anything that is not a plausible number", () => {
    expect(normaliseWhatsapp("+91 98765 43210")).toBe("919876543210");
    expect(normaliseWhatsapp("(91) 98765-43210")).toBe("919876543210");
    expect(normaliseWhatsapp("12345")).toBeNull();            // too short
    expect(normaliseWhatsapp("9198765432101234")).toBeNull(); // too long
    expect(normaliseWhatsapp("call us")).toBeNull();
    expect(normaliseWhatsapp(null)).toBeNull();
    expect(normaliseWhatsapp(919876543210)).toBeNull();       // numbers lose leading zeros and the plus: only strings count
  });
  it("accepts a plain email address only", () => {
    expect(normaliseEmail("sales@example.com")).toBe("sales@example.com");
    expect(normaliseEmail(" sales@example.com ")).toBe("sales@example.com");
    expect(normaliseEmail("sales@")).toBeNull();
    expect(normaliseEmail("a b@example.com")).toBeNull();
    expect(normaliseEmail("a@b.com,c@d.com")).toBeNull();     // no header injection through a list
    expect(normaliseEmail(undefined)).toBeNull();
  });
  it("treats a missing, null or malformed config as pending (no route, no link)", () => {
    expect(parseContact(null)).toEqual(NO_CONTACT);
    expect(parseContact("x")).toEqual(NO_CONTACT);
    expect(parseContact({ whatsapp: null, email: null })).toEqual(NO_CONTACT);
    expect(hasRoute(parseContact({ whatsapp: "nope", email: "nope" }))).toBe(false);
    expect(hasRoute(parseContact({ whatsapp: "+91 98765 43210" }))).toBe(true);
    expect(hasRoute(parseContact({ email: "sales@example.com" }))).toBe(true);
  });
  it("names the home in the message and states no price, area or availability", () => {
    const m = enquiryMessage({ id: "A-1204", title: "South-east 3 BHK", tower: "A", floors: [12] });
    expect(m).toContain("A-1204");
    expect(m).toContain("Tower A");
    expect(m).toContain("floor 12");
    expect(m).not.toMatch(/₹|rs\.|price|sq|available now/i);
    expect(enquiryMessage({ id: "A-1601", title: "Duplex", tower: "A", floors: [16, 17] })).toContain("floors 16-17");
    expect(enquiryMessage(null)).toContain("AMAYA");
  });
  it("builds links that carry the message and nothing else", () => {
    const msg = "Hello & welcome #1";
    expect(whatsappHref("919876543210", msg)).toBe("https://wa.me/919876543210?text=Hello%20%26%20welcome%20%231");
    expect(emailHref("sales@example.com", msg)).toBe("mailto:sales@example.com?subject=AMAYA%20enquiry&body=Hello%20%26%20welcome%20%231");
  });
});

describe("story enquiry", () => {
  it("validates name, a phone or an email, and consent, with one message per invalid field", () => {
    expect(validateStoryEnquiry({ name: "", contact: "", consent: false })).toEqual({
      name: "Enter your name.", contact: "Enter a phone number or an email address.", consent: "Tick the box so the sales team may contact you." });
    expect(validateStoryEnquiry({ name: "A", contact: "+91 98765 43210", consent: true })).toEqual({});
    expect(validateStoryEnquiry({ name: "A", contact: "a@example.com", consent: true })).toEqual({});
    expect(validateStoryEnquiry({ name: "A", contact: "12345", consent: true }).contact).toBeDefined();
  });
  it("prepares a message that keeps everything the buyer typed and states no price, area or availability", () => {
    const m = storyEnquiryMessage({ name: " Asha ", contact: " asha@example.com ", home: "Duplex" });
    expect(m).toContain("Asha");
    expect(m).toContain("asha@example.com");
    expect(m).toContain("Duplex");
    expect(m).not.toMatch(/price|₹|lakh|carpet|available/i);
    expect(storyEnquiryMessage({ name: "B", contact: "98765 43210", home: "" })).toContain("more about the homes");
  });
});
