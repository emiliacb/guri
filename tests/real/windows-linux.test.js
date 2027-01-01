/** The Linux that guri has in Windows, in a container: with no network, no virtual machines and no Windows. It needs the image guri-wsl, which app.yml makes. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { SPEAKS } from "../../plugins/desktop/window.js";

const docker = (...args) => Bun.spawnSync(["docker", ...args], { stdout: "pipe", stderr: "pipe" });
const isHere = Boolean(process.env.CI) || Boolean(Bun.which("docker")) && docker("image", "inspect", "guri-wsl").exitCode === 0;
const on = test.skipIf(!isHere);

const FIRST = "You are the first one here";
const READY = JSON.stringify({ ready: true, speaks: SPEAKS, rubric: false });
let box;
/** What a script says there, which has to go well. */
function run(user, script) {
  const { exitCode, stdout, stderr } = docker("exec", "--user", user, "--workdir", "/home/guri", box, "sh", "-c", script);
  expect({ script, exitCode, errors: exitCode ? `${stderr}` : "" }).toEqual({ script, exitCode: 0, errors: "" });
  return `${stdout}`.trim();
}
/** The programs that stay. guri has a guard that ends by itself a second after it. */
const left = () => run("root", "sleep 2; find /proc -maxdepth 1 -user guri -name '[0-9]*' -exec cat {}/comm ';'");

beforeAll(() => {
  if (!isHere) return;
  const { exitCode, stdout, stderr } = docker("run", "--detach", "--init", "--network", "none", "guri-wsl", "sleep", "infinity");
  expect(exitCode, `${stderr}`).toBe(0);
  box = `${stdout}`.trim();
  run("root", `cat > /key.js <<'X'
const one = { service: "guri", name: "try" };
if (process.argv.at(-1) === "set") await Bun.secrets.set({ ...one, value: "kept" });
else console.log(await Bun.secrets.get(one));
process.exit(0);
X
echo 'await Bun.sleep(8_000); process.exit(0);' > /machine.js`);
}, 60_000);
afterAll(() => { if (box) docker("rm", "--force", box); });

on("it gets ready in a computer with no virtual machines, and sees the Downloads of Windows", () => {
  const downloads = "/mnt/c/José O'Brien & Co/Downloads";
  run("root", `test ! -e /dev/kvm && mkdir -p "${downloads}" && echo "${downloads}" | guri-ready`);
  expect(run("guri", "readlink Downloads")).toBe(downloads);
  run("root", "echo /mnt/z/none | guri-ready"); // and a disk that is not there changes nothing
  expect(run("guri", "readlink Downloads")).toBe(downloads);
  expect(run("root", "cat /etc/wsl.conf")).toContain("default = guri");
});

on("it opens, keeps a key for the next time, and leaves nothing when it closes", async () => {
  for (const what of ["set", "get"]) {
    const guri = Bun.spawn(["docker", "exec", "--interactive", "--user", "guri", "--workdir", "/home/guri", box, "guri-open"], { stdin: "pipe", stdout: "pipe", stderr: "pipe" });
    guri.stdin.write(`${READY}\n`);
    await guri.stdin.flush();
    const from = guri.stdout.getReader();
    let said = "";
    const hear = async (text) => {
      while (!said.includes(text)) {
        const { done, value } = await from.read();
        if (done) break;
        said += new TextDecoder().decode(value);
      }
      expect(said).toContain(text);
    };
    await hear(FIRST);
    expect(run("guri", "flock --nonblock /home/guri true || echo busy")).toBe("busy"); // an update would wait
    const key = run("guri", `export "$(tr '\\0' '\\n' < $(grep -lx gnome-keyring-d /proc/[0-9]*/comm | head -1 | sed s/comm/environ/) | grep ^DBUS_SESSION_BUS_ADDRESS=)"; guri run-file /key.js ${what}`);
    expect(key).toBe(what === "get" ? "kept" : "");
    await guri.stdin.end();
    await hear('\n{"ended":0}\n');
    expect([await guri.exited, left()]).toEqual([0, ""]);
  }
}, 120_000);

on("with the window gone it waits for the machine of the agents, and then ends", () => {
  // Nobody reads what it says, and its input ends, while another program of guri goes on.
  expect(run("guri", `mkfifo in out
    (guri-open < in > out 2>&1; echo ended > end) &
    exec 5> in; echo '${READY}' >&5; grep -m 1 -q '${FIRST}' < out
    guri run-file /machine.js 5>&- & exec 5>&-
    sleep 5; flock --nonblock /home/guri true || echo busy; cat end 2>/dev/null
    wait; flock --nonblock /home/guri true && cat end`)).toBe("busy\nended");
  expect(left()).toBe("");
}, 60_000);
