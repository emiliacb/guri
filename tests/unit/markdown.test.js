import { expect, test } from "bun:test";
import { parseMarkdown } from "../../src/markdown.js";

/** The spans in short: b, i, s or c before what is bold, italic, struck or code, and the address of a link after it. */
const short = (spans) => spans.map(({ text, bold, italic, strike, code, href }) => {
  const style = [bold && "b", italic && "i", strike && "s", code && "c"].filter(Boolean).join("");
  return style || href ? `${style}{${text}}${href ? `(${href})` : ""}` : text;
}).join("");
const inline = (text) => parseMarkdown(text).map(({ spans }) => short(spans)).join(" / ");
const types = (text) => parseMarkdown(text).map(({ type }) => type).join();
/** Every text in it, in order. */
const words = (data) => Array.isArray(data) ? data.map(words).join(" ") : [data.language, data.text, ...["spans", "items", "blocks", "rows"].map((key) => data[key] && words(data[key]))].filter(Boolean).join(" ");

test("the styles of a text", () => {
  expect(inline("**bold** *it* _it_ ~~gone~~ `a*b` ***both***")).toBe("b{bold} i{it} i{it} s{gone} c{a*b} bi{both}");
  expect(inline("**a *b* c** *a **b***")).toBe("b{a }bi{b}b{ c} i{a }bi{b}");
  expect(inline("**Nota:** el **ñandú**, (**x**)")).toBe("b{Nota:} el b{ñandú}, (b{x})");
  expect(inline("这是**粗体**文字")).toBe("这是b{粗体}文字");
  expect(inline("``x ` y`` \\*no\\* some\\_file")).toBe("c{x ` y} *no* some_file");
  expect(inline("one\n  two  \nthree")).toBe("one\n  two\nthree");
});

test("names, paths, marks and what is half written stay as they are", () => {
  for (const text of [
    "some_file_name and __init__ and __init__.py", "src/*.js and tests/*.js", "**/*.js, src/** and **/*.ts", "ls *.js|*.ts", "f(*args, **kwargs)", "2**3**4 5*3*2 a * b * c",
    '"*" and "*"', "SELECT *, count(*) /* all */", "~/a ~/b ~~x", "[image 0123456789abcdef.jpg]", "@some_name_ #a_b_ #sales", "/config key value", "**bold", "`code", "[text](src", "[text]", "[x](src/a_b_c.js:12)",
    "#sales", "-5", "+ 5", ">_<", "a | b", "<b>x</b> <script>alert(1)</script> &lt;",
  ]) expect(inline(text)).toBe(text);
});

test("only http, https and mailto are links", () => {
  expect(inline("[**a** b](https://x.com/a_(b)_c)")).toBe("b{a}(https://x.com/a_(b)_c){ b}(https://x.com/a_(b)_c)");
  expect(inline("see https://x.com/a_b_c. (http://x.org/F_(x)) **https://x.com**")).toBe("see {https://x.com/a_b_c}(https://x.com/a_b_c). ({http://x.org/F_(x)}(http://x.org/F_(x))) b{https://x.com}(https://x.com)");
  expect(inline("[me](mailto:a@b.c) ![pic](https://x.y/z.png) [](https://e.com)")).toBe("{me}(mailto:a@b.c) {pic}(https://x.y/z.png) {https://e.com}(https://e.com)");
  for (const address of ["javascript:alert(1)", "JAVASCRIPT:alert(1)", "data:text/html,x", "file:///etc/passwd", "//evil.com", "java\nscript:x", " https:javascript:x"]) expect(inline(`[x](${address})`)).toBe(`[x](${address})`);
});

test("the blocks, and which ones had an empty line above", () => {
  const text = "# Title\ntext\n\n\n> quoted\n> - inside\n\n---\n~~~\nraw **x**\n~~~\n## Other";
  expect(parseMarkdown(text)).toMatchObject([
    { type: "heading", level: 1, apart: false }, { type: "paragraph", apart: false }, { type: "quote", apart: true, blocks: [{ type: "paragraph" }, { type: "list" }] },
    { type: "rule", apart: true }, { type: "code", text: "raw **x**", apart: false }, { type: "heading", level: 2 },
  ]);
  expect(types("\n\ntext\n\n")).toBe("paragraph");
  expect(parseMarkdown(" \n")).toEqual([]);
});

