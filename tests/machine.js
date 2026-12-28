/** The Linux machine without Linux: the programs of the agents run on this computer, in a folder of the data for each one. What the real one closes is in tests/real. */
import { mkdirSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { serve } from "../plugins/machine/guest/serve.js";
import { newFolder } from "./folders.js";

/** @param {any} linux `LINUX` of the plugin @param {string} [system] what its Linux says of its disk @returns {{ opened: string[], on: () => boolean, close: () => void }} `opened` are the folders of data of the ones that were opened */
export function openMachine(linux, system) {
  const real = { ...linux };
  const servers = new Map();
  const opened = [];
  const paths = new Map();
  Object.assign(linux, {
    lacks: () => undefined,
    isMade: () => true,
    socketOf(dir) {
      if (!paths.has(dir)) paths.set(dir, join(newFolder(), "s"));
      return paths.get(dir);
    },
    async open(dir) {
      opened.push(dir);
      const off = async () => {
        servers.get(dir)?.close();
        servers.delete(dir);
        return true;
      };
      const place = {
        system,
        off,
        async clock() {},
        async leave() {},
        left() {},
        isAlone: () => true,
        async enter(id) {
          const home = join(dir, "homes", id);
          mkdirSync(home, { recursive: true });
          return ["/usr/bin/env", `HOME=${home}`, `PATH=${process.env.PATH}`];
        },
      };
      const server = createServer({ allowHalfOpen: true }, (socket) => void serve(socket, socket, place).then(() => socket.end()));
      servers.set(dir, server);
      await new Promise((done) => server.listen(linux.socketOf(dir), done));
    },
  });
  return {
    opened,
    on: () => servers.size > 0,
    close() {
      for (const server of servers.values()) server.close();
      Object.assign(linux, real);
    },
  };
}
