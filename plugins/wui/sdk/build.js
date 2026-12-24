/** Makes ../sdk.js, which is in the repository so the web opens without installing anything. */
import { join } from "node:path";
import { dependencies } from "./package.json";

const { outputs: [bundle] } = await Bun.build({ entrypoints: [join(import.meta.dir, "entry.js")], minify: true, target: "browser", define: { "process.env.NODE_ENV": '"production"' } });
const from = Object.entries(dependencies).map(([name, version]) => `${name}@${version}`).join(" ");
await Bun.write(join(import.meta.dir, "..", "sdk.js"), `/* ${from}, Apache-2.0 (sdk/LICENSE). Made by sdk/build.js */\n${(await bundle.text()).trim()}\n`);
