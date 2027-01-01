/** What a machine on Linux needs besides what is in it: a kernel that lets this person make one, and Firecracker, which makes it. relay.js runs it. */
import { dlopen } from "bun:ffi";
import { closeSync, openSync, readFileSync, statSync } from "node:fs";
import { userInfo } from "node:os";

const KVM = "/dev/kvm";
const CREATE_VM = 0xAE01; // of ioctl, in linux/kvm.h
const MAX_PROCESSORS = 64;
const VERSION = "v1.19.0";
const NAMES = { x64: "x86_64", arm64: "aarch64" };
const FILES = {
  x64: { size: 7_848_623, sha256: "400ed33374acad0ab938d0462bfcc4b86a972ea0ae36c8caaab2cf9dc9df5d4a" },
  arm64: { size: 7_749_828, sha256: "73ff6d342a3a318c8c233325dbcbc422ee40713ea174d53c190bf76cd2f6d19d" },
};

/** @returns {import("./downloads.js").Wanted} */
export const release = (arch) => ({ name: "firecracker.tgz", url: `https://github.com/firecracker-microvm/firecracker/releases/download/${VERSION}/firecracker-${VERSION}-${NAMES[arch]}.tgz`, ...FILES[arch] });
/** Its program, from its release. */
export async function programIn(path) {
  const [program] = (await new Bun.Archive(readFileSync(path)).files(`*/firecracker-${VERSION}-${NAMES[process.arch]}`)).values();
  return program.bytes();
}

/** What an administrator has to do once for this person to use it. */
function howToEnter(kvm) {
  const { gid, mode } = statSync(kvm);
  const { username } = userInfo();
  const group = gid && (mode & 0o060) === 0o060 && readFileSync("/etc/group", "utf8").split("\n").map((line) => line.split(":")).find(([, , id]) => Number(id) === gid)?.[0];
  return group ? `An administrator runs once: sudo usermod -aG ${group} ${username}. Then sign out, sign in and open guri again` : `An administrator has to let ${username} read and write it`;
}

/** Makes one that has nothing: the file is there also where the processor cannot. @returns whether it could */
function makeOne(kvm) {
  let libc;
  try { libc = dlopen("libc.so.6", { ioctl: { args: ["i32", "u64", "u64"], returns: "i32" } }); } catch { throw Object.assign(new Error("no glibc"), { code: "GLIBC" }); }
  const file = openSync(kvm, "r+");
  const made = libc.symbols.ioctl(file, CREATE_VM, 0);
  for (const one of [file, made]) if (one >= 0) closeSync(one);
  libc.close();
  return made >= 0;
}

let can; // once it can it is not looked at again: it is asked for each command
/** Why there can be no machine here, or nothing. The tests say another computer. */
export function lacks({ arch = process.arch, kvm = KVM, make = makeOne, isWindows = Boolean(process.env.WSL_DISTRO_NAME) } = {}) {
  if (can) return;
  if (!FILES[arch]) return "it cannot run agents: it needs a processor of x86-64 or Arm64";
  try { can = make(kvm); } catch ({ code }) {
    if (code === "GLIBC") return "it cannot run agents: it needs a Linux with glibc";
    if (code === "EACCES" || code === "EPERM") return `guri needs permission to use ${kvm}. ${howToEnter(kvm)}`;
  }
  if (!can && isWindows) return "Windows does not let its Linux make virtual machines here: it needs Windows 11, and a .wslconfig that does not turn off nestedVirtualization";
  if (!can) return "this computer cannot make virtual machines: turn on virtualization in its BIOS, or in the settings of the server that it runs in";
}

/** What Firecracker is told, with the paths from the folder where it runs. */
export const configOf = ({ disks, seed, processors, memory }) => ({
  // With no console and no port for one, a root inside has nowhere to write without end. Its processor has no other way to turn off than `reboot`.
  "boot-source": { kernel_image_path: "kernel", initrd_path: "initrd", boot_args: "reboot=k panic=1 root=/dev/vda1 rw 8250.nr_uarts=0" },
  drives: [...disks, seed].filter(Boolean).map((path, i) => ({ drive_id: `disk${i}`, path_on_host: path, is_root_device: false, is_read_only: path === seed, cache_type: "Writeback" })), // by default what Linux says that is saved is not
  "machine-config": { vcpu_count: Math.min(processors, MAX_PROCESSORS), mem_size_mib: Math.floor(memory / 1_048_576) },
  vsock: { guest_cid: 3, uds_path: "vsock" },
  entropy: {},
});
