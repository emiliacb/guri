# wiki

Pages that people and agents write together. The link Wiki opens them.

- A page is seen in one of three modes, which the ⋯ menu of the top bar and `m` change. Edit writes the page, and Done goes back to Preview. Preview is to read it, Source to write its Markdown, and Live preview to write it as it is read, where the marks are only seen next to the cursor. The terminal has no Live preview. Each person chooses in Settings → Wiki the one in which pages open.
- Anybody who can read a page can change it, and nothing is saved until Save. Every version is kept, and the line below the text shows them.
- That line also says who verified last that all of the page is still right, a person or an agent. Who saves a page verifies it, and Verify, or `v`, does it without changing anything. It is only for the text that was read: if somebody changed it since, it has to be read again.
- A verification never expires, unless the owner writes how many days it lasts in Settings → Wiki. `"plugins": { "wiki": { "days": 90 } }` in `config.json` does the same.
- If somebody saved the page while you were writing, you are told before yours goes over it.
- `[[name]]` is a link to another page, and creates it if there is none. While you write one, the pages that fit are shown.
- The agents find, read and save the pages from any conversation, and only the ones that everybody there can read.
- A page is archived, and brought back, from its options. An archived one and the ones inside it are not in the pages, the search or the links, and the list of the pages has them at its end.
- A person deletes a page from its options, after a confirmation. Its text and all its versions go, and cannot be brought back. The pages inside it go one level up. An agent cannot delete one.
- The link Wiki opens the last page that you opened, and a new wiki has none. Below the list of the pages are the last ones that you opened and the last ones that somebody changed.
- A page is a channel inside `#wiki`, which is not a page and is not shown, and its text is one message there, so there is nothing else to keep. What is written in the channel in another way goes below the text, until somebody saves the page.
- With the plugin off the pages are channels like the others.
