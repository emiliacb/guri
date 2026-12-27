/**
 * A false Sentry on this computer, made from its public documentation: its pages, its limits, its scopes and its errors, only with what the plugin uses.
 * What each test changes is in `fake`: `keys` has the scopes of each key, `allowed` how many requests of each kind fit in a window, and `cut` ends every
 * answer in the middle.
 */
export const KEY = "sntryu_THE-KEY-OF-THE-TESTS-0123456789abcdef";
export const SCOPES = ["org:read", "event:read", "event:write", "member:read"];
const HOUR = 3_600_000;
const ORGANIZATION = "acme";
const problem = (status, detail) => Response.json({ detail }, { status });

/** An issue as GET /organizations/:organization/issues/ gives it. */
export function issueOf(id, { title = `TypeError: ${id} is not a function`, project = "web", minutes = id, ...more } = {}) {
  const at = (ms) => new Date(Date.now() - ms).toISOString();
  return {
    id: String(id), shortId: `${project.toUpperCase()}-${id}`, title, culprit: "charge(src/pay)", count: "3", userCount: 2, level: "error", status: "unresolved", substatus: "ongoing", platform: "javascript",
    project: { id: "2", name: project, slug: project, platform: "javascript" }, firstSeen: at(minutes * 60_000 + 72 * HOUR), lastSeen: at(minutes * 60_000), assignedTo: null, metadata: { title }, permalink: `https://acme.sentry.io/issues/${id}/`, ...more,
  };
}

/** An event as GET .../events/latest/ gives it, with data of a person in each place where Sentry has it. */
export function eventOf({ type = "TypeError", value = "card is undefined", tags = [], frames = [["node_modules/pay/index.js", 9, "call", "fn()", false], ["src/pages/checkout.js", 88, "submit", "await charge(order)"], ["src/pay.js", 42, "charge", "return card.token"]], ...more } = {}) {
  return {
    eventID: "9999aaaaca8b46d797c23c6077c6ff01", type: "error", platform: "javascript", title: `${type}: ${value}`, message: "", dateCreated: new Date().toISOString(),
    user: { id: "550747", name: "Hell Boy", email: "hell@boy.example", ip_address: "192.168.1.1" },
    tags: [{ key: "environment", value: "production" }, { key: "release", value: "web@2.4.1" }, { key: "user", value: "email:hell@boy.example" }, ...tags],
    contexts: { device: { name: "The phone of Hell Boy" } },
    entries: [
      { type: "exception", data: { values: [{ type, value, module: null, stacktrace: { frames: frames.map(([filename, lineNo, name, code, inApp = true]) => ({ filename, absPath: `/srv/${filename}`, lineNo, function: name, inApp, vars: { card: "4242 4242 4242 4242" }, context: [[lineNo - 1, "  // before"], [lineNo, `  ${code}`], [lineNo + 1, "}"]] })) } }] } },
      { type: "breadcrumbs", data: { values: [{ category: "console", message: "Welcome, Hell Boy" }] } },
      { type: "request", data: { url: "https://shop.example/pay?email=hell@boy.example", headers: [["Cookie", "session=THE-COOKIE"]], data: { password: "hunter2" } } },
    ],
    ...more,
  };
}

