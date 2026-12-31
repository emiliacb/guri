/**
 * What the gateway puts at the end of the page for the browser, whatever plugin the page is of: it says where /safe is when the page does
 * not work, and in the safe mode, how to leave it. It is not a module and shares nothing with the page, which can be the one that is wrong.
 */
{
  const BLANK_MS = 5_000; // after all is loaded, for a page that still shows nothing
  const FAULTS = [TypeError, ReferenceError, SyntaxError, RangeError]; // of the code. What the gateway answers is not one
  let isSaid = false;

  /** A bar over everything, where the styles of the page do not reach. */
  function say(text, label, address, canClose) {
    if (isSaid) return;
    isSaid = true;
    const host = document.createElement("div");
    const bar = document.createElement("div");
    const link = Object.assign(document.createElement("a"), { href: address, textContent: label });
    const close = Object.assign(document.createElement("button"), { type: "button", textContent: "✕", ariaLabel: "Close", onclick: () => host.remove() });
    host.style.cssText = "all: initial !important; position: fixed !important; z-index: 2147483647 !important; inset: auto 0 0 !important; display: block !important";
    bar.role = "status";
    bar.style.cssText = "display: flex; align-items: center; justify-content: center; gap: 12px; padding: 8px 12px calc(8px + env(safe-area-inset-bottom)); background: #1f1f1f; color: #fff; font: 14px/1.4 system-ui, sans-serif";
    link.style.cssText = "flex: none; color: #ffd479; font-weight: 600";
    close.style.cssText = "flex: none; padding: 4px 8px; border: 0; background: none; color: inherit; font: inherit; cursor: pointer";
    bar.append(text, link, ...(canClose ? [close] : []));
    host.attachShadow({ mode: "open" }).append(bar);
    document.documentElement.append(host);
    if (!document.querySelector("meta[name=viewport]")) document.head.append(Object.assign(document.createElement("meta"), { name: "viewport", content: "width=device-width" })); // or a phone shows it tiny
    return bar;
  }

  if ("safe" in document.currentScript.dataset) {
    const bar = say("Safe mode: this is the page that comes with guri.", "Leave", "/safe?off", false);
    new ResizeObserver(() => { document.body.style.paddingBottom = `${bar.offsetHeight}px`; }).observe(bar); // or it would cover the foot of the page
  } else {
    const fail = () => say("Something in this page does not work.", "Open the one that comes with guri", "/safe", true);
    addEventListener("error", ({ target, error }) => {
      if (target.matches?.("script, link") || FAULTS.some((one) => error instanceof one)) fail();
    }, { capture: true }); // a file that does not load is only heard so
    addEventListener("unhandledrejection", ({ reason }) => { if (FAULTS.some((one) => reason instanceof one)) fail(); });
    addEventListener("load", () => setTimeout(() => { if (!document.body.innerText.trim()) fail(); }, BLANK_MS));
  }
}
