/** The name of a guri, which tells it apart from the others that a person has. */
import { afterAll, expect, test } from "bun:test";
import { PASSWORD, client, createData, createGateway } from "../setup.js";

const guri = createGateway(createData());
afterAll(() => guri.close());

test("an admin names it, and whoever asks for its health knows the name", async () => {
  const [emilia, ana, nobody] = [await client(guri).login("emilia", PASSWORD), await client(guri).login("ana", PASSWORD), client(guri)];
  const name = async () => (await nobody.ask("GET /health")).name;
  const { listen } = guri.config.server;
  expect(await name()).toBeUndefined();
  await expect(ana.ask("PUT /name", { name: "Mine" })).rejects.toMatchObject({ status: 403 });
  await emilia.ask("PUT /name", { name: "  The \n office " });
  expect(await name()).toBe("The office");
  expect(guri.config.server).toEqual({ listen, name: "The office" });
  await expect(emilia.ask("PUT /name", { name: "x".repeat(61) })).rejects.toMatchObject({ status: 400 });
  await emilia.ask("PUT /name", { name: "" });
  expect(await name()).toBeUndefined();
  expect(guri.config.server).toEqual({ listen });
});