export function openSentry() {
  const fake = { requests: [], issues: [], events: {}, keys: { [KEY]: SCOPES }, organizations: [ORGANIZATION], allowed: Infinity, windowMs: 1_000, people: [["1", "Ana García"], ["2", "Bo"]], used: new Map() };

  /** The answer of a list, with the page in the header Link. */
  function paged(all, query, size) {
    const [, from = 0] = (query.get("cursor") ?? "0:0:0").split(":").map(Number);
    const link = (rel, start, has) => `<${fake.url}/api/0/evil/?cursor=0:${start}:0>; rel="${rel}"; results="${has}"; cursor="0:${start}:0"`;
    const headers = { link: [link("previous", Math.max(0, from - size), from > 0), link("next", from + size, from + size < all.length)].join(", ") };
    return Response.json(all.slice(from, from + size), { headers });
  }

  function search(query) {
    const [text, size] = [query.get("query") ?? "is:unresolved", Number(query.get("limit") ?? 100)];
    if (!(size > 0 && size <= 100)) return problem(400, "Invalid limit");
    if (query.get("shortIdLookup") === "1") return paged(fake.issues.filter(({ shortId }) => shortId === text), query, size);
    const words = text.split(" ").filter(Boolean);
    const found = fake.issues.filter((issue) => words.every((word) => word.startsWith("is:") ? issue.status === word.slice(3) : word.startsWith("project:") ? issue.project.slug === word.slice(8) : issue.title.includes(word)));
    const by = query.get("sort") === "new" ? "firstSeen" : "lastSeen";
    return paged(found.toSorted((a, b) => Date.parse(b[by]) - Date.parse(a[by])), query, size);
  }

  function answer(method, path, query, body, scopes) {
    const without = (...some) => some.some((scope) => scopes.includes(scope)) ? undefined : problem(403, "You do not have permission to perform this action.");
    if (path === "/organizations/") return without("org:read") ?? Response.json(fake.organizations.map((slug, i) => ({ id: String(i), slug, name: slug, links: { organizationUrl: `https://${slug}.sentry.io`, regionUrl: fake.region ?? fake.url } })));
    const [, organization, what, id, more] = path.match(/^\/organizations\/([^/]+)\/(\w+)\/(?:([^/]+)\/)?(.*)$/) ?? [];
    if (!fake.organizations.includes(organization)) return problem(404, "The requested resource does not exist");
    if (what === "members") return without("member:read") ?? paged([...fake.people.map(([user, name]) => ({ id: `m${user}`, name, email: `${user}@example.com`, pending: false, user: { id: user, name } })), { id: "m9", name: "Invited", pending: true, user: null }], query, 100);
    if (what !== "issues") return problem(404, "The requested resource does not exist");
    if (!id) return without("event:read") ?? search(query);
    const issue = fake.issues.find((one) => one.id === id);
    if (!issue) return problem(404, "The requested resource does not exist");
    if (method === "PUT") {
      if (without("event:write")) return without("event:write");
      const person = fake.people.find(([user]) => body.assignedTo === `user:${user}`);
      if (body.assignedTo && !person) return problem(400, "Unknown actor input");
      return Response.json(Object.assign(issue, body.status && { status: body.status }, person && { assignedTo: { type: "user", id: person[0], name: person[1] } }));
    }
    if (more === "events/latest/") return without("event:read") ?? (fake.events[id] === null ? problem(404, "No matching event") : Response.json(fake.events[id] ?? eventOf()));
    return without("event:read") ?? Response.json(issue);
  }

  const server = Bun.serve({
    hostname: "127.0.0.1", port: 0,
    async fetch(request) {
      const url = new URL(request.url);
      const token = request.headers.get("authorization")?.replace("Bearer ", "");
      const path = url.pathname.replace("/api/0", "");
      const body = request.method === "GET" ? undefined : await request.json();
      fake.requests.push({ method: request.method, path, query: Object.fromEntries(url.searchParams), body, token });
      if (fake.slow) await Bun.sleep(fake.slow);
      if (fake.cut) return new Response('[{"id": "1", ');
      if (fake.fails) return problem(fake.fails, `said by Sentry, with ${token}`);
      if (!fake.keys[token]) return problem(401, `Invalid token ${token}`);

      const kind = `${request.method} ${path.replace(/\d+/, ":issue")}`;
      const now = Date.now();
      const end = (Math.floor(now / fake.windowMs) + 1) * fake.windowMs;
      const used = fake.used.get(kind)?.end === end ? fake.used.get(kind).count + 1 : 1;
      fake.used.set(kind, { end, count: used });
      const limits = { "x-sentry-rate-limit-limit": String(fake.allowed), "x-sentry-rate-limit-remaining": String(Math.max(0, fake.allowed - used)), "x-sentry-rate-limit-reset": String(Math.ceil(end / 1_000)) };
      const response = used > fake.allowed ? problem(429, "You are attempting to use this endpoint too frequently") : answer(request.method, path, url.searchParams, body, fake.keys[token]);
      for (const [name, value] of Object.entries(limits)) response.headers.set(name, value);
      return response;
    },
  });
  fake.url = `http://127.0.0.1:${server.port}`;
  fake.close = () => server.stop(true);
  return fake;
}

/** A gateway whose owner turned the plugin on, with that Sentry. */
export function useSentry(guri) {
  const fake = openSentry();
  guri.config.plugins = { ...guri.config.plugins, sentry: { url: fake.url } };
  guri.saveConfig(guri.config);
  guri.readPaths();
  return fake;
}
