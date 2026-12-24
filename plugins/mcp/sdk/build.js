/**
 * Makes ../sdk.js, which is in the repository so the plugin works without installing anything, and LICENSE, with the one of each package
 * inside it. The SDK has the code of some packages copied into its own files: content-type is in package.json only for its license.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { dependencies } from "./package.json";

/** What checks the results of a tool against its schema, and compiles code for each one. guri only gives them to a bot as text. */
const withoutSchemas = {
  name: "without-schemas",
  setup: (build) => build.onLoad({ filter: /shimsNode\.mjs$/ }, () => ({
    loader: "js",
    contents: "export const CORS_IS_POSSIBLE = false; export class DefaultJsonSchemaValidator { getValidator() { return (data) => ({ valid: true, data }); } }",
  })),
};

const { outputs: [bundle], metafile } = await Bun.build({ entrypoints: [join(import.meta.dir, "entry.js")], minify: true, target: "bun", metafile: true, plugins: [withoutSchemas] });
const from = Object.entries(dependencies).map(([name, version]) => `${name}@${version}`).join(" ");
await Bun.write(join(import.meta.dir, "..", "sdk.js"), `/* ${from}, Apache-2.0 (sdk/LICENSE). Made by sdk/build.js */\n${(await bundle.text()).trim()}\n`);

const inputs = Object.keys(metafile.inputs).filter((path) => path.includes("node_modules/") && !path.endsWith("shimsNode.mjs"));
const packages = inputs.map((path) => path.match(/.*node_modules\/((?:@[^/]+\/)?[^/]+)/)[1]);
const copied = inputs.flatMap((path) => [...readFileSync(join(import.meta.dir, path.slice(path.indexOf("node_modules/"))), "utf8").matchAll(/^\/\/#region .*node_modules\/((?:@[^/]+\/)?[^/]+)/gm)].map(([, name]) => name));
const licenses = [...new Set([...packages, ...copied])].sort().map((name) => {
  const folder = join(import.meta.dir, "node_modules", name);
  const { version, license } = JSON.parse(readFileSync(join(folder, "package.json"), "utf8"));
  const file = readdirSync(folder).find((one) => /^licen[cs]e/i.test(one));
  if (!file) throw new Error(`${name} has no license file`);
  return `${name}@${version}, ${license}\n\n${readFileSync(join(folder, file), "utf8").trim()}\n`;
});
await Bun.write(join(import.meta.dir, "LICENSE"), licenses.join(`\n${"-".repeat(80)}\n\n`));
