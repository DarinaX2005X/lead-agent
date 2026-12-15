// The contacts a business published on its own site, never guessed.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { contactsFromPage, describe as describeChannels, finishContacts, gatherContacts, hasDirect, outreachFor, withPhone } from "../contacts";
import type { PageFetch } from "@/lib/safe-fetch";

const HOME = `<html><body>
<nav><a href="/contact-us">Contact</a><a href="/about">About us</a></nav>
<footer>
  <a href="https://www.instagram.com/acmeplumbing/">Instagram</a>
  <a href="https://facebook.com/sharer/sharer.php?u=x">Share</a>
  <a href="https://www.facebook.com/AcmePlumbingAZ">Facebook</a>
  <a href="https://www.linkedin.com/company/acme-plumbing">LinkedIn</a>
  <a href="https://wa.me/15551234567">WhatsApp</a>
  <a href="https://wordpress.org">Powered by WordPress</a>
  <img src="logo@2x.png">
</footer></body></html>`;

const CONTACT = `<html><body><p>Write to us: <a href="mailto:office@acmeplumbing.example?subject=Hi">office@acmeplumbing.example</a></p>
<form action="/send"><input name="your-name"><input type="email" name="your-email"><textarea name="message"></textarea></form>
<script>var x = "dev@sentry.io";</script></body></html>`;

describe("published contacts", () => {
  it("reads social accounts and WhatsApp from the home page, and finds its contact page", () => {
    const r = contactsFromPage(HOME, "https://acmeplumbing.example/");
    assert.deepEqual(r.channels.map((c) => `${c.kind}:${c.value}`), ["whatsapp:+15551234567", "instagram:@acmeplumbing", "facebook:AcmePlumbingAZ", "linkedin:acme-plumbing"]);
    assert.equal(r.contactPage, "https://acmeplumbing.example/contact-us");
  });
  it("takes a published email and a contact form, never a vendor's address or a guess", () => {
    const r = contactsFromPage(CONTACT, "https://acmeplumbing.example/contact-us");
    assert.deepEqual(r.channels.map((c) => c.kind), ["email", "form"]);
    assert.equal(r.channels[0].value, "office@acmeplumbing.example");
    assert.equal(contactsFromPage("<p>No contacts here</p>", "https://acme.example/").channels.length, 0); // no info@ guessing
    assert.equal(contactsFromPage(`<form role="search"><input name="s"></form>`, "https://acme.example/").channels.length, 0); // a search box is not a contact form
  });
  it("opens the contact page only when the home page has no email or form", async () => {
    const opened: string[] = [];
    const fetcher = async (u: string): Promise<PageFetch> => (opened.push(u), { url: u, finalUrl: u, status: 200, html: CONTACT, error: null } as unknown as PageFetch);
    const c = await gatherContacts({ url: "https://acmeplumbing.example/", html: HOME }, null, 2000, fetcher);
    assert.deepEqual(opened, ["https://acmeplumbing.example/contact-us"]);
    assert.equal(c.channels[0].kind, "email");
    assert.ok(c.channels.some((x) => x.kind === "form") && c.channels.some((x) => x.kind === "instagram"));
  });
  it("with no time now, leaves the contact page for later and reads it after the answer", async () => {
    const opened: string[] = [];
    const fetcher = async (u: string): Promise<PageFetch> => (opened.push(u), { url: u, finalUrl: u, status: 200, html: CONTACT, error: null } as unknown as PageFetch);
    const now = await gatherContacts({ url: "https://acmeplumbing.example/", html: HOME }, null, 0, fetcher);
    assert.deepEqual(opened, []);
    assert.equal(now.later, "https://acmeplumbing.example/contact-us");
    assert.ok(now.channels.some((x) => x.kind === "instagram"));
    const done = await finishContacts(now, 2000, fetcher);
    assert.deepEqual(opened, ["https://acmeplumbing.example/contact-us"]);
    assert.equal(done.channels[0].kind, "email");
    assert.equal(done.later, undefined);
  });
  it("a listing that points at the business's Instagram is a channel; a phone alone is a weak one", async () => {
    const c = await gatherContacts(null, "https://instagram.com/acmecafe", 0);
    assert.equal(c.channels[0].value, "@acmecafe");
    const phoneOnly = withPhone({ channels: [], checked: [] }, "+1 555 123 4567");
    assert.equal(hasDirect(phoneOnly), false);
    assert.match(describeChannels(phoneOnly), /phone only/);
    assert.equal(withPhone(null, null).length, 0);
  });
  it("takes nothing hostile: handles, emails and phones are checked, links are rebuilt, markdown is escaped", () => {
    const hostile = `<a href="https://instagram.com/x](javascript:alert(1))">a</a>
      <a href="https://www.facebook.com/%5Bfree%5D(https://evil.example)">b</a>
      <a href="https://linkedin.com/company/a%0Ab">c</a>
      <a href="javascript:alert(1)">d</a>
      <a href="mailto:a](https://evil.example)@x.com">e</a>
      <a href="mailto:evil@x.com%0A[click](https://evil.example)">f</a>
      <a href="https://wa.me/1(555)[x]">g</a>
      <a href="https://instagram.com/good_handle.1">h</a>`;
    const r = contactsFromPage(hostile, "https://acme.example/");
    assert.deepEqual(r.channels.map((c) => `${c.kind}:${c.value}`), ["instagram:@good_handle.1"]);
    for (const c of r.channels) assert.match(c.url ?? "", /^https:\/\/instagram\.com\/good_handle\.1$/);
    const line = describeChannels(withPhone({ channels: [{ kind: "form", value: "Contact form", url: "https://acme.example/contact" }], checked: [] }, "+1 (555) [123]*_ 4567\n[x](y)"));
    assert.doesNotMatch(line, /\[x\]\(y\)/);
    assert.ok(line.includes("1 555 123 4567"), line);
    // a stored channel that somehow carries markdown still prints inert
    const forged = describeChannels([{ kind: "instagram", value: "@a](https://evil.example)", url: "javascript:alert(1)" }]);
    assert.doesNotMatch(forged, /\]\(https:\/\/evil/);
    assert.doesNotMatch(forged, /\(javascript:/);
  });
  it("drafts the first message for the best channel with the public link", () => {
    const form = outreachFor({ kind: "form", value: "Contact form", url: "https://acme.example/contact" }, { name: "Acme", pageUrl: "https://x.example/p/abc", finding: "The footer still says © 2014", signer: "Dana", email: null })!;
    assert.match(form.text, /https:\/\/x\.example\/p\/abc/);
    assert.equal(form.channel, "Contact form");
    const mail = outreachFor({ kind: "email", value: "a@acme.example", url: "mailto:a@acme.example" }, { name: "Acme", pageUrl: "https://x.example/p/abc", finding: null, signer: null, email: { subject: "S", body: "B https://x.example/p/abc" } })!;
    assert.equal(mail.channel, "Email to a@acme.example");
    assert.match(mail.text, /^Subject: S/);
  });
});

it("reads only published dial links, excluding numbers in comments, scripts and prose", () => {
  const links = contactsFromPage(
    '<!-- <a href="tel:1122334455"> --><script>let t = "tel:123456789"</script>Order 12345678' +
    '<a href="tel:1234567?foo=1">Bad</a><a href="tel:+1 (480) 555-0110">Call</a>', "https://example.com"
  );
  assert.deepEqual(links.channels, [{ kind: "phone", value: "+1 (480) 555-0110", url: "tel:+14805550110" }]);
});
