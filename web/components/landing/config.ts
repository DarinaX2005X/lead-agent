// Where the landing sends people, kept in one place. The short /ai/frontage address may start working
// later; when it does, change AGENT_URL here and every action on the page follows.
export const AGENT_URL = "https://asi1.ai/ai/agent1qd2xy33fwr3dw7rz07rvzm2j906rucsny7vpd0hyeyappsyn6zzs744p22q";
export const EXAMPLE_REQUEST = "I sell websites, find plumbers in Phoenix who need one";
export const SOURCE_URL = "https://github.com/DarinaX2005X/lead-agent";
// ASI:One opens the helper agents by address only; the short handle link works for Frontage alone.
export const AUDITOR_URL = "https://asi1.ai/ai/agent1qdzqdq7f53hzyvn8srqh67tpgptrhz2725m54syfakud8k7ne280kt5eryg";
// The People's Choice vote of Merry Shipmas, where Frontage is entered.
export const VOTE_URL = "https://app.merryshipmas.com/try/frontage";

// The showcase is hand-picked, never "the latest pitches": a real user's proof page belongs to them and
// is only shown here when it is added to this list by hand. Every one had a site to begin with, so each
// before-and-after has a before. The hero pitch also gives the conversation (the search it came from).
// The hero's today side is the business's real page, never an error page, since it is the first thing seen.
export const HERO_SLUG = "woV17CtJxMUU";
// The landing's short gallery (after the hero); /work shows these, then MORE_SLUGS, in this order.
export const PROOF_SLUGS = ["GlSLCbGsoh6u", "fR8CThyBeZGN", "jiIQwgiegH2g"] as const;
export const MORE_SLUGS = ["UXyaxo-Cq8VS", "gqqna_S-vjh9"] as const;
export const SHOWCASE_SLUGS = [HERO_SLUG, ...PROOF_SLUGS, ...MORE_SLUGS] as const;
