/** A notification, the same from the page and from the gateway: with one tag for each channel, the last one takes the place of the one before. */
import { addressOf } from "./address.js";

/** @param {{ name: string, channel: number, message: number, text?: string }} about `name` is the one of the channel, as the person sees it */
export const noticeOf = ({ name, channel, message, text }) => ({ body: text, tag: `guri-${channel}`, renotify: true, icon: "/plugins/wui/icon.png", data: { address: addressOf(name), channel, message } });
