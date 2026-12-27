/** What has an address of its own, after the #: a page, like `#/settings`, a view, like `#/board`, or a conversation, like `#/@guri/trip` or `#/channels/trips`. The start screen has none. */

/** @param {string} name of a channel, as the person sees it. Without one it is the start screen */
export const addressOf = (name) => {
  const path = name.slice(1).split("/").map(encodeURIComponent).join("/");
  return name && (name[0] === "@" ? `@${path}` : `channels/${path}`);
};

/** @param {() => void} changed */
export function createAddress(changed) {
  addEventListener("hashchange", changed);
  return {
    /** @returns {{ name?: string, of?: string }} the page, and what it is of */
    at() {
      const [, name, of] = location.hash.match(/^#\/([a-z]+)(?:\/([^/]+))?$/) ?? [];
      try {
        return { name, of: of && decodeURIComponent(of) };
      } catch {
        return { name }; // somebody wrote a % that is not of a letter
      }
    },
    /** All of it. */
    here: () => location.hash.match(/^#\/(.+)$/)?.[1] ?? "",
    go(name, of) { location.hash = of === undefined ? `/${name}` : `/${name}/${encodeURIComponent(of)}`; },
    /** Says what is on the screen. If it `replaces` the one that was there, going back does not find that one. */
    show(address, replaces) { history[replaces ? "replaceState" : "pushState"](null, "", location.pathname + (address && `#/${address}`)); },
  };
}
