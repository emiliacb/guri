/** A message with all the Markdown that the UIs draw, and the words that each of them has to show, in this order. The terminal also shows the addresses. */
export const MARKDOWN = `# The plan
Two lines, with **bold**, *italic*, ~~gone~~ and \`code with  spaces\`.
The files some_file_name.js, src/*.js and __init__ stay, for @guri in #sales.

1. First, with a [guide](https://example.com/a_b) and a text that is long enough to go on in the next row of any screen that is not very wide
   - [x] done
   - [ ] not yet 日本語 👩‍🚀
2. Then https://example.com/x_y.

\`\`\`js
if (a) {
    run("<img src=x onerror=broken()>", "a line of code that is so long that it does not fit in a narrow page, or in a terminal");
}
\`\`\`

> A quote with **weight**

| Name | Count | Note |
|:--|--:|:-:|
| \`a|b\` | 12 | <b>text</b> |
| 日本 | 3 | [x](javascript:alert(1)) |

---
The end [image 0123456789abcdef.jpg] **not closed`;

export const WORDS = `The plan Two lines, with bold, italic, gone and code with spaces.
The files some_file_name.js, src/*.js and __init__ stay, for @guri in #sales.
1. First, with a guide and a text that is long enough to go on in the next row of any screen that is not very wide
☑ done ☐ not yet 日本語 👩‍🚀 2. Then https://example.com/x_y.
js if (a) { run("<img src=x onerror=broken()>", "a line of code that is so long that it does not fit in a narrow page, or in a terminal"); }
A quote with weight
Name Count Note a|b 12 <b>text</b> 日本 3 [x](javascript:alert(1))
The end [image 0123456789abcdef.jpg] **not closed`.replace(/\s+/g, " ");
