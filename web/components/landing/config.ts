// Where the landing sends people, kept in one place. The short /ai/frontage address may start working
// later; when it does, change AGENT_URL here and every action on the page follows.
export const AGENT_URL = "https://asi1.ai/ai/agent1qd2xy33fwr3dw7rz07rvzm2j906rucsny7vpd0hyeyappsyn6zzs744p22q";
export const EXAMPLE_REQUEST = "I sell websites, find plumbers in Phoenix who need one";
export const SOURCE_URL = "https://github.com/DarinaX2005X/lead-agent";

// The showcase is hand-picked, never "the latest pitches": a real user's proof page belongs to them and
// is only shown here when it is added to this list by hand. Every one had a site to begin with, so each
// before-and-after has a before. The hero pitch also gives the conversation (the search it came from).
export const HERO_SLUG = "8uO4yEEBZN-M";
// The landing's short gallery (after the hero), and /work shows the whole list in this order.
export const PROOF_SLUGS = ["GlSLCbGsoh6u", "woV17CtJxMUU"] as const;
export const SHOWCASE_SLUGS = [HERO_SLUG, ...PROOF_SLUGS] as const;
