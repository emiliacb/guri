/** What a request can send that is not what a path takes: each one is refused with words that say why, and the gateway goes on. */
import { afterAll, expect, test } from "bun:test";
import { client, createData, createGateway } from "../setup.js";

const guri = createGateway(createData());
afterAll(() => guri.close());
const emilia = await client(guri).login("emilia");

const refused = async (route, body, message) => expect(emilia.ask(route, body), route).rejects.toMatchObject({ status: 400, message });

test("an address that is not well encoded is refused", async () => {
  for (const route of ["GET /channels/%", "GET /agents/%ED%A0%80/log", "DELETE /statuses/%E0%A4%A"]) await refused(route, undefined, "the address is not well encoded: write a % as %25");
});
