/** A routine that is open in the terminal, only with the keys. */
import { afterAll, beforeAll, setDefaultTimeout, test } from "bun:test";
import { addRoutine, createGateway, until } from "../setup.js";
import { ESCAPE, LEFT, UP, createTerminal } from "../terminal.js";

const guri = createGateway();
const terminal = createTerminal(guri);
const { chooses, press, seen, sees } = terminal;

setDefaultTimeout(20_000);
beforeAll(async () => {
  guri.create("sales", "emilia");
  await addRoutine(guri);
  await terminal.open();
});
afterAll(() => terminal.screen.kill());

test("Enter opens it with its data, the arrows reach its actions, and Escape goes back to the list", async () => {
  await press(ESCAPE, LEFT);
  await until(async () => { await press(UP); return terminal.chosen().includes("Routines"); });
  await press("\r");
  await chooses("check the mail");
  await press("\r");
  await sees("Last runs");
  await press("\t", "\t"); // past the left sidebar, to the data
  await sees("p pause");
  await press("p");
  await sees("Paused");
  await sees("Resume");
  await press(ESCAPE);
  await until(() => !seen().includes("Last runs"), () => seen());
  await sees("Paused");
});
