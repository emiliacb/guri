/** Keeps `guri join` open in a Linux with systemd: a service of the person, without root, which goes on when they sign out and after a restart, until this computer is disconnected. */
import { rmSync, statSync, writeFileSync } from "node:fs";
import { userInfo } from "node:os";
import { dirname, join } from "node:path";
import { folderOf, openComputer } from "./computer.js";

const SAYS_MS = 30_000; // for the service to connect
const OPENS_MS = 10_000; // for the systemd of the person, which begins with enable-linger if they have no session
const LOOK_MS = 500;
const isOn = (text) => text?.startsWith("Connected");

/** @returns {string | undefined} what it wrote, or nothing if it failed or is not there */
function ask(...command) {
  try {
    const ran = Bun.spawnSync(command, { env: { ...process.env, XDG_RUNTIME_DIR: `/run/user/${process.getuid()}` }, stderr: "ignore" }); // su and sudo do not give it
    return ran.success ? ran.stdout.toString().trim() : undefined;
  } catch {}
}
const systemctl = (...words) => ask("systemctl", "--user", ...words);

const programOf = ({ plugins }) => [process.execPath, ...(plugins.packed ? [] : [Bun.main])];
/** Whether only root can change it: one of its folders is enough to put another thing in its place. */
const isOfRoot = (path) => !statSync(path).uid && (path === "/" || isOfRoot(dirname(path)));

const unitOf = (how) => `[Unit]
Description=guri join, for ${new URL(how.url).host}
[Service]
ExecStart=:${[...programOf(how), "join", how.url, "--dir", dirname(how.plugins.own)].map((word) => JSON.stringify(word).replaceAll("%", "%%")).join(" ")}
Environment=GURI_STAYS=1
NotifyAccess=all
Restart=on-failure
RestartSec=30
RestartPreventExitStatus=203
# The machine of the agents turns off by itself, with its disks written.
KillMode=process
[Install]
WantedBy=default.target
`;

/** join/ui/open. In the window it is open while the window is. */
export async function joinHere(how) {
  if (how.call || process.platform !== "linux") return openComputer(how);
  const { print = console.log } = how;
  const folder = folderOf(how);
  const unit = `guri-${new Bun.CryptoHasher("sha256").update(folder).digest("hex").slice(0, 12)}.service`;
  return process.env.GURI_STAYS ? stay(how, print, unit, join(folder, unit)) : handOver(how, print, unit, join(folder, unit));
}

/** When this computer was disconnected: the service goes away too. */
function end(unit, path, code) {
  systemctl("disable", unit);
  rmSync(path, { force: true });
  process.exit(code);
}

/** What the service does. What it says is seen with `systemctl --user status`, and there the terminal reads it. */
async function stay(how, print, unit, path) {
  const say = (text) => {
    print(text);
    ask("systemd-notify", `--status=${text}`);
  };
  const ended = () => end(unit, path, 0);
  try { return await openComputer({ ...how, print: say, ended, openTerminal: ended }); } catch (error) { // with no token, nobody can write a code here
    say(error.message);
    throw error;
  }
}

/** What the terminal does: it connects, and then the service goes on in its place. */
async function handOver(how, print, unit, path) {
  const connected = Promise.withResolvers();
  let isHeard;
  const stop = await openComputer({ ...how, ended: () => end(unit, path, 1), print: (text) => {
    if (isHeard || !isOn(text)) return print(text);
    isHeard = true;
    connected.resolve(text);
  } });
  const said = await connected.promise;
  if (!process.getuid() && ![dirname(path), ...programOf(how)].every(isOfRoot)) { // who can change what the service of root runs is root
    print(`${said} It ends when you close this, because root does not leave running what somebody else can change: guri or its data are in a folder of another person. Run this again without sudo.`);
    return stop;
  }
  const { username } = userInfo();
  const lasts = ask("loginctl", "--no-ask-password", "enable-linger", username) !== undefined;
  writeFileSync(path, unitOf(how));
  for (const end = Date.now() + (lasts ? OPENS_MS : 0); systemctl("enable", path) === undefined; await Bun.sleep(LOOK_MS)) {
    if (Date.now() < end) continue;
    rmSync(path);
    print(`${said} It ends when you close this, because the systemd of ${username} does not answer. If this computer has systemd, sign in as ${username}, without su or sudo, and run this again.`);
    return stop;
  }
  systemctl("daemon-reload");
  await stop();
  systemctl("restart", unit);
  let now;
  for (const end = Date.now() + SAYS_MS; !isOn(now = systemctl("show", unit, "--property=StatusText", "--value")) && Date.now() < end && systemctl("is-active", unit) !== undefined; await Bun.sleep(LOOK_MS));
  if (isOn(now)) print(`Connected. Agents can run commands in this computer. You can close this: it goes on by itself${lasts ? ", also after a restart" : ` while ${username} is signed in. To go on without that, an administrator runs once: sudo loginctl enable-linger ${username}`}.`);
  else print(`This computer is not connected${now ? `: ${now}` : ""}. It tries again every 30 s, and this says how it goes: systemctl --user status ${unit}. If it cannot use /dev/kvm, and you were given permission just now, restart this computer once.`);
  print(`To take this computer out: Disconnect, in the computers of your settings in guri, or here: systemctl --user disable --now ${unit}`);
  process.exit(isOn(now) ? 0 : 1);
}
