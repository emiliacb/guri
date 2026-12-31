-- The tables of chat.db, where guri keeps everything that is said and who says it. The rest of the data is in files next to it:
-- the settings in config.json, the images in images/ and the plugins of each person in plugins/.
--
-- db.js runs this file each time that guri opens. It creates what is missing, and does not change a table that already exists: after
-- editing one here, a chat.db that already has it needs the same change by hand, or a new start.
--
-- What points to an agent or a status has its name, which changes there too when it does. A channel is pointed to by its id.
--
-- The bots can read this database with bash. So it never has a key, a token or a password that they can read: only
-- the hash of the passwords, of the sessions and of the invitations, and the accounts in subscriptions, which are encrypted.

-- What a channel or an agent can be in, like todo, doing and done. Each person can create the ones they want, and a new
-- database has only the one below. They are shared: everybody sees the same ones, and they are the same for the channels and for the agents.
CREATE TABLE IF NOT EXISTS statuses (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  -- Nothing reads this one or the next two.
  key TEXT UNIQUE,
  pinned INTEGER NOT NULL DEFAULT 0,
  collapsed INTEGER NOT NULL DEFAULT 0,
  -- The order, after the one below, which is always the first. Lower goes first.
  position INTEGER NOT NULL
);

-- The one that is always there. No row of channels or agents points to it: a channel shows it, over its own status, while a bot is
-- answering in it.
INSERT OR IGNORE INTO statuses (name, pinned, position) VALUES ('working', 1, 0);

-- Where people and bots talk. There are two kinds, and only the path tells which one it is:
--   terminal, terminal/trip        a channel. A bot only gets the messages that name it with an @, or all of them if its level in the table seen says so.
--   guri/emilia, guri/emilia/trip  a private conversation, because the first two names are agents. The bot answers everything.
--                                  On the screen of emilia they are @guri and @guri/trip.
-- A channel can also be work with a goal: that is what the status, the goal and the deadline are for.
CREATE TABLE IF NOT EXISTS channels (
  -- What the messages, the agents and the screens keep.
  id INTEGER PRIMARY KEY,
  -- The names from the first level to this one, with a / between them. What is above a channel is what is before the last /.
  -- They are kept as they were written, and places.js says which ones are good and which ones are the same place, like Sales and sales.
  -- Another name changes it here, in the ones inside, and in config.json, which has the settings of each channel by its path.
  -- Changing it by hand leaves those settings behind, and one of them is whether the channel is private.
  -- One that was deleted stays as the first level, a dot and its id, like wiki/.12, with nothing in its messages, so no other one gets its id.
  path TEXT NOT NULL UNIQUE,
  -- Its status. Deleting one leaves its channels without it. The first level of a private conversation
  -- does not use this one, but the status of the agent it is with. In a chat it is the column of the board where somebody
  -- put it: to do, in progress, blocked or done. Something new in the chat empties it.
  status TEXT REFERENCES statuses(name) ON UPDATE CASCADE ON DELETE SET NULL,
  -- What has to be true for it to be done. The bots get this and the rest of the row each time that they answer in the channel.
  -- In a sealed database this, the description, and what the log has of both open only with the key of the channel.
  goal TEXT,
  -- Anything else that is good to know about it.
  description TEXT,
  -- 2027-01-31, or 2027-01-31 18:00, in the time of this computer. Nothing happens on its own when it passes.
  deadline TEXT,
  -- What it had before each change, as JSONB, oldest first: [{"at": 1798150000000, "by": "emilia", "was": {"goal": "..."}}].
  -- To read it by hand: SELECT json(log). NULL if nothing changed.
  log BLOB,
  -- The order inside its level. NULL until somebody moves one, and those go last, by path.
  position INTEGER,
  -- The file of the folder of the images with its picture, as pictures.js writes it. NULL for its icon.
  picture TEXT,
  -- Only in a sealed database. Where a bot reads, and where none of its people holds it yet: the key of this channel, sealed with the
  -- one of the gateway, which is never in this folder, so the bots go on after the gateway opens again with nobody there. Where no bot
  -- reads: only a stamp of that key, made with the one of the gateway, with a ! before if it has to change when one of its people
  -- opens it. NULL in a channel that uses the key of the one above, as locks.js says.
  key TEXT
);

