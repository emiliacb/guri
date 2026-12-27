/** What just happened, for a moment, or until the person closes it. */
import { element } from "./element.js";
import { icon } from "./icon.js";
import { toast } from "./sdk.js";

/**
 * @param {Record<string, any>} state with the `notice` to show
 * @param {any} navigation
 */
export function createToasts(state, navigation) {
  const template = element("template");
  const close = Object.assign(element("button", "icon-button", icon("x", { size: 15 })), { type: "button", ariaLabel: "Close" });
  const region = element("ui-toast-region", "toasts", template);
  const shown = {}; // the text of each one

  template.content.append(element("ui-toast", "toast", icon("check", { size: 16 }), element("ui-toast-title"), element("ui-toast-close", "", close)));
  region.setAttribute("side", "top");
  region.setAttribute("align", "center");
  document.body.append(region);

  function show(id, text, options) {
    if (shown[id] === text) return;
    shown[id] = text;
    if (text) toast(text, { id, duration: Infinity, ...options });
    else toast.dismiss(id);
  }

  let did; // what was done with a part of the sidebars
  let leaves; // the timer that takes it away

  function untell() {
    clearTimeout(leaves);
    did?.remove();
  }

  return {
    /** Says for a moment what was done, with what takes it back. */
    tell({ text, undo }) {
      untell();
      const back = Object.assign(element("button", "", undo ? "Undo" : "Close"), { type: "button" });
      back.addEventListener("click", () => {
        untell();
        undo?.();
      });
      did = Object.assign(element("div", "did", element("span", "", text), back), { role: "status" });
      (document.querySelector(".drawer[data-open]") ?? document.body).append(did); // nothing goes over a drawer but what is in it
      leaves = setTimeout(untell, 6_000);
    },
    /** @param {boolean} quiet the notice is already seen in another place */
    update(quiet) {
      show("notice", quiet ? "" : state.notice ?? "", { onDismiss: ({ reason }) => { if (reason !== "imperative") state.notice = shown.notice = ""; } });
      show("done", navigation.done() ?? "", { type: "success" }); // createNavigation() counts its time
    },
  };
}
