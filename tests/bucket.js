/** The part of S3 that plugins/files uses, in memory, which never leaves this computer. It checks each signature, and fails when it is told to. */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

const encode = (word) => encodeURIComponent(word).replace(/[!'()*]/g, (one) => `%${one.charCodeAt(0).toString(16).toUpperCase()}`);
const hmac = (key, data) => createHmac("sha256", key).update(data).digest();
const safe = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;");
const xml = (body, status = 200) => new Response(`<?xml version="1.0" encoding="UTF-8"?>${body}`, { status, headers: { "content-type": "application/xml" } });
const no = (status, code) => xml(`<Error><Code>${code}</Code><Message>${code}</Message></Error>`, status);

/** Signature version 4, in the headers or in the address. */
function isSigned(request, url, id, secret) {
  const inUrl = url.searchParams.has("X-Amz-Signature");
  const authorization = request.headers.get("authorization") ?? "";
  const field = (name) => inUrl ? url.searchParams.get(`X-Amz-${name}`) : authorization.match(new RegExp(`${name}=([^, ]+)`))?.[1];
  const [who, day, region, service, end] = (field("Credential") ?? "").split("/");
  if (who !== id) return false;
  const time = inUrl ? url.searchParams.get("X-Amz-Date") : request.headers.get("x-amz-date");
  const at = Date.parse(time.replace(/(....)(..)(..T..)(..)(..Z)/, "$1-$2-$3:$4:$5"));
  if (inUrl && Date.now() > at + Number(url.searchParams.get("X-Amz-Expires")) * 1_000) return false;
  const signed = field("SignedHeaders").split(";");
  const canonical = [
    request.method,
    url.pathname.split("/").map((part) => encode(decodeURIComponent(part))).join("/"),
    [...url.searchParams].filter(([name]) => name !== "X-Amz-Signature").map(([name, value]) => `${encode(name)}=${encode(value)}`).sort().join("&"),
    ...signed.map((name) => `${name}:${(request.headers.get(name) ?? "").trim()}`), "",
    signed.join(";"),
    inUrl ? "UNSIGNED-PAYLOAD" : request.headers.get("x-amz-content-sha256") ?? "UNSIGNED-PAYLOAD",
  ].join("\n");
  const toSign = ["AWS4-HMAC-SHA256", time, [day, region, service, end].join("/"), createHash("sha256").update(canonical).digest("hex")].join("\n");
  const good = hmac([day, region, service, end].reduce((key, part) => hmac(key, part), `AWS4${secret}`), toSign);
  const got = Buffer.from(field("Signature") ?? "", "hex");
  return good.length === got.length && timingSafeEqual(good, got);
}

/**
 * `fail` says which requests go wrong: `method` and `match`, a part of the name, pick them, `after` is how many of them work first, and
 * `kind` is "500", "hang", "slow", which takes `ms` more, or "damage", which answers with one byte changed.
 */
export function openBucket({ port = 0, objects = new Map(), ...own } = {}) {
  const bucket = { name: "trial", id: "trial-key", secret: "trial-secret", ...own, objects, fail: undefined };
  let seen = 0;

  function broken(method, key) {
    const { fail } = bucket;
    if (!fail || (fail.method && fail.method !== method) || !key.includes(fail.match ?? "")) return;
    if (seen++ >= (fail.after ?? 0)) return fail.kind;
  }

  async function answer(request) {
    const url = new URL(request.url);
    const [, name, ...rest] = url.pathname.split("/");
    const key = rest.map(decodeURIComponent).join("/");
    const { method } = request;
    const body = method === "PUT" ? Buffer.from(await request.arrayBuffer()) : undefined;
    const kind = broken(method, key);
    if (kind === "hang") return new Promise(() => {});
    if (kind === "slow") await Bun.sleep(bucket.fail?.ms ?? 0);
    if (kind === "500") return no(500, "InternalError");
    if (!isSigned(request, url, bucket.id, bucket.secret)) return no(403, "SignatureDoesNotMatch");
    if (name !== bucket.name) return no(404, "NoSuchBucket");

    if (method === "GET" && !key) {
      const prefix = url.searchParams.get("prefix") ?? "";
      const after = url.searchParams.get("continuation-token") ?? url.searchParams.get("start-after") ?? "";
      const most = Number(url.searchParams.get("max-keys") ?? 1_000);
      const found = [...objects.keys()].filter((one) => one.startsWith(prefix) && one > after).sort();
      const page = found.slice(0, most);
      return xml(`<ListBucketResult><IsTruncated>${found.length > page.length}</IsTruncated>${page.map((one) => `<Contents><Key>${safe(one)}</Key><LastModified>${objects.get(one).at}</LastModified><Size>${objects.get(one).bytes.length}</Size></Contents>`).join("")}</ListBucketResult>`);
    }
    if (method === "PUT") {
      objects.set(key, { bytes: body, at: new Date().toISOString(), type: request.headers.get("content-type") ?? "application/octet-stream" });
      return new Response(null, { headers: { etag: `"${createHash("md5").update(body).digest("hex")}"` } });
    }
    if (method === "DELETE") {
      objects.delete(key);
      return new Response(null, { status: 204 });
    }
    const found = objects.get(key);
    if (!found) return no(404, "NoSuchKey");
    const headers = { etag: `"${createHash("md5").update(found.bytes).digest("hex")}"`, "last-modified": new Date(found.at).toUTCString(), "content-type": found.type };
    if (method === "HEAD") return new Response(null, { headers: { ...headers, "content-length": String(found.bytes.length) } });
    const bytes = Buffer.from(found.bytes);
    if (kind === "damage") bytes[bytes.length >> 1] ^= 1;
    return new Response(bytes, { headers });
  }

  const http = Bun.serve({ port, hostname: "127.0.0.1", idleTimeout: 0, maxRequestBodySize: 2 ** 30, fetch: answer });
  bucket.url = `http://127.0.0.1:${http.port}`;
  bucket.close = () => http.stop(true);
  return bucket;
}