-- Everybody who can write: people and bots are the same, except for what they have in model and password.
CREATE TABLE IF NOT EXISTS agents (
  id INTEGER PRIMARY KEY,
  -- What goes after the @. Lowercase letters, numbers, - and _. It cannot be the first name of a channel, because then
  -- nobody could tell a channel from a private conversation.
  name TEXT NOT NULL UNIQUE,
  -- Only for a bot: the model it has, by its name. It is one of the `models` that a provider offers in its path
  -- provider/<name>/ask, or the one of an agent that a plugin brings with agent/<name>/ask. Those paths are in the plugin.json
  -- of the plugins, so there is no table of models. NULL for a person, and that is what tells them apart.
  model TEXT,
  -- Only for a person: the hash that Bun.password makes. NULL if they cannot log in, like a bot, or like a person who was invited
  -- and has not chosen it yet, or whose access was taken away.
  -- The first one who has it is the owner, the person who opened this guri for the first time, until log says that another one is.
  password TEXT,
  -- Who they are, in any words. For a person, what the others should know of them. For a bot, its personality, what it is for and how
  -- it works: it reads it in its prompt, in every step. A bot also reads the ones of who asks and of the other bots of
  -- the channel, and the start of the ones of the other people there.
  profile TEXT,
  -- What the screens show instead of the name, like Emilia Rivers, as fullname.js lets it be. Two can have the same. NULL to show the name.
  fullname TEXT,
  -- Of the name on the screen, as #rrggbb. NULL for the usual one.
  color TEXT,
  -- The file of the folder of the images with the picture that was chosen, as pictures.js writes it. NULL for the little animal.
  picture TEXT,
  -- The name of who created it, which can change its picture if it is another bot. NULL if nobody did, or if nobody wrote it down.
  creator TEXT,
  -- JSON, like {"<model>": "..."}: the accounts that a person connected, by the model of the bots that use each one. A provider
  -- or an agent that has a path `account` next to its `ask` spends the account of who asks and not the key of this guri, so its bots
  -- only answer to the people who have theirs here. guri never uses the
  -- login that this computer has. A person connects theirs in their settings, or when they write to one of those bots.
  -- Each one is encrypted, as vault.js says, with a key that comes from the password of that person and from their salt. guri only has
  -- that key in memory, since they log in and until the gateway closes. Without the password nobody can recover it.
  -- The ones with a / in their name, like {"<plugin>/<what>": "..."}, are secrets that a plugin keeps for that person, as kept.js says.
  subscriptions TEXT NOT NULL DEFAULT '{}',
  -- Random, and another one for each person, so the same password does not give the same key. It is not a secret. NULL until they
  -- log in for the first time. Without it what is in subscriptions cannot be opened.
  salt TEXT,
  -- One of the same statuses as the channels, and one for everybody: if emilia puts guri in doing, ana sees it there too.
  status TEXT REFERENCES statuses(name) ON UPDATE CASCADE ON DELETE SET NULL,
  -- What it had before each change, as in channels. Of the password it only says whether there was one, as "access", and nothing of the
  -- accounts: the bots can read this. When the owner gives guri to another person, both have there whether they were the "owner".
  log BLOB,
  -- The order. NULL until somebody moves one, and those go last, from the oldest to the newest.
  position INTEGER,
  -- Only for a person: the bridge that tells them what none of their screens has seen, or NULL for none. The address is the one of the
  -- account that they linked, in bridges.json, and without that link nothing is sent.
  away TEXT,
  -- The id of the last message that they were told of, or that had nothing to tell. It goes on from here after guri opens again.
  told INTEGER,
  -- Only for a person, in a sealed database. JSON: {"pub": "...", "sig": "...", "priv": "...", "rec": "..."}, their X25519 pair. `sig`
  -- is the stamp of the public key, made with the key of the gateway. The private key is sealed with the key that their password
  -- gives, the same one of subscriptions, and in `rec` with their recovery code, which is never kept. The owner also has `gate`, the
  -- key of the gateway sealed with that code. `was` has what each pair from before held, as [{"keys": {...}, "next": "..."}], and `next`
  -- the private key of the pair after it, sealed to that one, so the code of the first opens them all. `held` is what they had when
  -- they lost their access. NULL until they log in for the first time.
  key TEXT,
  -- JSON: {"<channel id>": "..."}, the key of each channel where no bot reads that they are in, sealed to their public key. Only the
  -- channels that decide who reads them have a key.
  keys TEXT NOT NULL DEFAULT '{}'
);

