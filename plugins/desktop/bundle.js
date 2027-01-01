/** macOS only lets an app notify or hear, and gives it a name in the menu bar, if its program is inside a signed .app. */
import { copyFileSync, existsSync, mkdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";

const plist = (program) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleIdentifier</key><string>guri.desktop</string>
  <key>CFBundleName</key><string>guri</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleExecutable</key><string>${program}</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSMicrophoneUsageDescription</key><string>guri writes what you say. Your voice never leaves your computer.</string>
</dict></plist>
`;

/**
 * The same program inside an app next to it, which is made again when the program is newer.
 * @param {string} program
 * @returns {string} the one to open. Without the app everything works but the notifications
 */
export function bundled(program) {
  if (process.platform !== "darwin") return program;
  const app = join(dirname(program), "guri.app");
  const inside = join(app, "Contents", "MacOS", basename(program));
  if (existsSync(inside) && statSync(inside).mtimeMs >= statSync(program).mtimeMs) return inside;
  const making = `${app}.${process.pid}`; // whole or not at all, and never over the one that is open
  try {
    mkdirSync(join(making, "Contents", "MacOS"), { recursive: true });
    writeFileSync(join(making, "Contents", "Info.plist"), plist(basename(program)));
    copyFileSync(program, join(making, "Contents", "MacOS", basename(program)));
    if (Bun.spawnSync(["/usr/bin/codesign", "--force", "--sign", "-", making]).exitCode) return program;
    rmSync(app, { recursive: true, force: true });
    renameSync(making, app);
    return inside;
  } catch {
    return program;
  } finally {
    rmSync(making, { recursive: true, force: true });
  }
}
