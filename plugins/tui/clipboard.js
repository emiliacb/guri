import { execFile } from "node:child_process";

/** @returns {Promise<void>} */
export const copy = (text) => new Promise((done, fail) => {
  const child = execFile("pbcopy", { env: { ...process.env, LC_ALL: "en_US.UTF-8" } }, (error) => error ? fail(error) : done());
  child.stdin?.on("error", () => {}); // the callback already tells
  child.stdin?.end(text);
});
