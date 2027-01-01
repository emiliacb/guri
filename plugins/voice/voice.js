/** The files that the browser needs to hear, which the gateway downloads the first time that somebody does, and the language of each person. */
import { Fatal, readJson, writeWhole } from "guri";
import { existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { FILES, LANGUAGES } from "./files.js";
import { wordsOption } from "./correct.js";

export { addWord, correct, learn, removeWord } from "./correct.js";

const coming = new Map(); // by where it goes, what is being downloaded, with the `error` of one that failed until somebody is told

/** It gets its name only when it is the right one. */
async function download({ from, size, name }, path) {
  const part = `${path}.${crypto.randomUUID()}`;
  try {
    const response = await fetch(from);
    if (!response.ok) throw new Fatal(`the computer of guri could not download what hears the voice: ${new URL(from).host} answered ${response.status}. Try again later`, 502);
    const file = Bun.file(part).writer();
    const hash = new Bun.CryptoHasher("sha256");
    let got = 0;
    for await (const bytes of response.body) {
      if ((got += bytes.length) > size) break;
      hash.update(bytes);
      file.write(bytes);
      await file.flush();
    }
    await file.end();
    if (got !== size || hash.digest("hex") !== name) throw new Fatal("what hears the voice came cut, or is not what guri expected, so it was not kept. Try again later", 502);
    renameSync(part, path);
  } catch (error) {
    rmSync(part, { force: true });
    throw error instanceof Fatal ? error : new Fatal("the computer of guri could not download what hears the voice. See that it has internet, and try again", 502);
  }
}

/** GET /voice/files/:name. Who asks while it comes asks again, and two people at once wait for the same one. */
export function file({ name }, { dir }) {
  const one = FILES.find((known) => known.name === name);
  if (!one) throw new Fatal("there is no file with that name", 404);
  const path = join(dir, "voice", name);
  if (existsSync(path)) return new Response(Bun.file(path), { headers: { "content-type": "application/octet-stream" } });
  const now = coming.get(path);
  if (now?.error) {
    coming.delete(path);
    throw now.error;
  }
  if (!now) {
    const next = {};
    coming.set(path, next);
    mkdirSync(join(dir, "voice"), { recursive: true });
    download(one, path).then(() => coming.delete(path), (error) => { next.error = error; });
  }
  return new Response(null, { status: 202 });
}

const fileOf = (dir) => join(dir, "voice.json"); // the language by the holder of each person

/** GET /voice/language */
export const language = (_, { dir, holder }) => ({ language: readJson(fileOf(dir))[holder] });

/** PUT /voice/language */
export async function setLanguage({ language: chosen }, { dir, holder, call }) {
  if (chosen && !Object.hasOwn(LANGUAGES, chosen)) throw new Fatal(`the language can be ${Object.keys(LANGUAGES).join(", ")}`);
  writeWhole(fileOf(dir), JSON.stringify({ ...readJson(fileOf(dir)), [holder]: chosen || undefined }));
  await call("view/refresh", { path: "GET /settings" });
}

/** voice/reset */
export function reset({ owner }, { dir }) {
  if (existsSync(fileOf(dir))) writeWhole(fileOf(dir), JSON.stringify({ [owner]: readJson(fileOf(dir))[owner] }));
}

/** GET /voice/settings */
export async function settings(_, who) {
  const choices = [{ value: "", title: "The one of your browser" }, ...Object.entries(LANGUAGES).map(([value, title]) => ({ value, title }))];
  return { options: [
    { name: "language", type: "choice", title: "You speak", value: language(_, who).language ?? "", choices, change: { path: "PUT /voice/language", field: "language" } },
    ...await wordsOption(who),
  ] };
}
