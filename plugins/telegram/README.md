# telegram

Talk with the bots of guri from [Telegram](https://core.telegram.org/bots), in a private chat with a bot of your own. The gateway asks Telegram for what is new, so it needs no public address.

## Turning it on

1. In Telegram, write `/newbot` to [@BotFather](https://t.me/BotFather) and choose a name. It gives you a token: whoever has it controls the bot, so do not paste it in any chat.
2. Write `/setjoingroups` to BotFather and choose Disable. guri ignores the groups anyway.
3. Turn it on in Plugins of the settings, or add `"plugins": { "telegram": {} }` to `config.json`, and open the gateway again. It asks for the token and keeps it in the keychain, or reads it from `TELEGRAM_BOT_TOKEN`, which is the way on a server without one.
4. On a screen of guri, in Accounts of the settings, ask for a code to write from Telegram, and choose the conversation where you want to write, like @guri. The code lasts ten minutes.
5. Send that code to your bot in Telegram. From then on that account of Telegram is you.

Each person links their own. Without `telegram` in the `plugins` of `config.json` the plugin does nothing and asks for nothing.

## Using it

- What you write goes to the conversation that you chose with the code. To go to another one, send only its name: `@guri`, or `#trip`. In a channel a bot answers if you name it, as always.
- The answers come to Telegram if you asked from there. The ones to what you write on a screen stay on the screen.
- The /commands work, except `/settings` and the ones that move a screen.
- It reads text, photos and stickers, and a sticker of an agent arrives as one. Each photo of an album is a message, and for now the gateway can only read photos on macOS. A sticker that moves is only its first picture.
- It does not see your edits, or the message that you reply to: write again what matters.
- A bot that uses your own account only works if you logged in on a screen since the last time that the gateway opened. If not, it tells you.
- `/unlink` in Telegram, or Unlink in Accounts of the settings, ends it. Nothing answers you there anymore.

## Who can write to the bots

**Whoever writes to a bot can run commands as the user of the gateway**, unless a plugin runs them somewhere else.

- Anybody can find your bot in Telegram. Who is not linked gets no answer, and nothing of theirs is saved or given to a bot.
- Whoever has your phone or your account of Telegram can write as you. Turn on its two-step verification, and unlink it in the settings if you lose it.
- What is forwarded, or comes from another bot, is not read: somebody else wrote it.
- Telegram can read everything: the chats with a bot are not encrypted from end to end.
- If the token gets out, ask BotFather for another one with `/token` and open the gateway with `--key`.

## Groups

They are ignored, whoever writes in them. They would need a link for each group and not only for each person, answers without anything that somebody there could not read, a way to name the bots, the privacy mode of BotFather, and to keep under 20 messages a minute.
