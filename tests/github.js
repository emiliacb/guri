/**
 * A GitHub made from what its docs say, which never leaves this computer: the apps from a manifest, their installations and tokens, and the
 * repositories, which are real ones and answer to git.
 */
import { createVerify, generateKeyPairSync } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { newFolder } from "./folders.js";

const { privateKey: PEM, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs1", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
export { PEM };
const failure = (status, message) => Response.json({ message }, { status });

export function openGithub() {
  const apps = []; // with the `manifest`, and the names of the `repositories` that its person chose
  const tokens = new Map(); // what was asked for each one that works
  const requests = [];
  const root = newFolder();
  const codes = new Map();
  const server = { apps, tokens, requests, root, users: new Set(), hours: 1, fail: () => undefined };

  function appIn(jwt) {
    const [head, body, signature] = jwt.split(".");
    const { iat, exp, iss } = JSON.parse(Buffer.from(body, "base64url"));
    const isRight = createVerify("RSA-SHA256").update(`${head}.${body}`).verify(publicKey, signature, "base64url") && iat <= Date.now() / 1_000 && exp - Date.now() / 1_000 < 600;
    return isRight ? apps.find(({ client_id }) => client_id === iss) : undefined;
  }

  /** What the page of GitHub does once the person accepts. */
  function make(url, owner, form) {
    const manifest = JSON.parse(form.get("manifest"));
    const number = apps.length + 1;
    const app = { id: number, slug: manifest.name.toLowerCase(), client_id: `Iv${number}`, owner: { login: owner, id: owner.length }, manifest };
    const code = `code-${number}`;
    apps.push(app);
    codes.set(code, app);
    return Response.redirect(`${manifest.redirect_url}?code=${code}&state=${url.searchParams.get("state")}`, 302);
  }

  function give(app, { repositories = app.repositories, permissions }) {
    if (repositories.some((name) => !app.repositories.includes(name))) return failure(422, "There is at least one repository that does not exist or is not accessible to the parent installation.");
    const token = `ghs_${app.id}_${"x".repeat(60)}.${tokens.size}_${crypto.randomUUID()}`;
    tokens.set(token, { app, repositories, permissions });
    return Response.json({ token, expires_at: new Date(Date.now() + server.hours * 3_600_000).toISOString(), permissions }, { status: 201 });
  }

  /** The repositories, as git asks for them. */
  async function git(request, url) {
    const [user, token] = atob(request.headers.get("authorization")?.replace("Basic ", "") ?? "").split(":");
    const [, owner, name] = url.pathname.match(/^\/([^/]+)\/([^/]+)\.git\//);
    if (user) server.users.add(user);
    if (!tokens.get(token)?.repositories.includes(name)) return new Response("", { status: 401, headers: { "www-authenticate": 'Basic realm="GitHub"' } });
    const proc = Bun.spawn(["git", "http-backend"], {
      env: { PATH: process.env.PATH, GIT_PROJECT_ROOT: root, GIT_HTTP_EXPORT_ALL: "1", REMOTE_USER: user, PATH_INFO: url.pathname, QUERY_STRING: url.search.slice(1), REQUEST_METHOD: request.method, CONTENT_TYPE: request.headers.get("content-type") ?? "", HTTP_CONTENT_ENCODING: request.headers.get("content-encoding") ?? "" },
      stdin: new Blob([await request.arrayBuffer()]), stdout: "pipe",
    });
    const output = Buffer.from(await new Response(proc.stdout).arrayBuffer());
    const end = output.indexOf("\r\n\r\n");
    const { Status: status = "200", ...headers } = Object.fromEntries(output.subarray(0, end).toString().split("\r\n").map((line) => line.split(": ")));
    return new Response(output.subarray(end + 4), { status: parseInt(status), headers: { ...headers, "x-owner": owner } });
  }

  function answer(method, path, token, body) {
    const [, kind, id] = path.split("/");
    if (kind === "app-manifests") {
      const app = codes.get(id);
      codes.delete(id);
      return app ? Response.json({ ...app, pem: PEM, webhook_secret: "WEBHOOK-SECRET", client_secret: "CLIENT-SECRET" }, { status: 201 }) : failure(404, "Not Found");
    }
    if (kind === "users") {
      const app = apps.find(({ slug }) => `${slug}[bot]` === decodeURIComponent(id));
      return app ? Response.json({ id: 1_000 + app.id }) : failure(404, "Not Found");
    }
    if (kind === "installation") {
      const given = tokens.get(token);
      if (!given) return failure(401, "Bad credentials");
      if (method === "DELETE") return tokens.delete(token) && new Response(null, { status: 204 });
      return Response.json({ total_count: given.repositories.length, repositories: given.repositories.map((name) => ({ name, full_name: `${given.app.owner.login}/${name}` })) });
    }
    const app = appIn(token);
    if (!app) return failure(401, "A JSON web token could not be decoded");
    if (path === "/app/installations") return Response.json([{ id: 999, account: { login: "stranger", id: 0 } }, ...(app.repositories ? [{ id: app.id, account: app.owner }] : [])]);
    return path === `/app/installations/${app.id}/access_tokens` ? give(app, body) : failure(404, "Not Found");
  }

  const http = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(request) {
      const url = new URL(request.url);
      const { pathname } = url;
      if (pathname.includes(".git/")) return git(request, url);
      const text = await request.text();
      const [, organization] = pathname.match(/^(?:\/organizations\/(.+))?\/settings\/apps\/new$/) ?? [];
      if (pathname.endsWith("/settings/apps/new")) return make(url, organization ?? "emilia-gh", new URLSearchParams(text));
      const path = pathname.replace("/api", "");
      requests.push(`${request.method} ${path}`);
      return server.fail(path) ?? answer(request.method, path, request.headers.get("authorization")?.replace("Bearer ", ""), text && JSON.parse(text));
    },
  });
  server.url = `http://127.0.0.1:${http.port}`;
  /** What goes in github.json. */
  server.places = { web: server.url, api: `${server.url}/api` };
  server.close = () => http.stop(true);
  server.repository = (owner, name) => {
    const folder = join(root, owner, `${name}.git`);
    mkdirSync(folder, { recursive: true });
    Bun.spawnSync(["git", "init", "--bare", "-q", "-b", "main", folder]);
    return folder;
  };
  return server;
}

/** Goes through the pages as the browser of a person does. @returns the answer that sends them to choose the repositories */
export async function goThrough(link) {
  const html = await (await fetch(link)).text();
  const [action, manifest] = [html.match(/action="(.+?)"/)[1], html.match(/value="(.+?)"/)[1].replaceAll("&quot;", '"').replaceAll("&amp;", "&")];
  const back = await fetch(action, { method: "POST", body: new URLSearchParams({ manifest }), redirect: "manual" });
  return fetch(back.headers.get("location"), { redirect: "manual" });
}
