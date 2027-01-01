/** Writing by voice without a screen: where each sentence goes, what the line says, and what the person corrected. */
import { expect, test } from "bun:test";
import { correctionsIn, createDictation } from "../../src/dictation.js";

const VOICE = { path: "POST /voice/corrections", paths: { language: "GET /voice/language", save: "POST /voice/words" } };

/** A field, a microphone that says what the test wants, and what was asked to the gateway. The cursor is where a | is. */
function begin(draft = "|", { corrected, language = "es" } = {}) {
  let [text, cursor] = [draft.replace("|", ""), draft.indexOf("|")];
  const asked = [];
  const state = { channel: 1 };
  const me = { voice: VOICE };
  const answers = [corrected].flat();
  const given = { opened: 0, stops: [], free: true, refuses: undefined };
  const dictation = createDictation({
    app: { state, goesTo: () => state.channel ?? state.to, me: () => me, call: async (path, input) => {
      asked.push([path, input]);
      const answer = path === VOICE.path ? answers.shift() : { language };
      if (answer instanceof Error) throw answer;
      return path === VOICE.path ? { text: answer ?? input.text } : answer;
    } },
    field: { text: () => text, before: () => text.slice(0, cursor), swap(from, to, more) {
      text = text.slice(0, from) + more + text.slice(to);
      cursor = from + more.length;
    } },
    listener: () => given.none ? undefined : async (heard) => {
      if (given.refuses) throw new Error(given.refuses);
      given.heard = heard;
      given.opened++;
      await given.opening;
      return { stop: (drops) => { given.stops.push(drops); } };
    },
    isFree: () => given.free,
    redraw: () => {},
  });
  const waits = () => new Promise((done) => setImmediate(done));
  return {
    asked, dictation, given, me, state,
    text: () => text,
    put: (next) => { [text, cursor] = [next.replace("|", ""), next.includes("|") ? next.indexOf("|") : next.length]; },
    line: () => dictation.line()?.text,
    async listens() {
      dictation.toggle();
      await waits();
      return given.heard;
    },
    async ends(error) {
      given.heard.ended(error);
      await waits();
    },
  };
}
const savedOf = (one) => one.asked.filter(([path]) => path === VOICE.paths.save).map(([, input]) => input);
/** Pieces of a tenth of a second. */
const sounds = ({ sound }, is, count) => { for (let i = 0; i < count; i++) sound(is); };

test("the first sentence goes where the cursor is, and the next ones after it, or at the end if the person changed it", async () => {
  const one = begin("Hi| and bye");
  const { words, language } = await one.listens();
  expect(language).toBe("es");
  words("One.");
  expect(one.text()).toBe("Hi One. and bye");
  words("Two.");
  expect(one.text()).toBe("Hi One. Two. and bye");
  one.put("Hi One. To| and bye");
  words("Three.");
  expect(one.text()).toBe("Hi One. To and bye Three.");
  words("Four.");
  expect(one.text()).toBe("Hi One. To and bye Three. Four.");
  one.put("Three. and Three. Four.");
  words("Five.");
  expect(one.text()).toBe("Three. and Three. Four. Five.");
  one.put("");
  words("Six.");
  expect(one.text()).toBe("Six.");
});

test("a sentence that is said twice goes after the first one, and not at the end", async () => {
  const one = begin("| bye");
  const { words } = await one.listens();
  for (const _ of "123") words("Yes.");
  expect(one.text()).toBe("Yes. Yes. Yes. bye");
});

test("the line says whether it hears, and what was not understood stays until the next sentence", async () => {
  const one = begin();
  const heard = await one.listens();
  expect(one.dictation.isOn()).toBe(true);
  expect(one.line()).toBe("Listening…");
  heard.loads("35 MB come");
  expect(one.line()).toBe("Listening… 35 MB come");
  heard.loads("");
  sounds(heard, true, 1);
  sounds(heard, false, 49);
  expect(one.line()).toBe("I hear you…");
  sounds(heard, false, 1);
  expect(one.line()).toBe("I hear nothing");
  sounds(heard, true, 1);
  expect(one.line()).toBe("I hear you…");
  heard.words("");
  expect(one.line()).toBe("I did not catch that");
  sounds(heard, false, 60);
  sounds(heard, true, 5);
  expect(one.line()).toBe("I did not catch that");
  heard.words("");
  expect(one.line()).toBe("I did not catch that");
  heard.words("Hello.");
  expect(one.line()).toBe("I hear you…");
});

