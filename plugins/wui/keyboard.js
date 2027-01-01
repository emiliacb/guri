/** The keyboard of a phone, which leaves less page. */
import { isCalm, shift } from "./motion.js";

const KEYBOARD = 100; // pixels that no keyboard is under: iOS 26 can leave some covered after it closes
const LATE = 800; // milliseconds until one that was touched for is not coming, as with keys of its own
const KEPT = "guri.keyboard"; // the height that it left the last time, by the width of the page
const LOW = 280; // a phone on its side with its keyboard has less than this
const touch = matchMedia("(pointer: coarse)");

/** Brings up what is written. Of a page of the wiki it is the line of the cursor, and to the bottom, because its tools are over the rest. */
function show(field) {
  if (!field.matches(".rubric")) return field.scrollIntoView({ block: "center" });
  const { focusNode } = getSelection();
  (focusNode?.nodeType === Node.TEXT_NODE ? focusNode.parentElement : focusNode)?.scrollIntoView({ block: "end" });
}

/** What is at the foot goes with the height of the page that a `change` leaves, and the messages with it. The start stays, and the foot goes over it. */
function follow(change) {
  const [start, view, greeting, foot] = ["#start", "#view", "#greeting", "footer"].map((one) => document.querySelector(one));
  const go = isCalm() ? undefined : shift([view, greeting, foot], "bottom");
  const was = foot.getBoundingClientRect().bottom;
  const end = () => { start.style.marginBottom = view.style.marginTop = ""; };
  end();
  change();
  if (!go) return;
  start.style.marginBottom = view.style.marginTop = `${Math.min(0, foot.getBoundingClientRect().bottom - was)}px`; // what they lose is still there while the foot goes up, below it or below the header
  go();
  if (foot.moving) foot.moving.finished.then(end, () => {}); // another change stopped it
  else end();
}

/**
 * Safari puts the keyboard over the page and moves its top out of the screen, instead of making it shorter. The browsers say how tall it is only
 * when it is there, so the page goes to the height of the last time as soon as the field of the messages is touched.
 */
export function followKeyboard() {
  const root = document.documentElement;
  const { style } = root;
  let shown; // the field with the keys and the height, or a finger could not scroll away from it
  const known = JSON.parse(localStorage.getItem(KEPT) ?? "{}");
  let wide;
  let tall; // the page without a keyboard
  let coming; // whether one is expected to come, or to leave
  let late;
  let isUp = false;
  const put = (covers, height) => {
    root.toggleAttribute("data-low", touch.matches && height < LOW);
    style.setProperty("--height", covers ? `${height}px` : "");
    style.setProperty("--low", covers ? "0px" : "");
  };
  const expect = (is) => {
    clearTimeout(late);
    coming = is;
    follow(() => put(is, is ? known[innerWidth] : innerHeight));
    late = setTimeout(() => {
      if (coming) delete known[innerWidth]; // it has keys of its own now
      coming = undefined;
      fit();
    }, LATE);
  };
  const fit = () => {
    const { height, scale } = visualViewport;
    tall = wide === innerWidth ? Math.max(tall, innerHeight) : innerHeight;
    wide = innerWidth;
    const isBigger = scale > 1.01;
    root.toggleAttribute("data-bigger", isBigger);
    if (isBigger) return;
    isUp = touch.matches && tall - height > KEYBOARD;
    if (coming !== undefined && coming !== isUp) return;
    clearTimeout(late);
    coming = undefined;
    const covers = isUp && innerHeight - height > KEYBOARD;
    const isLow = touch.matches && height < LOW;
    put(covers, height);
    if (covers) scrollTo(0, 0);
    const { activeElement: field } = document;
    if (isUp && field.matches("#field")) {
      known[innerWidth] = height;
      localStorage.setItem(KEPT, JSON.stringify(known));
    }
    if ((covers || isLow) && field.matches(":is(input, textarea, .rubric):not(#field)") && (shown?.field !== field || shown.height !== height)) show(field);
    shown = { field, height };
  };
  for (const event of ["resize", "scroll"]) visualViewport.addEventListener(event, fit);
  fit();
  addEventListener("focusin", ({ target }) => { if (touch.matches && target.matches("#field") && !(coming ?? isUp) && known[innerWidth]) expect(true); });
  addEventListener("focusout", ({ target, relatedTarget }) => { if (target.matches("#field") && !relatedTarget?.matches("input, textarea, .rubric") && (coming ?? isUp)) expect(false); });
}
