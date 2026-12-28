/** Changing a message that is written, without a screen. */
import { expect, test } from "bun:test";
import { canEdit, createEditing } from "../../src/editing.js";
import { seenBy } from "../../src/rows.js";
import { close, createGuri } from "../setup.js";

/** An app with one message, and a gateway that answers what `answer` says. */
function open(answer) {
  const message = { id: 7, author: "guri", content: { text: "ten" } };
  const state = { channel: 1, notice: "" };
  const sent = [];
  const field = { value: "a draft", text: () => field.value, set(text) { field.value = text; } };
  const app = { state, placeName: () => "#sales", agents: () => [{ name: "ana", fullname: "Ana Ruiz" }], views: () => [], messages: () => [message], async call(_, input) { sent.push(input); return answer(message); } };
  const editing = createEditing({ app, field, redraw() {} });
  /** As Enter does, which empties the field. */
  const save = (text) => { field.value = ""; return editing.save(text); };
  return { editing, field, message, save, sent, state };
}

test("the text goes to the input, and what was there comes back", async () => {
  const { editing, field, message, save, sent } = open(() => ({}));
  editing.start(message);
  expect([field.value, editing.now().author]).toEqual(["ten", "guri"]);
  await save("twelve");
  expect([sent, field.value, editing.now()]).toEqual([[{ id: 7, text: "twelve", from: 1 }], "a draft", undefined]);
  editing.start({ ...message, edited: { author: "ana", versions: 3 } });
  await save("ten");
  expect([sent.length, field.value]).toEqual([1, "a draft"]); // nothing changed
});

test("with an error the text stays, and who is late can save over what the other one wrote", async () => {
  let late = true;
  const { editing, field, message, save, sent, state } = open((one) => {
    if (!late) return {};
    one.edited = { author: "ana", versions: 2 };
    throw Object.assign(new Error("no"), { status: 409 });
  });
  editing.start(message);
  await save("twelve");
  expect([field.value, state.notice]).toEqual(["twelve", "Ana Ruiz changed it before you. Look at it above, and save again to leave yours"]);
  late = false;
  await save("twelve");
  expect([sent.map(({ from }) => from), editing.now()]).toEqual([[1, 2], undefined]);
  editing.start(message);
  await save(" ");
  expect(state.notice).toContain("write something");
  editing.cancel();
  expect(field.value).toBe("a draft");
});

test("what is half written waits while another message is changed, until the person leaves it as it was", () => {
  const { editing, field, message } = open(() => ({}));
  const other = { ...message, id: 8, content: { text: "red" } };
  editing.start(message);
  field.value = "ten and";
  editing.start(other);
  expect(field.value).toBe("red");
  editing.start({ ...message, edited: { author: "ana", versions: 2 } });
  expect([field.value, editing.now().versions]).toEqual(["ten and", 1]); // so it does not go over what ana wrote without saying it
  editing.cancel();
  editing.start(message);
  expect(field.value).toBe("ten");
  editing.cancel();
  expect(field.value).toBe("a draft");
});

test("with an error after it was left, the text does not go where something else is written, and it waits in its message", async () => {
  const { editing, field, message, save, state } = open(async () => { await Bun.sleep(1); throw new Error("no"); });
  field.value = "";
  editing.start(message);
  const saved = save("twelve");
  editing.leave();
  await saved;
  expect([field.value, state.notice]).toEqual(["", "What you changed in #sales was not saved, and it is there when you change that message again. no"]);
  editing.start(message);
  expect(field.value).toBe("twelve");
});

test("a message can be changed if the gateway takes it", () => {
  const guri = createGuri();
  const channel = guri.channelId("terminal");
  const all = [
    ["emilia", { text: "hello" }, true], ["guri", { text: "hello" }, true], ["emilia", { text: "/clear" }, false], ["guri", { text: "/clear is a command" }, true],
    ["emilia", { text: " /clear" }, true], ["emilia", { text: " " }, true], ["guri", { text: "a notice", system: true }, false], ["emilia", { text: "opened a subchannel", child: channel }, false],
    ["guri", { text: "check the mail", first: "2099-01-01T10:00" }, false], ["guri", { text: "it is done", sent: true, from: channel }, true],
  ];
  const rowOf = (id) => seenBy(guri, "emilia").messages("m.id = ?", id)[0];
  const change = ({ id, edited }, text) => guri.call("PATCH /messages/:id", { id, text, from: edited?.versions }, { person: "emilia" });
  for (const [author, content, can] of all) {
    const row = rowOf(guri.save({ channel, author, content }).id);
    expect([content, canEdit(row)]).toEqual([content, can]);
    if (!can) expect(() => change(row, "/other")).toThrow("cannot be changed");
    else {
      change(row, "/other");
      expect(canEdit(rowOf(row.id))).toBe(true);
      change(rowOf(row.id), "another");
    }
  }
  close(guri);
});
