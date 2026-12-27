/** What goes out of the page, for createNavigation(). */

/** Opens the tab before its address is known, because a browser lets it only while the press lasts. */
export function openTab() {
  const tab = window.open("", "_blank");
  if (tab) tab.opener = null;
  return (address) => address ? tab?.location.replace(address) : tab?.close();
}

/** Leaves a file in the downloads of the browser, and says where. It is never shown: an agent can have written it. */
export function saveFile({ name, blob }) {
  const href = URL.createObjectURL(blob);
  Object.assign(document.createElement("a"), { href, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(href), 60_000); // the browser goes on reading it after the click
  return "your downloads";
}
