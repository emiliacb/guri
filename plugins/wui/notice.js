/** A notification, the same from the page and from the gateway: with one tag for each channel, the last one takes the place of the one before. */
import { addressOf } from "./address.js";

/** @param {{ name: string, channel: number, message: number, text?: string }} about `name` is the one of the channel, as the person sees it */
export const noticeOf = ({ name, channel, message, text }) => ({ body: text, tag: `guri-${channel}`, renotify: true, icon: "/plugins/wui/icon.png", data: { address: addressOf(name), channel, message } });

const TURN_MS = 10_000; // a tab that the system stopped can have the turn

/** What shows notifications or asks for them, one at a time in the whole browser: Chrome forgets one that is on its way when it is asked for the ones there are, and then nothing can close it. @template T @param {() => Promise<T>} run @returns {Promise<T>} */
export const inTurn = (run) => navigator.locks.request("guri.notices", { signal: AbortSignal.timeout(TURN_MS) }, run).catch(run);