-- What everybody said and did, each thing once. No row is deleted from here, except when the owner starts from zero: a message or a page that is
-- deleted leaves its rows empty, and /clear and /compact only add a message that says from where the bot starts again. What a bot remembers, and what it still has to answer, is computed from this table when guri
-- opens, so it can be closed at any moment.
CREATE TABLE IF NOT EXISTS messages (
  -- Also the order: a higher one was saved later.
  id INTEGER PRIMARY KEY,
  -- When, in milliseconds since 1970.
  at INTEGER NOT NULL,
  channel INTEGER NOT NULL REFERENCES channels(id),
  author TEXT NOT NULL REFERENCES agents(name) ON UPDATE CASCADE,
  -- JSONB, the binary JSON of SQLite. To read it by hand, with sqlite3 3.45 or later: SELECT json(content) FROM messages, or only a
  -- field, content ->> '$.text'. To write it, jsonb('{"text": "hello"}'). The oldest rows can have it as a text, and both are read alike.
  -- The type Content in types.js explains each field. These are the usual ones:
  --   {"text": "hello"}                                         what somebody said
  --   {"text": "@helper look for it", "sent": true, "asked": 8}  what a bot wrote in another channel, with the id of the message that made it do it
  --   {"text": "and the dates?", "quote": 7}                    what a person answered to the message 7. If that one is in another channel, this one starts a thread of it
  --   {"text": "hello", "once": 5021738}                        with the number that its screen gave it, to know it if it comes again
  --   {"text": "opened a subchannel", "child": 9}               with the id of the channel that was created
  --   {"text": "opened a chat", "child": 31}                    the same for a chat, which is a channel with a goal where one agent works
  --   {"text": "Write the page", "sent": true, "asked": 8, "task": {"from": 4, "waits": [30]}}
  --                                                             the first message of a chat: what to do, the channel where it was asked, and the
  --                                                             chats that have to be done before. With "archived" when it was put away,
  --                                                             and in its "as" if it was done, or skipped so what waits for it goes on
  --   {"text": "...", "end": {"done": "..."}}                   how the agent of a chat said that it ended: done, failed, the questions that it asks, or
  --                                                             "until" when it waits, in milliseconds since 1970
  --   {"text": "...", "sent": true, "asked": 40, "from": 31}    what the bot of a chat, in the channel 31, sent to the one that opened it, or the other way
  --   {"text": "@guri check the mail", "first": "2027-01-31T09:00:00.000Z"}
  --                                                             for later, so nobody answers it: a plugin asks to write it again when its
  --                                                             time comes. "every" is how often, as the plugin says it, and "stopped" ends it
  --   {"text": "@guri check the mail", "asked": 12}             what was written in the name of a person, with the id of the one that they left for later
  --   {"text": "guri could not finish: ...", "system": true, "failed": true, "resets": 1798150000000}
  --                                                             what guri says of something that a person asked for and did not end well. It also has
  --                                                             "asked", the id of what asked for it, when no bot was answering
  --   {"text": ":wave:", "sticker": "0123456789abcdef.webp"}   a sticker, of the folder images/
  --   {"sticker": "0123456789abcdef.webp", "name": "wave"}      one that a person has, to send it. Only they see it
  --   {"text": "I will send it", "offer": {"to": "ana", "goal": "The contract is sent"}}
  --                                                             a task that a plugin or an agent offers there. With "answer", who accepted it or
  --                                                             dismissed it, and the chat that was opened
  --   {"hears": "<plugin>", "on": true}                         a person lets that plugin hear what they write in the channel and in the ones inside, or not. The last one counts, and without any they let it
  --   {"blocks": [...]}                                         a step of a bot, with the tools that it wants to use
  --   {"call": "toolu_01", "result": "..."}                     what one of those tools gave
  --   {"deleted": true}                                         a person deleted it. The ids and the names that say where it came from stay
  -- The people only see the ones that have a text.
  -- In a sealed database only the fields that say how a message is used are as above. Each other one has a * in its place, and
  -- they are all in "sealed", which opens with the key of the channel: {"text": "*", "sent": true, "asked": 8, "sealed": "..."}.
  -- So a query can still ask whether there is a text, and never what it says. What log has of a message is kept the same way.
  content BLOB NOT NULL,
  -- What it had before each change, as in channels. Its at and its author stay the same.
  log BLOB,
  -- Only for a bot: the last message it had read when it wrote this one. What arrived later is still waiting for an answer, and
  -- the screens use it to put each answer after its question. A bot works in several channels at once, and what it had not answered
  -- in the others is in "open", inside content. NULL for a person.
  read INTEGER REFERENCES messages(id)
);

-- What people turned on or off is asked for each time that something changes.
CREATE INDEX IF NOT EXISTS hears ON messages (channel) WHERE content ->> '$.hears' IS NOT NULL;

-- Who was told in a channel that nothing can run for them is asked for with each message of a person to a bot.
CREATE INDEX IF NOT EXISTS nowhere ON messages (channel) WHERE content ->> '$.nowhere' IS NOT NULL;

-- The plugins that agents proposed: each turn looks for the ones that were refused.
CREATE INDEX IF NOT EXISTS drafts ON messages (channel) WHERE content ->> '$.draft' IS NOT NULL;

-- Each message that a screen sends is looked for, in case it is already here.
CREATE INDEX IF NOT EXISTS once ON messages (content ->> '$.once') WHERE content ->> '$.once' IS NOT NULL;

