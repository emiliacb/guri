# task-finder

Finds a task in what a person writes to another one, like "can you send me the contract tomorrow" or "yo me encargo de la factura", and suggests it: who does it, what, and until when if the message says it. It reads English, the Spanish of Argentina, and both mixed.

There is no language model, and nothing leaves the computer of the gateway. When the first message comes, it learns from [examples.txt](examples.txt), more than a thousand invented sentences, which words, pairs of words and forms of the Spanish verbs a task has, so it can also find an order with a verb that it never read, like "traducime la carta". It prefers to miss a task than to suggest a wrong one, and misses about three of ten. To correct what it finds, add sentences there, also the ones that look like a task and are not.

- It reads what everybody writes. A person turns it off for what they write in the options of the conversation.
- A person never sees the same one again while the first is among the last ten messages.
- It needs to know who the message is for: the other person of the conversation, or the only one that it names with @. Somebody who has not come in yet counts like anybody else.
- What only the messages before explain, like "I'll do it", is not suggested. Neither is what is quoted, or code.
- A time is in the clock of the gateway. A date in numbers, like 15/3, stays in the goal, because not everybody writes the day first.
- It keeps nothing.

One of each five examples is never learned. tests/unit/task-finder.test.js measures with them how many suggestions are right and how many tasks are found.
