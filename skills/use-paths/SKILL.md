---
name: use-paths
description: Use what guri does from a script, by path, without a screen
---

The gateway has to be open. Every path takes one object and checks what that person can do.

```js
import { homedir } from "node:os";
import { connect } from "/path/to/ui.js"; // src/ui.js of the project, or ~/.guri/included/src/ui.js with the binary

const { call, close } = await connect(`ws+unix://${homedir()}/.guri/guri.sock`, (event, data) => {}); // view/changed has the messages
await call("session/open", { name: process.env.GURI_NAME, password: process.env.GURI_PASSWORD });
await call("status/edit", { name: "doing", key: "d" });
await call("channel/edit", { target: "terminal", status: "doing", deadline: "2027-01-31" });
close();
```

| Path | Input |
|---|---|
| message/send | channel, text |
| channel/enter, channel/join, channel/create | target: terminal/trip or @guri/trip |
| channel/rename | target, and name, the new last part |
| channel/edit | target, and any of status, goal, description, deadline, before |
| status/edit | name, and any of pinned, collapsed, key, rename, remove, before |
| view/open | channel. Its messages arrive in view/changed |

A channel can be its path or its id, and what returns a channel returns its id: keep that one, because the path can change. In a private conversation, like @guri, the status is the one of the agent. `before` is the one it goes above, or null for the end. The list is `API` in src/gateway.js: a new path goes there.

Never ask for the password in a chat: the person sets it in the environment. A bot does not need this for its own channels, it has the tool `call`, with its paths in src/actions.js.
