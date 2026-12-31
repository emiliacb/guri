import { expect, test } from "bun:test";
import { createLayers } from "../../plugins/tui/layers.js";

/** Layers where only the ones in `open` are, and what each one did. */
function layersWith(open, { items = [], title = false, isPassing = false } = {}) {
  const did = [];
  const does = (name, answer) => () => { did.push(name); return answer; };
  const is = (name) => () => open.includes(name);
  const layers = createLayers({
    drag: { isOpen: is("drag") }, cancel: does("cancel", true), written: () => "boats", isPassing: () => isPassing, redraw() {},
    settings: { isOpen: is("settings"), press: does("settings"), outside: does("settings outside") },
    navigation: { small: () => open.includes("small") ? { title } : undefined, leave: does("leave"), finish: does("finish"), press: does("press"), outside: does("outside"), drawer: () => ({ items }), parts: { carried: () => undefined } },
    rail: { hasKeys: is("rail"), leave: does("rail") },
  });
  return { did, ...layers };
}

test("Escape is only for what is on top", () => {
  const all = ["drag", "settings", "small", "rail"];
  const heard = all.concat("none").map((_, i) => { const { did, escape } = layersWith(all.slice(i)); escape(); return did.join(); });
  expect(heard).toEqual(["cancel", "settings", "leave", "rail", "press"]);
});

test("a click outside closes what is on top, and ends there if that is a drag, a list or a sidebar that is only there while it has the keys", () => {
  const click = (open, more, hit, isOnSide = false) => { const { did, outside } = layersWith(open, more); return [outside(hit, isOnSide), did.join()]; };
  expect(click(["drag"], {}, { keeps: true })).toEqual([true, "cancel"]);
  expect(click(["small"], { title: true })).toEqual([false, "finish,leave"]);
  expect(click(["small"], { items: [{}] })).toEqual([true, "leave"]);
  expect(click([], { items: [{}] }, { run() {} }, true)).toEqual([true, "outside"]);
  expect(click([], { isPassing: true })).toEqual([true, "outside"]);
  expect(click([])).toEqual([false, "outside"]);
});

test("a click in it closes nothing", () => {
  for (const [open, hit, isOnSide] of [[["small"], { keeps: true }], [["settings"], {}], [[], { keeps: true }], [[], undefined, true]]) {
    const { did, outside } = layersWith(open);
    expect([outside(hit, Boolean(isOnSide)), did]).toEqual([false, []]);
  }
});