test("lists inside lists, with their numbers as they were written and their boxes", () => {
  const [list, ...others] = parseMarkdown("3. one\n  - [x] done\n  - [ ] not\n     deep\n\n7) two\n\n   more");
  expect(others).toEqual([]);
  expect(list.items.map(({ mark, apart }) => [mark, apart])).toEqual([["3.", false], ["7)", true]]);
  expect(list.items[0].blocks[1].items.map(({ mark, blocks }) => [mark, short(blocks[0].spans)])).toEqual([["☑", "done"], ["☐", "not\ndeep"]]);
  expect(list.items[1].blocks).toMatchObject([{ type: "paragraph" }, { type: "paragraph", apart: true }]);
  expect(types("- a\n1. b\ntext")).toBe("list,list,paragraph");
});

test("a code keeps its spaces, and is one before it is closed", () => {
  expect(parseMarkdown("```js\n  a\n\n\tb\n```")).toEqual([{ type: "code", language: "js", text: "  a\n\n\tb", apart: false }]);
  const tabbed = "```\n\ta\tb\n```";
  for (const text of [tabbed, tabbed.replace(/^/gm, "> "), tabbed.replace(/^/gm, ">").replace(">```", "> ```").replace(/>```$/, "> ```"), `- x\n\n${tabbed.replace(/^/gm, "  ")}`, `-\tx\n\n${tabbed.replace(/^/gm, "   ")}`]) expect(words(parseMarkdown(text))).toEndWith("\ta\tb");
  expect(parseMarkdown("````\n```\nx\n```\n````")).toMatchObject([{ text: "```\nx\n```" }]);
  expect(parseMarkdown("text\n```py\nopen")).toMatchObject([{ type: "paragraph" }, { type: "code", language: "py", text: "open" }]);
  const [list, after] = parseMarkdown("- a\n  ```\nout\n  ```\nafter **x**");
  expect(list.items[0].blocks[1]).toMatchObject({ type: "code", text: "out" });
  expect(short(after.spans)).toBe("after b{x}");
});

test("a table, with cells of more and codes with a |", () => {
  const [table, after] = parseMarkdown("| a | b |\n|:--|:-:|\n| `x|y` | 1 \\| 2 | more |\nend");
  expect(table.align).toEqual(["left", "center"]);
  expect(table.rows.map((row) => row.map(short))).toEqual([["a", "b"], ["c{x|y}", "1 | 2", "more"]]);
  expect(after.type).toBe("paragraph");
  expect(types("a | b\nc | d")).toBe("paragraph");
});

test("a ] after two \\ is not escaped, so it closes its link, and the text ends", () => {
  expect(inline("[\\\\](https://e.com) https://e.com")).toBe("{\\}(https://e.com) {https://e.com}(https://e.com)");
  expect(inline("[a\\\\](https://e.com)")).toBe("{a\\}(https://e.com)");
  expect(inline("[https://q.w\\``a](https://e.com) `` https://e.com")).toBe("{https://q.w\\``a}(https://e.com) `` {https://e.com}(https://e.com)");
  expect(inline("[a\\](https://e.com) \\\\]")).toBe("[a]({https://e.com}(https://e.com)) \\]");
});

test("strange texts do not lose words, fail or take long", () => {
  const pieces = ["*", "**", "_", "~~", "`", "```", "[", "](", ")", "!", "|", "|-|-|", "\n", "\n\n", "> ", "- ", "1. ", "# ", "  ", "\\", "https://x.y", "[x] ", "word", "ñ", "👩‍🚀", "日本"];
  let seed = 7;
  const next = () => (seed = (seed * 16_807) % 2_147_483_647);
  const lettersOf = (text) => text.match(/[\p{L}\p{Extended_Pictographic}]/gu)?.join("") ?? "";
  for (let i = 0; i < 3_000; i++) {
    const text = Array.from({ length: 1 + next() % 25 }, () => pieces[next() % pieces.length]).join("");
    const shown = lettersOf(words(parseMarkdown(text)));
    if (!/\]\(https/.test(text) && !/\[x\] /.test(text)) expect([text, shown]).toEqual([text, lettersOf(text)]);
  }
  const start = performance.now();
  for (const piece of ["*", "_a", "**a ", "(__", "[", "[a](", "`", "`a``b", "> ", "- ", "- a\n", "|", "|-|\n", "https://x)", "\\", "  ```\n- a\n", "```\n"]) parseMarkdown(piece.repeat(100_000 / piece.length));
  expect(performance.now() - start).toBeLessThan(2_000);
});
