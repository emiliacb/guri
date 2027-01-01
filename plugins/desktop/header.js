/** What is above the conversation: where it is, and what that channel is for. */
import { channelText, headOf, pictureIn, renamesHere, shownPlace, wayTo } from "guri/ui";
import { CORNER, avatar, col, iconButton, pictured, row, space, text } from "./elements.js";

/**
 * Each part of the name goes to its channel. The last one is where this is, and a click on it writes its name in its place.
 * @param {number} [renames] the id of the channel, if it gets another name
 * @param {any} [field] the one of that name while it is written
 */
function crumbs(app, name, renames, field) {
  const parts = name.split("/");
  return parts.flatMap((part, i) => {
    const path = parts.slice(0, i + 1).join("/");
    const last = i === parts.length - 1;
    const { channel, view } = last ? {} : wayTo(app, path);
    const said = shownPlace(app, path);
    const isPage = !path.startsWith("@") && said !== path;
    const picture = !i && pictureIn(app, path);
    const sign = i || isPage ? undefined : name.startsWith("@") ? [col({ pt: 2 }, avatar(app, part)), row({ w: 8 })] : picture ? [col({ pt: 2 }, pictured(picture, text("#"))), row({ w: 8 })] : text("#", { pt: 2, color: "quiet", size: 15, weight: last ? 600 : 400, track: -0.01 });
    const slash = i > 0 && row({ w: 21, center: true }, text("/", { color: "quiet", size: 15, track: -0.01 }));
    if (last && field) return [slash, sign, field];
    const shown = text(isPage ? said : i ? part : said.replace(/^#/, ""), { pt: 2, size: 15, weight: last ? 600 : 400, track: -0.01, color: last ? "text" : "quiet", cut: last });
    const press = last ? renames && { key: "name", label: `Rename ${said}`, do: ["rename", renames] } : view ? { key: `up ${view}`, label: said, do: ["view", view] } : channel && { key: `up ${channel}`, label: said, do: ["go", channel] };
    return [slash, row({ h: 32, px: 6, radius: CORNER.medium, ...(last && { shrink: true }), ...(press && { hover: "hover", role: "button", ...press }) }, sign, shown)];
  });
}

/** What is below the header, as `wide` as the conversation: the goal of the channel with its date, and where a chat was asked. */
export function goalTree(app, wide) {
  const channel = app.places().find(({ id }) => id === app.state.channel);
  const { goal, asked } = headOf(app, app.state.channel);
  const wants = [goal, channel && channelText({ deadline: channel.deadline })].filter(Boolean).join(" · ");
  return (wants || asked) && row({ key: "goal", h: 32, px: 20, pb: 1, wide: true, center: true, sides: [0, 0, 1, 0] }, col({ h: 31, wide: true, maxw: wide },
    row({ pin: [0, 0, 0, wants ? 0 : -4], gap: 7 },
      wants && text(wants, { size: 13, color: "quiet", cut: true, shrink: true, help: wants }),
      asked && row({ key: "asked in", px: 4, radius: CORNER.mark, hover: "hover", role: "button", label: asked.title, do: ["go", asked.id] }, text(asked.title, { size: 13, color: "quiet" })))));
}

/** It is in the same place when its sidebar is hidden, and then it says if something there notifies the person. */
function sideButton(where, isSeen, calls, isEmpty) {
  if (isEmpty) return iconButton(`panel-${where}`, `The ${where} sidebar is empty`, ["door", where], { key: `door ${where}` });
  const isCalled = !isSeen && calls;
  return iconButton(`panel-${where}${isCalled ? "-calls" : ""}`, `${isSeen ? "Hide" : "Show"} the ${where} sidebar`, ["side", where], { expanded: isSeen, ...(isCalled && { color: "accent" }) });
}

/**
 * @param {any} app
 * @param {{ left: boolean, right: boolean, calls: { left: boolean, right: boolean }, center?: any, empty: { left: boolean, right: boolean }, naming?: any, filters?: any, search: any }} how whether each sidebar is seen, notifies
 *   the person or has no part, the view that is in the center, the field of another name, the filters of that view, and what searchTree() gives
 */
export function headerTree(app, { left, right, calls, empty, center, naming, filters, search }) {
  const isPage = center?.kind === "pages" && !app.state.center;
  const channel = !center || isPage ? app.places().find(({ id }) => id === app.state.channel) : undefined;
  const about = channel?.description;
  return row({ key: "header", y: 0, h: 52, pr: 12, pb: 1, gap: 8, wide: true, drag: true, sides: [0, 0, 1, 0] },
    { t: "start", in: [sideButton("left", left, calls.left, empty.left)] },
    channel && row({ shrink: true }, // the dots are as far from the box of the name as the slash is, at its other side
      row({ shrink: true }, crumbs(app, channel.name, app.can("member") && renamesHere(channel.name, app.views()) ? channel.id : undefined, naming)),
      iconButton("more", "What to do with it", ["options", channel.id, "channel options"], { key: "channel options", pt: 2 })),
    about && !naming && text(about, { size: 13, color: "quiet", pl: 6, cut: true, grow: 1, basis: 0, shrink: true, help: about }),
    !channel && (center || !left) && text(center?.title ?? "guri", { pl: 6, size: 15, weight: 600, track: -0.01 }),
    !channel && !center && iconButton("more", "What to do with it", ["options", null, "channel options"], { key: "channel options", pt: 2 }),
    (!about || naming) && space(),
    { t: "tools", in: [filters, search,
    sideButton("right", right, calls.right, empty.right)].filter(Boolean) });
}
