/** How loaded a computer is, so every one can say it the same way. LOAD reads it from inside a Linux machine or container, and loadHere() in this one. */
import { readFileSync, statfsSync } from "node:fs";
import { cpus, freemem, homedir, totalmem } from "node:os";

/** The limit of each measure, so a computer that hangs leaves the others theirs: src/overview.js gives all of a host 4 s. */
export const LOAD_MS = 3_000;

/** A bash script. In a container, as some services give, the files of cgroup are its own ones, and /proc has the ones of the whole computer. Its disk is only said if it is its own. */
export const LOAD = `
group=/sys/fs/cgroup
busy() { if [ -r $group/memory.current ]; then awk '/^usage_usec/{print $2}' $group/cpu.stat; else awk -v hz="$(getconf CLK_TCK)" '/^cpu /{printf "%.0f", ($2+$3+$4+$7+$8+$9)*1000000/hz}' /proc/stat; fi; }
a=$(busy); from=$(date +%s%N); sleep 0.5; b=$(busy); to=$(date +%s%N)
cores=$(nproc)
[ -r $group/cpu.max ] && cores=$(awk -v all="$cores" '{print $1 == "max" ? all : $1 / $2}' $group/cpu.max)
awk -v used="$((b - a))" -v ns="$((to - from))" -v cores="$cores" 'BEGIN { print "cpu", used * 1000 / ns / cores }'
if [ -r $group/memory.current ]; then
  total=$(cat $group/memory.max)
  [ "$total" = max ] && total=$(awk '/^MemTotal/{printf "%.0f", $2 * 1024}' /proc/meminfo)
  echo memory "$(( $(cat $group/memory.current) - $(awk '/^inactive_file /{print $2}' $group/memory.stat) ))" "$total"
else
  awk '/^MemTotal/{total=$2} /^MemAvailable/{free=$2} END { printf "memory %.0f %.0f\\n", (total - free) * 1024, total * 1024 }' /proc/meminfo
fi
awk '$2 == "/" && $3 == "overlay" {exit 1}' /proc/mounts && df -Pk "$HOME" | awk 'NR == 2 { printf "disk %.0f %.0f\\n", $3 * 1024, ($3 + $4) * 1024 }'
`;

/** What the script printed. What it could not read is not there. */
export function loadOf(output = "") {
  const read = Object.fromEntries(output.trim().split("\n").map((line) => line.split(" ")).map(([name, ...numbers]) => [name, numbers.map(Number)]));
  const pair = ([used, total] = []) => used >= 0 && total > 0 ? [used, total] : undefined;
  return { cpu: read.cpu?.[0] >= 0 ? Math.min(1, read.cpu[0]) : undefined, memory: pair(read.memory), disk: pair(read.disk) };
}

const LOAD_EVERY_MS = 5_000;
const CPU_MS = 500; // between the two readings of the processor, which alone say what it did since the computer started
let measured = { at: 0, load: undefined };

/** Bytes used of the memory. What the system only keeps for later, like the files that it read, is free. */
function usedMemory() {
  try {
    if (process.platform === "darwin") {
      const said = Bun.spawnSync(["vm_stat"]).stdout.toString();
      const pages = (name) => Number(said.match(new RegExp(`${name}:\\s+(\\d+)`))[1]);
      return (pages("Pages wired down") + pages("Pages active") + pages("Pages occupied by compressor")) * Number(said.match(/page size of (\d+)/)[1]);
    }
    return totalmem() - Number(readFileSync("/proc/meminfo", "utf8").match(/^MemAvailable:\s+(\d+)/m)[1]) * 1024;
  } catch {
    return totalmem() - freemem();
  }
}

/** What the processors have been busy, and all the time that they counted. */
function cpuTimes() {
  let [busy, all] = [0, 0];
  for (const { times: { user, nice, sys, irq, idle } } of cpus()) [busy, all] = [busy + user + nice + sys + irq, all + user + nice + sys + irq + idle];
  return [busy, all];
}

async function readLoad() {
  const [busy, all] = cpuTimes();
  await Bun.sleep(CPU_MS);
  const [busyThen, allThen] = cpuTimes();
  let disk;
  try {
    const { blocks, bfree, bavail, bsize } = statfsSync(homedir());
    disk = [(blocks - bfree) * bsize, (blocks - bfree + bavail) * bsize];
  } catch {}
  return { cpu: allThen > all ? (busyThen - busy) / (allThen - all) : undefined, memory: [usedMemory(), totalmem()], disk };
}

/** How loaded this computer is now, as loadOf() says it of a machine. @returns {Promise<object>} */
export function loadHere() {
  if (Date.now() - measured.at >= LOAD_EVERY_MS) measured = { at: Date.now(), load: readLoad() };
  return measured.load;
}
