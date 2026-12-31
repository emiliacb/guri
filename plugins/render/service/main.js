/**
 * The program of the service. It is root, and gives the computer of each agent a user and a home of its own, where all its commands run under nono. If any
 * of that cannot be done nothing runs. It has no secret: the environment says only the hash of the token.
 */
import { execFile, spawnSync } from "node:child_process";
import { appendFileSync, chownSync, copyFileSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";

const CODE = "/opt/guri"; // only root can read where Render puts the files
const PATH = "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin";
const FIRST_UID = 20_000;
const PROTECT_MS = 240_000; // it downloads nono and opens it with a tenth of a processor

/** As the user of a computer: it writes how nono runs there, or why it cannot. */
async function protectHere(folder) {
  try {
    const { protect } = await import(join(CODE, "nono.js"));
    const guard = await protect({ ...JSON.parse(readFileSync(join(CODE, "nono.json"), "utf8")), dir: join(folder, "kept") }, folder);
    // The folder is of this user, so only Landlock closes it: a nono that starts and closes nothing is not enough.
    const { command: [name, ...args], env } = guard.wrap(["ls", folder]);
    if (spawnSync(name, args, { env }).status === 0) throw new Error("the kernel does not close the folders that nono says (Landlock)");
    return guard.wrap([]);
  } catch ({ message, passing }) { return { error: message, passing }; }
}

const failure = (message, passing) => Object.assign(new Error(message), { passing });

const users = new Map();
/** The user of a computer, with its home, and a folder that its commands cannot reach. They last until the service sleeps. */
function userOf(id) {
  if (users.has(id)) return users.get(id);
  if (!/^[0-9a-f]{24}$/.test(id)) throw failure("that is not a computer", true);
  if (process.getuid() !== 0) throw failure("Render does not run it as root, so each agent cannot have a user of its own");
  const [uid, name] = [FIRST_UID + users.size, `a${id}`];
  const [home, folder] = [`/home/${name}`, `/var/tmp/guri-${name}`];
  for (const path of [home, folder]) {
    mkdirSync(path, { mode: 0o700 });
    chownSync(path, uid, uid);
  }
  appendFileSync("/etc/passwd", `${name}:x:${uid}:${uid}::${home}:/bin/bash\n`);
  const user = { uid, home, folder, env: { PATH, HOME: home, USER: name, LOGNAME: name, SHELL: "/bin/bash", LANG: "C.UTF-8" } };
  users.set(id, user);
  return user;
}

async function make(id) {
  const { uid, home, folder, env } = userOf(id);
  const { stdout } = await promisify(execFile)(process.execPath, [join(CODE, "main.js"), folder], { uid, gid: uid, cwd: home, env, timeout: PROTECT_MS }).catch(({ code, message }) => {
    throw code === "EPERM" ? failure("Render does not let it give each agent a user of its own") : failure(`nono could not be tried: ${message}`, true);
  });
  const { error, passing, ...under } = JSON.parse(stdout);
  if (error) throw failure(error, passing);
  return { uid, home, env, under };
}

if (process.argv[2]) process.stdout.write(JSON.stringify(await protectHere(process.argv[2])));
else {
  mkdirSync(CODE, { recursive: true });
  for (const name of readdirSync(import.meta.dirname).filter((name) => /^[a-z]+\.js(on)?$/.test(name))) copyFileSync(join(import.meta.dirname, name), join(CODE, name));
  const places = new Map();
  const { serve } = await import("./serve.js");
  serve({
    hash: process.env.GURI_HASH,
    enter(id) {
      if (!places.has(id)) places.set(id, make(id).catch((error) => {
        if (error.passing) places.delete(id);
        throw error;
      }));
      return places.get(id);
    },
  }).listen(process.env.PORT ?? 10_000, "0.0.0.0");
}
