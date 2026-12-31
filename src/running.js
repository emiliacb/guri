/** Where what a person writes runs: the place of each channel, all of them to choose one, and what the button over the field says. */
import { machineLines, stateWord } from "./machines.js";

/** What createApp() has of it. `rowOf` gives the row of a channel. */
export function createRunning({ app, state, rowOf, tell }) {
  return {
    /** What the button of the computer says, over the field: the `value` that is chosen, all that it `says` for a hint, where what is written runs, and how the computers are while no agent works. With `settings` nothing can run, and that is the section that solves it. Nothing if there is nothing to choose or to tell. */
    computer() {
      const nowhere = app.can("member") && !app.me().hosts?.some(({ missing }) => !missing);
      const host = app.host(state.channel ?? state.to) ?? (nowhere ? { missing: "there is none" } : undefined);
      const lines = app.work(state.channel) ? [] : machineLines(app.machines(state.channel), app.now());
      if (!host && !lines.length) return undefined;
      const where = host && (!host.title ? "There is no isolated place for the commands of the agents yet" : host.missing ? `${host.title} cannot be used now` : `Runs in ${host.title}`);
      const value = nowhere ? "No place to run · Open Computers" : !host ? stateWord({ state: lines[0].state }) : host.missing ? host.title : app.hosts(state.channel ?? state.to).find(({ checked }) => checked).short;
      return { host, value, where, settings: nowhere ? "machines" : undefined, lines: lines.map(({ text }) => text), says: [host && !where.includes(value) && value, value !== `Auto: ${host?.title}` && where, ...lines.map(({ text }) => text)].filter(Boolean), mark: lines[0]?.state, failed: lines.filter(({ state: is }) => is === "failed").length, moves: lines.some(({ moves }) => moves) };
    },
    /**
     * Where what is written in a channel runs, or with no channel yet: the place that the person chose there, or the one that the gateway says. Nothing if there is only one.
     * @returns {{ name: string, title: string, missing?: string } | undefined} `missing` is why it cannot be used now
     */
    host(channel) {
      const { hosts = [] } = app.me();
      const there = channel == null ? app.me().host : rowOf(channel)?.host; // none where no agent is, whatever was picked
      const picked = state.hosts[channel ?? ""];
      const name = there && (picked && picked !== "auto" ? picked : there);
      const found = hosts.find((one) => one.name === name);
      return !name || (found && !found.missing && hosts.length < 2) ? undefined : found ?? { name, title: name, missing: "it is not there, or it is not for you" };
    },
    /** All of them, as options to choose one. The title of Auto can say why it is another one, and `short` only says which one it is. What it is `about` is where Auto runs now. */
    hosts(channel) {
      const now = app.host(channel);
      if (!now) return [];
      const picked = state.hosts[channel ?? ""] ?? "auto";
      const instead = channel == null ? app.me().instead : rowOf(channel)?.instead;
      const auto = instead ? `Auto: ${instead.runs ?? "nothing runs"}, as ${instead.skipped} cannot be used now` : "Auto";
      const { hosts = [] } = app.me();
      const usual = hosts.find(({ name }) => name === (channel == null ? app.me().host : rowOf(channel).host));
      const option = (name, title, { short = title, about } = {}) => ({ title, short, about, checked: name === picked, run() {
        state.hosts[channel ?? ""] = name;
        tell("");
      } });
      const said = { short: usual && !usual.missing ? `Auto: ${usual.title}` : "Auto", about: instead ? auto : usual && !usual.missing ? `Auto runs in ${usual.title} now` : undefined };
      return [option("auto", auto, said), ...hosts.filter(({ missing }) => !missing).map(({ name, title }) => option(name, title))];
    },
  };
}