test("what the model corrects takes the place of what was heard, which can be brought back", async () => {
  const one = begin("Ana, |", { corrected: "Deploy with docker." });
  const { words } = await one.listens();
  words("The ploy.");
  words("With doctor.");
  one.dictation.toggle();
  expect([one.given.stops, one.line(), one.dictation.isOn()]).toEqual([[undefined], "Writing what you said…", false]);
  one.dictation.toggle(); // nothing begins over it
  await one.ends();
  expect(one.asked.at(-1)).toEqual([VOICE.path, { channel: 1, text: "The ploy. With doctor." }]);
  expect(one.text()).toBe("Ana, Deploy with docker.");
  expect(one.line()).toBe("Corrected");
  one.dictation.line().back();
  expect([one.text(), one.line()]).toEqual(["Ana, The ploy. With doctor.", undefined]);
});

test("nothing is replaced if it was changed, sent, is there twice or the person went away", async () => {
  for (const [does, text] of [
    [(one) => one.put("The deploy."), "The deploy."],
    [(one) => one.put(""), ""],
    [(one) => one.put("The ploy. The ploy."), "The ploy. The ploy."],
    [(one) => { one.state.channel = 2; }, "The ploy."],
    [(one) => { one.given.free = false; }, "The ploy."],
    [(one) => one.dictation.sent("The ploy."), "The ploy."],
  ]) {
    const one = begin("|", { corrected: "Deploy." });
    (await one.listens()).words("The ploy.");
    one.given.heard.ended();
    expect(one.line()).toBe("Correcting…");
    does(one);
    await new Promise((done) => setImmediate(done));
    expect([one.text(), one.line()]).toEqual([text, undefined]);
  }
});

test("without an answer, or with the same one, what was heard stays", async () => {
  for (const corrected of [new Error("away"), undefined]) {
    const one = begin("|", { corrected });
    (await one.listens()).words("Hello.");
    await one.ends();
    expect([one.text(), one.line(), one.state.notice]).toEqual(["Hello.", undefined, undefined]);
  }
});

test("what was corrected and then changed cannot be brought back", async () => {
  const one = begin("|", { corrected: "Deploy." });
  (await one.listens()).words("The ploy.");
  await one.ends();
  one.put("Deploy it.");
  expect(one.line()).toBe(undefined);
});

test("to send, to go away or what asks for a secret ends it, and what it says later is not written", async () => {
  for (const leaves of [(one) => one.dictation.sent("x"), (one) => { one.state.channel = 2; }, (one) => { one.given.free = false; }]) {
    const one = begin();
    const { words, sound } = await one.listens();
    leaves(one);
    sound(true);
    words("Late.");
    expect([one.given.stops, one.text(), one.line(), one.dictation.isOn()]).toEqual([[true], "", undefined, false]);
  }
});

test("without a microphone it says what to do, and an error keeps what was written", async () => {
  const one = begin();
  one.given.refuses = "Let it use the microphone";
  await one.listens();
  expect([one.state.notice, one.dictation.isOn()]).toEqual(["Let it use the microphone", false]);
  one.given.refuses = undefined;
  (await one.listens()).words("Hello.");
  await one.ends(new Error("It broke"));
  expect([one.state.notice, one.text(), one.dictation.isOn()]).toEqual(["It broke", "Hello.", false]);
});

test("pressing it again before the microphone is asked for opens none, and a third time only one", async () => {
  const one = begin();
  one.dictation.toggle();
  one.dictation.toggle();
  await new Promise((done) => setImmediate(done));
  expect([one.given.heard, one.given.stops, one.dictation.isOn()]).toEqual([undefined, [], false]);
  for (let i = 0; i < 3; i++) one.dictation.toggle();
  await new Promise((done) => setImmediate(done));
  expect([one.given.opened, one.dictation.isOn()]).toEqual([1, true]);
});

test("pressing it again while the microphone opens closes it", async () => {
  const one = begin();
  const { promise, resolve } = Promise.withResolvers();
  one.given.opening = promise;
  await one.listens();
  one.dictation.toggle();
  resolve();
  await new Promise((done) => setImmediate(done));
  expect([one.given.stops, one.dictation.isOn()]).toEqual([[true], false]);
});

test("pressing it again while it downloads what hears stops it, and then it begins again", async () => {
  const one = begin();
  (await one.listens()).loads("35 MB come");
  one.dictation.toggle();
  expect([one.given.stops, one.line(), one.dictation.isOn()]).toEqual([[true], undefined, false]);
  await one.listens();
  expect(one.dictation.isOn()).toBe(true);
});

test("there is none without a plugin that listens, a microphone or where to write", () => {
  const one = begin();
  expect(one.dictation.can()).toBe(true);
  one.given.free = false;
  expect(one.dictation.can()).toBe(false);
  one.given.free = true;
  one.me.voice = undefined;
  expect(one.dictation.can()).toBe(false);
  one.me.voice = VOICE;
  one.given.none = true;
  expect(one.dictation.can()).toBe(false);
});

