import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const entries = [
  ["@thedevlabs-io/labd-sdk", "Labd"],
  ["@thedevlabs-io/labd-sdk/node", "filePartFromPath"],
];

for (const [specifier, name] of entries) {
  const loaded = { import: await import(specifier), require: require(specifier) };
  for (const [kind, entry] of Object.entries(loaded)) {
    if (typeof entry[name] !== "function") {
      throw new Error(`[check-exports] The ${kind} entry of ${specifier} does not export ${name}. Run pnpm build first.`);
    }
  }
}
