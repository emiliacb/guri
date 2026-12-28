# board

All the chats with a goal that you have with your agents and with other people, whoever opened them, in four columns. The face of a card is the one of who does it:

- **To do**: nobody has worked in it yet. The one of an agent starts alone when the ones that go before it are done, and the one of a person when they press Start.
- **In progress**: an agent works in it, or a person started.
- **Blocked**: it needs an answer, it failed, or it is one of these two. The card says which.
  - Waiting: it goes on alone when another chat ends or a time comes.
  - Stopped: somebody stopped it, or took it out of Done. It goes on when somebody writes in it, and says how many chats go after it.
- **Done**: its goal was met. Who does it said so, or you moved it here.

The archived ones, done or not, are in no column: they are in Archived, at the bottom of the right sidebar.

Drag a card to another column with the mouse or, on a phone, hold it first. With the keys, `m` takes the chosen card, ← → move it and Enter leaves it there. An agent moves its own when you ask in your conversation with it. It stays there until something new happens in its chat: you write in it, or its agent answers. Moving a card to Done says that its goal was met: its agent stops if it was working, and what waits for it starts. Moving it back opens it again, and its agent starts when you write in it. The other moves start and stop nothing.

Filters, over the columns, opens a panel with what you want to see: what some agents or people do, the ones with something said in some days, or only the ones that need you. There you also choose the order: the last activity first, by name or by hand. Drag a card inside its column to order it by hand, or take it with `m` and use ↑ ↓. A new chat is at the top of that order.

What you choose is yours: it is kept in `board.json`, in the folder of the data, by the name of each person, and only your screens get it.

A card has the goal of its chat and a summary of its last message: what is being done and at which step. A small model writes it, haiku if you do not choose another one, in the language of the messages. Without one, the card says how the chat is, like what its agent does now or its result, and one that needs you always shows its question. What two people say goes to no model, so their cards have no summary. Below is the last image or link that the agent sent.

The summaries spend the key of this guri. One is written only when the last message of a chat is another one, or was edited, and somebody is looking at the board, three at a time, and it is kept with the chat. In the settings, in Board, the owner chooses the model or turns them off. A model that spends the account of a person cannot write them.

The link Board opens it, and a card opens its chat. By their last activity, the newest are first, and one that waits goes after the ones that it waits for.

You open a chat with a name and a goal, like `@guri/trip`, and any agent opens one when you ask it for something that takes work. With the plugin off the chats go on as always, and only the columns are not there.