test("what the person corrected is kept when it is sent, of each dictation of the message, and only once", async () => {
  const one = begin("|", { corrected: ["Merge the pull request", undefined] });
  (await one.listens()).words("Merge the pool request");
  await one.ends();
  (await one.listens()).words("and run the linter in doctor.");
  await one.ends();
  one.dictation.sent("Merge the pull request and run the linter in Docker.", 1);
  const saved = () => savedOf(one);
  expect(saved()).toEqual([{ channel: 1, corrections: [{ heard: "doctor", written: "Docker" }] }]);
  one.dictation.sent("Docker", 1);
  expect(saved()).toHaveLength(1);
});

test("what was corrected in a conversation waits for its message, and another one with the same words does not keep it", async () => {
  const one = begin();
  (await one.listens()).words("Run it in doctor.");
  await one.ends();
  one.state.channel = 2;
  one.dictation.sent("Run it in Docker.", 2);
  expect(savedOf(one)).toEqual([]);
  one.state.channel = 1;
  one.dictation.sent("Run it in Docker.", 1);
  expect(savedOf(one)).toEqual([{ channel: 1, corrections: [{ heard: "doctor", written: "Docker" }] }]);
});

test("what was dictated with no conversation is of the one that its message goes to, and not of another where the person writes", async () => {
  const one = begin();
  Object.assign(one.state, { channel: null, to: 3 });
  (await one.listens()).words("Run it in doctor.");
  await one.ends();
  one.state.channel = 2;
  one.dictation.sent("Run it in Docker.", 2);
  expect(savedOf(one)).toEqual([]);
  one.state.channel = 3; // as the message leaves the home
  one.dictation.sent("Run it in Docker.", null);
  expect(savedOf(one)).toEqual([{ channel: 3, corrections: [{ heard: "doctor", written: "Docker" }] }]);
});

test("what was dictated with no conversation goes on in the one whose field gets it, and its corrections are kept there", async () => {
  const one = begin();
  one.state.channel = null;
  (await one.listens()).words("Run it in doctor.");
  one.state.channel = 3;
  one.dictation.moved();
  await one.ends();
  one.dictation.sent("Run it in Docker.", 3);
  expect(savedOf(one)).toEqual([{ channel: 3, corrections: [{ heard: "doctor", written: "Docker" }] }]);
});

test("with no conversation yet, it is for the one that the next message goes to", async () => {
  const one = begin();
  Object.assign(one.state, { channel: null, to: "@guri" });
  (await one.listens()).words("Hello.");
  await one.ends();
  expect(one.asked.at(-1)[1].channel).toBe("@guri");
});

test.each([
  ["a word for another", "Abrí el pul request.", "Abrí el pull request.", [["pul", "pull"]]],
  ["some words for one", "Corre el get hub action ahora.", "Corre el GitHub action ahora.", [["get hub", "GitHub"]]],
  ["a word that was only added or taken away", "Corre los tests ahora mismo.", "Corre todos los tests ahora.", []],
  ["a comma, a full stop and the capitals of a sentence", "Hola Ana. Corre los tests", "hola Ana, corre los tests.", []],
  ["a capital inside a sentence", "Probalo en react hoy.", "Probalo en React hoy.", [["react", "React"]]],
  ["a clause written again", "Mañana subimos la versión nueva del sitio y avisamos a todos los clientes.", "Mañana frenamos cualquier cambio hasta que Ana confirme y avisamos a todos los clientes.", []],
  ["another text", "Corre los tests ahora.", "Mejor lo vemos el lunes.", []],
  ["what was typed before and after", "doctor no levanta la imagen", "Ana, mirá, Docker no levanta la imagen nueva", [["doctor", "Docker"]]],
  ["a name, a command and a file", "Decile a arroba guri que borre punto env ya mismo.", "Decile a @guri que borre .env ya mismo.", [["arroba guri", "@guri"], ["punto env", ".env"]]],
])("a correction: %s", (_, heard, sent, expected) => {
  expect(correctionsIn(heard, heard, sent).map(({ heard: was, written }) => [was, written])).toEqual(expected);
});

test("what the model changed is not a correction of the person, and what they changed again is, from what was heard", () => {
  expect(correctionsIn("Corre el lintel en la rama del doctor ahora.", "Corre el linter en la rama del médico ahora.", "Corre el linter en la rama del Docker ahora.")).toEqual([{ heard: "doctor", written: "Docker" }]);
});
