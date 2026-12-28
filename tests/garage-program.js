/** A Garage that is not one, for tests/unit/own-bucket.test.js: the S3 of tests/bucket.js with the bucket, the key and the port that it is told, which writes what it has when it is asked to end. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { openBucket } from "./bucket.js";
import "./orphan.js";

const { GARAGE_CONFIG_FILE, GARAGE_DEFAULT_BUCKET: name, GARAGE_DEFAULT_ACCESS_KEY: id, GARAGE_DEFAULT_SECRET_KEY: secret, GARAGE_RPC_SECRET: rpc } = process.env;
const fail = (text) => {
  console.error(text);
  process.exit(1);
};
if (process.argv.slice(2).join(" ") !== "server --single-node --default-bucket") fail("wrong arguments");
if (!/^GK[0-9a-f]{32}$/.test(id) || !/^[0-9a-f]{64}$/.test(secret) || !/^[0-9a-f]{64}$/.test(rpc)) fail("wrong keys");
const { data_dir: folder, metadata_dir: meta, s3_api: { api_bind_addr: address } } = Bun.TOML.parse(readFileSync(GARAGE_CONFIG_FILE, "utf8"));
if (existsSync(join(meta, "..", "fail"))) fail(readFileSync(join(meta, "..", "fail"), "utf8"));
mkdirSync(folder, { recursive: true });
const file = join(folder, "objects.json");
const objects = new Map(existsSync(file) ? JSON.parse(readFileSync(file, "utf8")).map(([key, one]) => [key, { ...one, bytes: Buffer.from(one.bytes, "base64") }]) : []);
writeFileSync(join(meta, "..", "pid"), `${process.pid} ${Object.keys(process.env).sort()}`);
openBucket({ port: Number(address.split(":")[1]), name, id, secret, objects });
if (existsSync(join(meta, "..", "fall"))) setTimeout(() => fail(`${new Date().toISOString()}  ERROR garage: it broke`), 1_000);
process.on("SIGTERM", () => {
  writeFileSync(file, JSON.stringify([...objects].map(([key, one]) => [key, { ...one, bytes: Buffer.from(one.bytes).toString("base64") }])));
  process.exit();
});
