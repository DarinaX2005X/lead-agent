// How a business is called, as a person would write it. Pure.
// A listing name stuffed with search words ("Plumbers Near Me, Water Heater, and Plumbing Services of
// Phoenix") is not how a business is called. Its shortest consistent form: the part before the first
// comma, dash or bar.
export function stuffedName(name: string): boolean {
  return name.length > 32 || /,|\s[-–—|]\s|\bnear me\b|\b(best|top|cheap|affordable|24\/7)\b/i.test(name);
}
export function shortName(name: string): string {
  const head = name.split(/\s*(?:,|\s[-–—|]\s|\|)\s*/)[0].trim();
  return head.length >= 3 ? head : name;
}

