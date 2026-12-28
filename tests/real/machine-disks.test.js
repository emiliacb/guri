/** The Linux machine of the agents, turned on and off many times with work in its disks, and once cut in the middle of a write. Another Linux then looks at copies of them, and at what the kernel said in each start. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, openSync, closeSync, readFileSync, readdirSync, truncateSync, writeFileSync, writeSync } from "node:fs";
import { join } from "node:path";
import { newFolder } from "../folders.js";
import { PROGRAMS, giveFiles, helpersOf } from "../machine-files.js";
import { createData, until } from "../setup.js";

const isHere = process.platform === "darwin" && process.arch === "arm64";
const STARTS = 20;
const CUT = 10; // the start that is cut
const SYSTEM_AT = 262_144 * 512; // where the partition of the system begins in its disk
const dir = createData();
let machine;

async function runs(script, seconds = 60) {
  const { output, errors, code } = await machine.run({ command: ["/bin/bash", "-c", `set -e; ${script}`], seconds }, { dir, bot: "guri", channel: 1, person: "emilia", call: async (path) => path === "agent/programs" ? PROGRAMS : undefined });
  if (code) throw new Error(`it ended with ${code}: ${output} ${errors}`);
  return output.trim();
}

beforeAll(async () => {
  if (!isHere) return;
  machine = await import("../../plugins/machine/machine.js");
  await giveFiles(dir);
  machine.LINUX.idleSeconds = 3;
}, 60_000);
afterAll(async () => { if (machine) await machine.reset({ copy: newFolder() }, { dir }); }, 60_000);

const GIT = "git -c user.name=test -c user.email=test@example.com";
const WORK = (n) => `mkdir -p ~/repo; cd ~/repo; git init -q; [ ! -e ~/sums ] || sha256sum --check --quiet ~/sums; git fsck --strict 2>&1 | grep -v '^notice' || true
  git rev-list --count --all; head -c 20000000 /dev/urandom > file${n % 4}; ${GIT} add -A; ${GIT} commit -qm "${n}"; sha256sum "$PWD"/file* > ~/sums; sync`;

/** What a new Linux says of copies of the disks. */
async function look() {
  const folder = newFolder();
  const [from, seed] = [join(dir, "machine"), join(folder, "seed")];
  mkdirSync(seed);
  const system = readdirSync(from).find((name) => name.startsWith("system-"));
  const sh = (...command) => {
    const { exitCode, stderr } = Bun.spawnSync(command);
    if (exitCode) throw new Error(`${command[0]}: ${stderr}`);
  };
  sh("/bin/cp", "-c", join(from, "homes.raw"), join(folder, "homes.raw"));
  sh("/bin/cp", "-c", join(from, system), join(folder, "system.raw"));
  sh("/usr/bin/tar", "-xJf", join(from, "downloads", "image.tar.xz"), "-C", folder);
  const disk = openSync(join(folder, "system.raw"), "r+");
  writeSync(disk, Buffer.alloc(34 * 512), 0, 34 * 512, 0); // without its partitions, or it would be started in place of the new one, which has the same names
  closeSync(disk);
  writeFileSync(join(folder, "out.raw"), "");
  truncateSync(join(folder, "out.raw"), 1_048_576);
  writeFileSync(join(seed, "meta-data"), "instance-id: look\ndsmode: local\n");
  writeFileSync(join(seed, "network-config"), "version: 2\nethernets: {}\n");
  writeFileSync(join(seed, "look.sh"), `export PATH=/usr/sbin:/usr/bin:/sbin:/bin
e2fsck -fn /dev/disk/by-id/virtio-homes; echo "homes: $?"
loop=$(losetup --find --show --read-only --offset ${SYSTEM_AT} /dev/disk/by-id/virtio-system)
e2fsck -fn "$loop"; echo "system: $?"
mkdir /run/system; mount -o ro,noload "$loop" /run/system
said() { journalctl --quiet --no-pager --directory /run/system/var/log/journal "$@"; }
echo "starts: $(said --list-boots | grep -c .)"
echo "recovered: $(said _TRANSPORT=kernel | grep -c 'EXT4-fs.*recovery complete')"
said _TRANSPORT=kernel | grep -iE 'panic|EXT4-fs (error|warning)|I/O error|corrupt|BUG:|Oops|hung task|blocked for more' | grep -vE 'Command line|journald.*uncleanly shut down' | sed 's/^/wrong: /'
echo over
`);
  writeFileSync(join(seed, "user-data"), `#cloud-config
bootcmd:
  - systemctl mask systemd-networkd-wait-online.service
runcmd:
  - [sh, -c, "mkdir -p /run/seed && mount -o ro /dev/disk/by-label/cidata /run/seed && sh /run/seed/look.sh > /run/out 2>&1; dd if=/run/out of=/dev/disk/by-id/virtio-out conv=fsync; systemctl poweroff"]
`);
  sh("/usr/bin/hdiutil", "makehybrid", "-quiet", "-iso", "-joliet", "-default-volume-name", "cidata", "-o", join(folder, "seed.iso"), seed);
  const { helperIn } = await import("../../plugins/machine/helper.js");
  const program = Bun.spawn([await helperIn(from), JSON.stringify({ socket: join(folder, "s"), disks: ["disk", "homes", "system", "out"].map((name) => join(folder, `${name}.raw`)), seed: join(folder, "seed.iso"), saved: join(folder, "efi"), processors: 4, memory: 2 * 1_073_741_824, idle: 400 })], { stderr: "pipe" });
  const stop = setTimeout(() => program.kill("SIGKILL"), 300_000);
  await program.exited;
  clearTimeout(stop);
  return readFileSync(join(folder, "out.raw"), "utf8").replaceAll("\0", "");
}

test.skipIf(!isHere)(`${STARTS} starts leave no disk broken, also when one is cut in the middle of a write`, async () => {
  for (let n = 1; n <= STARTS; n++) {
    expect(await runs(WORK(n))).toBe(String(n - 1)); // all the commits of before, and nothing that git fsck says
    if (n === CUT) {
      const cut = runs("while :; do head -c 50000000 /dev/urandom > ~/noise; done").catch(({ message }) => message);
      await Bun.sleep(3_000);
      process.kill(Number(helpersOf(dir)), "SIGKILL");
      expect(await cut).toContain("stopped in the middle");
    }
    await until(() => !helpersOf(dir), `it turns off after the start ${n}`, 90_000);
  }
  const said = await look(); // the journal says that it was cut once, as it was
  console.log(said);
  expect(said).toContain("homes: 0\n");
  expect(said).toContain("system: 0\n");
  expect(Number(/starts: (\d+)/.exec(said)?.[1])).toBeGreaterThanOrEqual(STARTS);
  expect(said).not.toContain("wrong:");
  expect(said).toContain("over");
}, 1_800_000);
