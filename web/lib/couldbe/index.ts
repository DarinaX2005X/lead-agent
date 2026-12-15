// Server entry for the could-be spec (the safe page's design and the stored studio page). Pages are made
// by the studio (lib/studio); client components import "./spec" and "./validate" directly.
export { fallbackCouldBeSpec, parseCouldBeSpec, groundSpec } from "./validate";
export * from "./spec";
