/** The local S3 that the tests of the copies use. */
import { expect, test } from "bun:test";
import { openBucket } from "../bucket.js";

test("it takes what is signed with its key, and fails when it is told to", async () => {
  const bucket = openBucket();
  const s3 = (secretAccessKey = bucket.secret) => new Bun.S3Client({ endpoint: bucket.url, bucket: bucket.name, accessKeyId: bucket.id, secretAccessKey });
  await s3().write("a/one", "hello");
  expect(await s3().file("a/one").text()).toBe("hello");
  expect((await s3().list({ prefix: "a/" })).contents.map(({ key }) => key)).toEqual(["a/one"]);
  expect(await (await fetch(s3().presign("a/one"))).text()).toBe("hello");
  await expect(s3("another").write("a/two", "no")).rejects.toThrow();
  bucket.fail = { method: "PUT", after: 1, kind: "500" };
  await s3().write("a/three", "yes");
  await expect(s3().write("a/four", "no")).rejects.toThrow();
  expect([...bucket.objects.keys()]).toEqual(["a/one", "a/three"]);
  bucket.close();
});
