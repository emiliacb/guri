# task-finder

Finds a task in what a person writes to another one, like "can you send me the contract tomorrow" or "yo me encargo de la factura", and suggests it: who does it, what, and until when if the message says it. It reads English, the Spanish of Argentina, and both mixed.

There is no language model, and nothing leaves the computer of the gateway. When the first message comes, it learns from [examples.txt](examples.txt), more than a thousand invented sentences, which words and pairs of words a task has. To correct what it finds, add sentences there, also the ones that look like a task and are not.

- It would rather miss a task than suggest one that is not: a person sees at most three in a day, and never the same one again while the first is in the last 500 messages of the conversation.
- It needs to know who the message is for: the other person of the conversation, who has to have written there before, or the only one that it names with @.
- What only the messages before explain, like "I'll do it", is not suggested. Neither is what is quoted, or code.
- A time is in the clock of the gateway. A date in numbers, like 15/3, stays in the goal, because not everybody writes the day first.
- It learns from what is accepted or dismissed, for everybody in this guri: whether to suggest more or fewer of what is asked, of what is promised, and of what has a time or not. That is in `task-finder.json`, in the folder of the data, with the number of each message that had a suggestion, and never what it said.

One of each five examples is never learned. tests/unit/task-finder.test.js measures with them how many suggestions are right and how many tasks are found.
