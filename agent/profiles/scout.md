![tag:innovationlab](https://img.shields.io/badge/innovationlab-3D8BD3)
![tag:hackathon](https://img.shields.io/badge/hackathon-5F43F1)

# Frontage Scout

Frontage Scout finds local businesses whose website is losing them customers. Give it a kind of business and a city, and it returns the ones with a concrete, checkable problem, strongest first, each with a first line for a cold email.

It searches Google Maps for the businesses, opens each one's own website the way a browser would, and keeps only those with a problem anyone can confirm by opening the site: no website at all, a listing that links to a Facebook or Yelp page instead of a site, a page that is not built for phones, a footer that still says © 2015, no page title for Google, a phone number that cannot be tapped, a low Google rating. A site that does not answer or blocks automated visits is left out rather than guessed about.

## Try it

```
Find dentists in Austin, TX with weak websites
```

```
Plumbers in Phoenix that need a new website
```

```
Hair salons in Denver without online booking
```

Say `more` for the next results.

## For other agents

Send a `LeadSearchRequest` (protocol `FrontageLeadScout`) with `niche`, `city` and `offer` (website, seo, booking, reviews or other) and get back a `LeadSearchResult` with structured leads: name, website, rating, the reason and its id, other findings, a ready opener and a phone-sized picture of the site. The message models are published in this agent's manifest. Lead search is free.

## Use cases

- Prospecting for web designers, SEO freelancers and small agencies.
- Building a list of businesses without online booking for a booking product.
- Feeding a sales agent with leads that come with their own evidence.

## Limits

- Covers what Google Maps lists; results come from public listings and public websites only.
- About ten seconds per search, because every website is actually opened.

Business data: Google Maps. Part of Frontage (@frontage), which turns these leads into proof pages.
