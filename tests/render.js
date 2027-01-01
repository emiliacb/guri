/** A Render made from what its API says, which never leaves this computer. Each service is the real serve.js, with a folder for each agent and without nono: the real one is in tests/unit/render-linux.test.js. */
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { serve } from "../plugins/render/service/serve.js";
import { newFolder } from "./folders.js";
import { createData, createGuri, newPort } from "./setup.js";

const POLL_MS = 4_000; // of the plugin, between one look at a service that wakes and the next
const { sleep } = Bun;
export const KEY = "rnd_test";

export function openRender() {
  const root = newFolder();
  const programs = newFolder();
  writeFileSync(join(programs, "node"), `#!/bin/sh\nBUN_RUNTIME_TRANSPILER_CACHE_PATH=0 exec ${process.execPath} "$@"\n`, { mode: 0o755 }); // the image of Render has one, and this computer may not
  const services = [];
  const requests = [];
  /** `fail` gives what the next requests get, like { status, message }, or "lost" to do it and not answer. `refuse` is why no agent can be kept apart, and `lateMs` what a service takes to wake. */
  const server = { services, requests, lateMs: 0, owners: ["tea-1"], fail: () => undefined, refuse: undefined };

  /** The disk goes, and what ran there too. */
  function sleepNow(service) {
    rmSync(service.root, { recursive: true, force: true });
    mkdirSync(service.root);
    Object.assign(service, { awakeAt: undefined, app: serve({ hash: service.body.envVars[0].value, async enter(id) {
      if (server.refuse) throw Object.assign(new Error(server.refuse), { passing: server.passing });
      const home = join(service.root, id);
      mkdirSync(home, { recursive: true });
      const env = { PATH: `${programs}:${process.env.PATH}`, HOME: home };
      return { home, env, under: { command: ["/usr/bin/env", "WRAPPED=1"], env } };
    } }) });
  }

  function add(body) {
    const service = { id: `srv-${services.length + 1}`, body, seen: [], suspended: "not_suspended", root: join(root, String(services.length)), port: newPort() };
    mkdirSync(service.root);
    sleepNow(service);
    service.http = createServer((request, response) => {
      service.seen.push(`${request.method} ${request.url.split("/")[1]}`);
      service.awakeAt ??= Date.now() + server.lateMs;
      if (Date.now() < service.awakeAt) return void response.writeHead(503, { "content-type": "text/html" }).end("<p>waking up</p>");
      service.app.emit("request", request, response);
    }).listen(service.port, "127.0.0.1");
    services.push(service);
    return service;
  }
  const shown = ({ id, body, suspended, port }) => ({ id, name: body.name, suspended, serviceDetails: { url: `http://127.0.0.1:${port}` } });

  function answer(method, path, query, body, headers) {
    if (headers.get("authorization") !== `Bearer ${KEY}`) return Response.json({ message: "unauthorized" }, { status: 401 });
    if (path === "/owners") return Response.json(server.owners.map((id) => ({ owner: { id, name: id }, cursor: id })));
    if (path === "/services" && method === "POST") return Response.json({ service: shown(add(body)), deployId: "dep-1" }, { status: 201 });
    if (path === "/services") return Response.json(services.filter((one) => !one.gone && one.body.name === query.get("name")).map((one) => ({ service: shown(one), cursor: one.id })));
    const service = services.find((one) => !one.gone && path === `/services/${one.id}`);
    if (!service) return Response.json({ message: "not found" }, { status: 404 });
    if (method !== "DELETE") return Response.json(shown(service));
    service.gone = true;
    service.http.close();
    return new Response(null, { status: 204 });
  }

  const http = Bun.serve({ port: 0, hostname: "127.0.0.1", async fetch(request) {
    const { pathname, searchParams } = new URL(request.url);
    const body = request.method === "POST" ? await request.json() : undefined;
    requests.push({ method: request.method, path: pathname, body });
    const failed = server.fail(requests.at(-1));
    if (failed && failed !== "lost") return Response.json({ message: failed.message }, { status: failed.status });
    const response = answer(request.method, pathname, searchParams, body, request.headers);
    return failed === "lost" ? new Response("", { status: 503 }) : response;
  } });
  Bun.sleep = (ms) => sleep(ms === POLL_MS ? 20 : ms);
  return Object.assign(server, {
    url: `http://127.0.0.1:${http.port}`, sleepNow,
    close() {
      Bun.sleep = sleep;
      for (const service of services) {
        service.http.closeAllConnections();
        service.http.close();
      }
      return http.stop(true);
    },
  });
}

/** A guri with the plugin on. */
export function turnOn(render, options = {}, dir = createData()) {
  const guri = createGuri(dir);
  guri.config.plugins = { render: { url: render.url, ...options } };
  guri.config.defaults.host = "render";
  guri.saveConfig(guri.config);
  guri.keys["render-api-key"] = KEY;
  guri.readPaths();
  return guri;
}

export const runs = (guri, command, bot = "guri", channel = "terminal", person = "emilia", more = {}) => guri.call("bash/run", { command }, { bot, person, channel: guri.channelId(channel), wrote: true, ...more });
