---
name: make-plugin
description: Add a model or a screen to guri, or change or replace one, with a plugin
---

A plugin is a folder, `~/.guri/plugins/<name>/`, with `<name>.js` and `plugin.json`. guri reads it from there, and works the same without it.

**To replace one that comes with guri**, like claude, tui or wui, use its name: your folder is used instead of it, whole. To change only a part, copy it first, from `~/.guri/included/plugins/` with the binary or from `plugins/` in the project. Delete your folder to go back.

A model is a function that answers one step. `echo/echo.js`:

```js
/** @type {import("guri").Ask} */
export async function answer({ messages }) {
  return { content: [{ type: "text", text: `I read ${messages.length} messages` }], stop: "end_turn" };
}
```

`echo/plugin.json`:

```json
{ "models": { "echo": { "function": "answer" } } }
```

Write `/agent parrot echo`. With a binary, open the gateway again first. With `"personal": true` a model gets in `account` the one of who asks, and with `"account": { "title", "command" }` guri says which command gives it. The function `readAccount` gets what they paste and returns the account, or throws what is wrong. An error with `badAccount` makes guri ask for it again. `"secrets": ["NAME"]` in plugin.json keeps an environment variable away from the commands of the bots. claude-code is an example. To use a tool, return a `tool_use` block with `stop: "tool_use"`: guri runs it and asks again.

A screen has `{ "ui": { "<screen>": { "<feature>": "<function>" } } }` and opens with `guri <screen>`. The features are `FEATURES` in src/ui.js, and tui is an example. For wui, the functions go in `page.js`, because they run in the browser. While a screen is open, what you change in it is applied on its own.

Import guri with `"guri"` and `"guri/ui"`, or `"/ui.js"` in page.js.

guri reads plugin.json from the folder: the models when the gateway opens, which it does on its own when one changes, and the screens each time that one opens. To change one function of a screen without replacing its plugin, add a row to the table `ui` of chat.db. It goes over what every plugin.json says.
