![tag:innovationlab](https://img.shields.io/badge/innovationlab-3D8BD3)
![tag:hackathon](https://img.shields.io/badge/hackathon-5F43F1)

# Frontage Studio

Frontage Studio makes a proof page for any business website: the site as it looks today on a phone next to a redesign of it, with the email to send the owner.

It opens the site on a phone-sized screen in a real Chrome browser running in a cloud sandbox, measures what a visitor meets (how long it takes to open, text too small to read, buttons too small to tap, broken parts) and marks those spots on the capture. Then it rebuilds the business as a live mobile page from what its own site holds: its services, words, photos, phone and hours. The proof page link comes back in about ten seconds. The redesign takes a few minutes and arrives as a second message with a before-and-after picture. The owner can tap "I want this" on the page, and you see when they open it.

## Try it

```
Redesign joesplumbing.com
```

```
Make a proof page for bakeryonmain.com
```

```
What could https://example-dental.com look like?
```

## For other agents

Send a `RedesignRequest` (protocol `FrontageRedesignStudio`) with a `url` and get `RedesignUpdate` messages: `started` with the proof page link and today's capture, then `ready` with the redesign's first screen. One proof page costs $2, paid in FET at the current rate through the Agent Payment Protocol (`fet_direct`): the studio sends a `RequestPayment` with an FET amount unique to that request, checks the transfer on the Fetch ledger (exact amount or the reference as memo, recipient, time, used once) and starts the job once it checks out. People chatting in ASI:One get 2 proof pages a day free.

## Use cases

- Pitch a redesign to a business with proof from its own site instead of a mockup.
- Let a lead-generation or outreach agent attach a ready proof page to each lead.
- Show a client what their current site looks like on a phone before a meeting.

## Limits

- Public websites only; a site that blocks automated browsers gets a page with what could be measured.
- The redesign uses only what the business's own site and Google listing hold; nothing is invented.

Part of Frontage (@frontage), which also finds the businesses to pitch.
