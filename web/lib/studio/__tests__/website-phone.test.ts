import assert from "node:assert/strict";
import { it } from "node:test";
import { websitePhone } from "../website-phone";
import { slotsOf } from "@/lib/couldbe/slots";
import { renderPage, toTemplate } from "@/lib/couldbe/html";

const number = "520.555.0123";
const fact = (phone: string) => ({
  id: "phone_not_tappable", title: "", meaning: "", at: null, weight: 0.68,
  fact: phone + " is plain text on the page, not a call link.",
});
const site = { inventory: null, site_text: "Fax: 520.555.0190\nPhone: " + number, readings: [fact(number)] };

it("keeps the audited call action in a redesign even when listing details expire", () => {
  const tpl = toTemplate('<a href="{{tel}}">{{phone}}</a>').tpl;
  const data = slotsOf({ name: "Practice", phone: websitePhone(site) });
  assert.match(renderPage(tpl, data).body, /href="tel:5205550123"[^>]*>520\.555\.0123</);
  assert.equal(websitePhone({ ...site, readings: null }), null);
});

it("rejects a different site, partial number, conflicting findings or malformed evidence", () => {
  for (const site_text of [null, "Tel: 520.555.0101", number + "4", "0" + number])
    assert.equal(websitePhone({ ...site, site_text }), null);
  assert.equal(websitePhone({ ...site, readings: [...site.readings, fact("520.555.0190")] }), null);
  for (const bad of ["1234", "+777 520.555.0123", "tel:5205550123", "520.555.0123;ext=9"])
    assert.equal(websitePhone({ ...site, site_text: bad, readings: [fact(bad)] }), null);
});
