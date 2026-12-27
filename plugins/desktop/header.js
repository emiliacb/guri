/** What is above the conversation: where it is, and what that channel is for. */
import { channelText, headOf, renamesHere, titleOf } from "guri/ui";
import { LOW, avatar, badge, icon, iconButton, row, space, text } from "./elements.js";
import { LIGHTS } from "./left.js";
import { WORDS, insetOf } from "./thread.js";

const OUT = 5.5; // a button of the bar is wider than its icon on each side, and the icon is what is on the line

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
    const place = !last && app.places().find((one) => one.name === path);
    const said = titleOf(app.views(), path);
    const isPage = said !== path;
    const sign = i || isPage ? undefined : name.startsWith("@") ? [avatar(app, part), row({ w: 8 })] : text("#", { color: "quiet", size: 15, track: -0.01 });
    const slash = i > 0 && text("/", { color: "quiet", size: 15, track: -0.01, pl: 8, pr: 8 });
    if (last && field) return [slash, sign, field];
    const shown = text(isPage ? said : i ? part : part.slice(1), { size: 15, weight: last ? 600 : 400, track: place ? 0 : -0.01, color: last ? "text" : "quiet", cut: last });
    const press = last ? renames && { key: "name", label: `Rename ${said}`, do: ["rename", renames] } : place && { key: `up ${place.id}`, label: said, help: `Go to ${said}`, do: ["go", place.id] };
    return [slash, row({ h: 32, px: 6, radius: 8, ...(last && { shrink: true }), ...(press && { hover: "hover", role: "button", ...press }) }, sign, shown)];
  });
}

/** What is below the header: the goal of the channel with its date, and where a chat was asked. */
export function goalTree(app, room) {
  const channel = app.places().find(({ id }) => id === app.state.channel);
  const { goal, asked } = headOf(app.places(), app.state.channel, app.views());
  const wants = [goal, channel && channelText({ deadline: channel.deadline })].filter(Boolean).join(" · ");
  return (wants || asked) && row({ key: "goal", h: 32, pl: insetOf(room) - (wants ? 0 : 4), pr: 20, pb: 1, gap: 7, wide: true, sides: [0, 0, 1, 0] },
    wants && text(wants, { size: 13, color: "quiet", cut: true, shrink: true, help: wants }),
    asked && row({ key: "asked in", px: 4, radius: 5, hover: "hover", role: "button", label: asked.title, help: "Go to where it was asked", do: ["go", asked.id] }, text(asked.title, { size: 13, color: "quiet" })));
}

/** It is in the same place when its sidebar is hidden, and then it says if there is something new in it. */
function sideButton(where, isSeen, isNew, keys) {
  const made = iconButton(`panel-${where}`, `${isSeen ? "Hide" : "Show"} the ${where} sidebar`, ["side", where], { helpkeys: isSeen ? [] : [keys], expanded: isSeen });
  return isSeen || !isNew ? made : { ...made, in: [...made.in, badge(2, 1, { label: "Something new", role: "status" })] };
}

/**
 * @param {any} app
 * @param {{ left: boolean, right: boolean, news: { left: boolean, right: boolean }, center?: any, naming?: any, filters?: any, keys: string, search: string, room: number }} how whether each sidebar is seen, has something
 *   new, the view that is in the center, the field of another name, the filters of that view, the keys of the left sidebar and of the search, and how wide it is
 */
export function headerTree(app, { left, right, news, center, naming, filters, keys, search, room }) {
  const isPage = center?.kind === "pages";
  const channel = !center || isPage ? app.places().find(({ id }) => id === app.state.channel) : undefined;
  const about = channel?.description;
  const isTalk = !center && app.state.channel !== null; // then the bar begins where the column does
  const start = isTalk ? Math.max(insetOf(room) - OUT, left ? 0 : LIGHTS) : left ? 12 : LIGHTS;
  const toggle = sideButton("left", left, news.left, keys);
  return row({ key: "header", h: 52, pl: start, pr: 12, pb: 1, gap: 8, wide: true, drag: true, sides: [0, 0, 1, 0] },
    row({ gap: 2, shrink: true }, isTalk ? row({ w: Math.max(28, insetOf(room) + WORDS - 8 - start) }, toggle) : toggle, // closer than the rest, so the text of the name stays where the box around it is not seen
      channel && row({ shrink: true }, // the dots are as far from the box of the name as the slash is, at its other side
        row({ shrink: true }, crumbs(app, channel.name, renamesHere(channel.name, app.views()) ? channel.id : undefined, naming)),
        iconButton("more", "What to do with it", ["options", channel.id, "channel options"], { key: "channel options", helpkeys: ["⌃O"] }))),
    about && !naming && text(about, { size: 13, color: "quiet", pl: 6, cut: true, grow: 1, basis: 0, shrink: true, help: about }),
    !channel && (center || !left) && text(center?.title ?? "guri", { size: 15, weight: 600, track: -0.01 }),
    (!about || naming) && space(),
    filters,
    room < 640 ? iconButton("search", "Search", ["seek", "", "search"], { key: "search", helpkeys: [search] })
      : row({ key: "search", w: 200, h: 32, px: 10, gap: 8, radius: 8, fill: "raised", border: "line", edge: "strong", shadow: LOW, role: "button", label: "Search…", do: ["seek", "", "search"] },
        icon("search", { size: 15 }), text("Search…", { size: 13.5, color: "quiet", grow: 1, basis: 0, shrink: true, cut: true }), text(search, { size: 12, color: "faint" })),
    sideButton("right", right, news.right, "⌃⌘R"));
}
