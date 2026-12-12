import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const entries = {
  import: await import("@thedevlabs-io/labd"),
  require: require("@thedevlabs-io/labd"),
};

for (const [kind, entry] of Object.entries(entries)) {
  if (typeof entry.Labd !== "function") {
    throw new Error(`[check-exports] The ${kind} entry does not export Labd. Run pnpm build first.`);
  }
}
