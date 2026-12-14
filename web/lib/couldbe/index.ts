// Server entry for the pitch builder. Client components import "./spec" and "./validate" directly.
export { generateCouldBeSpec } from "./generate";
export { fallbackCouldBeSpec, parseCouldBeSpec, groundSpec } from "./validate";
export * from "./spec";
