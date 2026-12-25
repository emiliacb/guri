/** What has an address of its own, after the #: a page, like `#/settings`, or a view, like `#/board`. The conversation has none. */

/** @param {() => void} changed */
export function createAddress(changed) {
  addEventListener("hashchange", changed);
  return {
    /** @returns {{ name?: string, of?: string }} the page, and what it is of */
    at() {
      const [, name, of] = location.hash.match(/^#\/([a-z]+)(?:\/([^/]+))?$/) ?? [];
      return { name, of: of && decodeURIComponent(of) };
    },
    /** The path of a view, without its method, which is all the address. */
    view: () => location.hash.match(/^#\/(.+)$/)?.[1],
    go(name, of) { location.hash = of === undefined ? `/${name}` : `/${name}/${encodeURIComponent(of)}`; },
    /** Goes back to the conversation. */
    leave() {
      if (!location.hash.startsWith("#/")) return;
      history.pushState(null, "", location.pathname);
      changed();
    },
  };
}
