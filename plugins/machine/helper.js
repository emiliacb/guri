/** The program that opens the machine: machine.swift, compiled here once, because macOS only gives machines to a program that is signed to have them. */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const RIGHTS = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>com.apple.security.virtualization</key><true/></dict></plist>
`;

/** Whether there is a compiler. `swiftc` cannot be asked: without the tools of Apple it opens a window that offers to install them. */
export const hasCompiler = () => Bun.spawnSync(["/usr/bin/xcode-select", "-p"], { stdout: "ignore", stderr: "ignore" }).success;

/** @param {string} folder where it is kept @returns {Promise<string>} */
export async function helperIn(folder) {
  const source = readFileSync(join(import.meta.dir, "machine.swift"));
  const path = join(folder, `helper-${new Bun.CryptoHasher("sha256").update(source).digest("hex").slice(0, 16)}`);
  if (existsSync(path)) return path;
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const making = mkdtempSync(join(folder, "making-"));
  try {
    writeFileSync(join(making, "machine.swift"), source);
    writeFileSync(join(making, "rights.plist"), RIGHTS);
    for (const command of [["/usr/bin/swiftc", "-O", "machine.swift", "-o", "helper"], ["/usr/bin/codesign", "--force", "--sign", "-", "--entitlements", "rights.plist", "helper"]]) {
      const ran = Bun.spawn(command, { cwd: making, stdout: "ignore", stderr: "pipe" });
      const errors = await new Response(ran.stderr).text();
      if (await ran.exited) throw new Error(`the program that opens the machine could not be made: ${errors.trim().slice(-300)}`);
    }
    renameSync(join(making, "helper"), path);
  } finally { rmSync(making, { recursive: true, force: true }); }
  return path;
}