-- What each person or bot has in each channel, or in 0, which is for all the ones where they have nothing seen: what was already there when they
-- arrived is not new for them. The private conversations have no row of who is in them, because their path says it.
CREATE TABLE IF NOT EXISTS seen (
  agent TEXT NOT NULL REFERENCES agents(name) ON UPDATE CASCADE,
  channel INTEGER NOT NULL,
  -- The id of the last message that was on a screen of theirs while it had the focus, of that channel or of any other one. It only grows.
  -- What comes after it, and is not theirs, is what the sidebars count as new.
  message INTEGER,
  -- What they want to be notified of there and in the ones inside, except for the ones with a level of their own: all, every new message;
  -- mentions, only when somebody names them, or when a bot answers what they asked or could not do it; or nothing, which still counts
  -- what is new. With none above either it is all in a private conversation and mentions in a channel.
  -- For a bot, which messages it gets, and message is the last one when that was chosen: with all it gets every one after it, with mentions
  -- only the ones that name it, and with nothing none. Without one it is mentions if it is in the bots of config.json for that channel. A
  -- private channel does not take the one of the channel above, and in a private conversation a bot has none, because it gets everything.
  level TEXT,
  -- 1 if they joined it, -1 if they made it, and if another one added them the id of the message that says so. Being in one is being in the ones inside, except for the private ones.
  joined INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (agent, channel)
) WITHOUT ROWID;

-- Only for a person who has none yet, so what is new for them is still new after guri opens again.
INSERT OR IGNORE INTO seen (agent, channel, message)
SELECT name, 0, (SELECT coalesce(max(id), 0) FROM messages) FROM agents WHERE model IS NULL;

-- Where each person is logged in. A screen or a script logs in once, with the name and the password, and gets a token: 32 random
-- bytes, which go in every request after that and are never saved here or anywhere else in the gateway. A row is deleted when its
-- person logs out, when they change their password, when their access is taken away, and after 30 days without being used.
CREATE TABLE IF NOT EXISTS sessions (
  -- What GET /sessions shows and DELETE /sessions/:id takes. It says nothing of the token.
  id INTEGER PRIMARY KEY,
  agent TEXT NOT NULL REFERENCES agents(name) ON UPDATE CASCADE,
  -- The SHA-256 of the token, in hex. The token is random and long, so nobody can go back from here to it, and a slow hash like
  -- the one of a password would only make every request slow. Whoever reads this column cannot log in with it.
  token TEXT NOT NULL UNIQUE,
  -- The key that opens the accounts of this person in agents.subscriptions, which comes from their password and was only in memory
  -- until now. It is here so that, when the gateway opens again, the screens that were open go on without asking for the password
  -- and the bots can use those accounts again. It is encrypted as vault.js says, with another key that is made from the token and is
  -- not its hash: an HMAC of the token, which cannot be computed from this table. So this is safe only because of three things, and
  -- changing one of them breaks it:
  --   - The token is never written down by the gateway: not here, not in a log, not in an address. With the database alone, or with
  --     a backup of it, nobody opens an account. With the database and a token that is still valid, they do: a token is worth as
  --     much as the password until its session is closed, so a screen must keep it where other programs cannot read it.
  --   - The row goes away with the session. After a logout, or 30 days without use, the token opens nothing.
  --   - A new password is a new key, and the accounts are sealed again with it: all the other sessions of that person are deleted
  --     then, because what they have here is the key of before. Taking the access of somebody away deletes them too.
  -- What this does not protect from is the gateway itself: while it runs it has the key in memory, as it always did.
  key TEXT NOT NULL,
  -- What the screen said of where it is, like "terminal on mini" or the name of a browser, so the person can tell their sessions
  -- apart. It is only a label: anybody can send any text.
  device TEXT NOT NULL DEFAULT '',
  -- When they logged in, and the last time that the token was used, to the minute. Both in milliseconds since 1970.
  created INTEGER NOT NULL,
  used INTEGER NOT NULL,
  -- JSON: {"ui": "...", "to": {...}, "told": 12}, where its screen is told of what is new while it is closed, as `ui` takes it, and the id of
  -- the last message that it was told of. NULL if the person did not turn it on. It is here because it has to end when the session does.
  push TEXT
);

-- The invitations that nobody has used yet. An admin makes one, and gets a code that is shown once: with it a person chooses
-- their password, and then it is deleted. It lasts a day. Whoever has the code is that person, so it travels like a password would.
CREATE TABLE IF NOT EXISTS invites (
  -- The SHA-256 of the code, for the same reason as the token of a session.
  code TEXT PRIMARY KEY,
  -- Who it is for: a person that exists, and it also works to give a new password to somebody who lost theirs, who loses the
  -- accounts they had connected. NULL if whoever uses it chooses a name, which has to be new: it never gives the place of an agent
  -- that is already there.
  agent TEXT REFERENCES agents(name) ON UPDATE CASCADE,
  -- In milliseconds since 1970. After it the code is worth nothing.
  expires INTEGER NOT NULL
);
