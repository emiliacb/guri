# whatsapp

Talk with the bots from WhatsApp, by the Cloud API of Meta, the official one. It has text, photos and stickers, one person in each conversation.

## Read this first: Meta may not allow it

The [terms of the WhatsApp Business Platform](https://www.facebook.com/legal/Meta-Terms-for-WhatsApp-Business-Platform), of September 2026, forbid in 4.7 that providers and developers of AI offer an assistant there when it is the main thing and not something incidental, and Meta decides which one it is.

- It is allowed for people with a number of the [countries where the law makes Meta do it](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing/ai-providers): the European Economic Area, the United Kingdom, Brazil and Türkiye. A business that is an AI provider has to ask Meta for it, in wabp_aiprovider@meta.com, and can have other prices.
- A business that answers its own customers with a bot is not what it forbids.
- **A general assistant for yourself, in any other country, is not clearly allowed**: nothing in the terms makes an exception for it, and they are only for businesses. Meta can close the account and the number. Do not use a number that you need.

There is no other way without risk. The clients that act as WhatsApp Web, like Baileys, need no business account, but they break the terms of WhatsApp and put your own number at risk. Twilio and others use this same platform, with the same terms, for $0.005 more per message.

## Turning it on

1. In [developers.facebook.com](https://developers.facebook.com/apps), create an app with the use case of WhatsApp. It asks for a business portfolio.
2. Add and register a phone number of its own: one that gets an SMS or a call and is not in the app of WhatsApp. To try it, Meta gives a test number, which only writes to the numbers that you add.
3. In the settings of the business, create a system user with access to the app, to the WhatsApp account and to the Messaging account, and a token for it with `whatsapp_business_messaging`, `whatsapp_business_management` and `business_management`. You choose there when it ends, and then the answers stop until you give guri another one, with `guri gateway --key`. The token of the first page of the app ends soon.
4. Add this to `config.json`, with the id of the number, which is not the number:

   ```json
   "plugins": { "whatsapp": { "phone_id": "106540352242922" } }
   ```

5. Open the gateway again. It asks for three things and keeps them in the keychain. On a server without one they go in the environment:
   - `WHATSAPP_APP_SECRET`: in the app, App settings, Basic. With it guri knows that it is Meta who calls
   - `WHATSAPP_ACCESS_TOKEN`: the one of the system user
   - `WHATSAPP_VERIFY_TOKEN`: a long random text that you invent
6. Make the address public, as below.
7. In the app, in the configuration of WhatsApp, write the address, like `https://guri.your-tailnet.ts.net/whatsapp`, and the verify token, and subscribe to `messages`. If nothing arrives, look if the app is in Live mode.
8. On a screen of guri, in Accounts of the settings, ask for a code to write from WhatsApp, and choose the channel where you want to write. Send the code to the number. `/unlink`, there or in the settings, ends it.

Without `whatsapp` in the `plugins` of `config.json` the plugin does nothing and asks for nothing.

## The public address

Meta only delivers messages by calling an address with https, so there is no way without one. The plugin listens in `127.0.0.1:4822`, or in the `port` that you say there, and only answers in `/whatsapp`. Make only that port public, and nothing else of guri:

- With [Tailscale Funnel](https://tailscale.com/kb/1223/funnel): `tailscale funnel --bg 4822`. **If that machine already shares something with `tailscale serve` in the port 443, like the web of guri, do not run it there**: the same port cannot be private and public. Look at `tailscale funnel status` after it.
- With Caddy: `guri.example.com { reverse_proxy /whatsapp 127.0.0.1:4822 }`

Whoever writes to a bot can run commands, so what arrives there is not read before its signature, made by Meta with the secret of the app, and somebody who has not linked their WhatsApp gets no answer.

## What it costs

At the prices of December 2026, what you send to the number is free, and what the bots answer is free up to 1,000 messages per month. After that Meta charges each one, at [the price of the country](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing) of who gets it, and needs a payment method. An answer of more than 4,096 characters is several messages.

## What to know

- WhatsApp only lets a business write in the 24 hours after the last message of the person. An answer that is ready later is on the screens of guri, and arrives in WhatsApp with the next answer, when they write again. One that WhatsApp takes and cannot deliver is only on the screens too.
- Groups are ignored, and what is forwarded is not read, because somebody else can have written it. Voice messages and files are not read either.
- A person is their id in WhatsApp and not their number. With another number, link it again.
- Meta can read everything that goes through here: it is not encrypted from end to end up to guri.
- Photos need a gateway on macOS, as in the rest of guri. A sticker works anywhere. One that moves is only its first picture, and an answer that waited for you to write is the name of its sticker.
- `whatsapp.db`, in the folder of the data, has the ids of the messages of the last days, and what is still to be read or sent.
