/** What a text can be given while it is written, once for every screen that has Rubric, which does it: `name` is what it calls each one. The browser loads this file too. */

/** @type {{ name: string, title: string, image: string, sign: string, key?: string }[][]} by groups, with the Markdown that each one writes, and its key with Cmd, or with Ctrl where there is none */
export const FORMATS = [
  [{ name: "heading-1", title: "Title", image: "title", sign: "#" }, { name: "heading-2", title: "Small title", image: "subtitle", sign: "##" }],
  [{ name: "bold", title: "Bold", image: "bold", sign: "** **", key: "b" }, { name: "italic", title: "Italic", image: "italic", sign: "* *", key: "i" }, { name: "strike", title: "Strike", image: "strike", sign: "~~ ~~" }, { name: "code", title: "Code", image: "code", sign: "` `" }, { name: "link", title: "Link", image: "link", sign: "[ ]( )" }],
  [{ name: "bullet", title: "List", image: "list", sign: "-" }, { name: "number", title: "Numbers", image: "numbers", sign: "1." }, { name: "task", title: "Tasks", image: "tasks", sign: "[ ]" }, { name: "quote", title: "Quote", image: "quote", sign: ">" }],
  [{ name: "fence", title: "Block of code", image: "fence", sign: "```" }, { name: "table", title: "Table", image: "table", sign: "| |" }, { name: "rule", title: "Divider", image: "divider", sign: "---" }, { name: "picture", title: "Picture", image: "image", sign: "![ ]( )" }, { name: "picture", title: "Preview of a link", image: "preview", sign: "![ ]( )" }],
];

const FEW = ["bold", "italic", "link", "bullet"];

/** The ones over what is selected in a message, and the groups of the rest. */
export const SHORT = FORMATS.flat().filter(({ name }) => FEW.includes(name));
export const REST = FORMATS.map((group) => group.filter(({ name }) => !FEW.includes(name)));

/** What a line can be, with what it is now `checked`. */
export function kindsOf(now) {
  const heading = now.find((name) => name.startsWith("heading"));
  const is = !heading ? "text" : heading === "heading-1" ? heading : "heading-2"; // the smaller ones have no name of their own
  return [{ name: "text", title: "Text", image: "text" }, ...FORMATS[0]].map(({ name, title, image }) => ({ name, title, image, checked: name === is }));
}
