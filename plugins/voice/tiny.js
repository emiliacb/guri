/** The recognizer, which is a program of WebAssembly: what it gets and gives are places in its memory. */
const PROBLEM = 512; // bytes for what it says that went wrong
const BEAM = 4;

/**
 * @param {BufferSource} program
 * @param {Uint8Array} model
 * @param {Uint8Array} voices the model that finds where somebody speaks
 * @param {string} language
 * @returns {Promise<(sound: Float32Array) => import("./cuts.js").Word[]>} what hears a stretch whole
 */
export async function openTiny(program, model, voices, language) {
  const { instance: { exports: tiny } } = await WebAssembly.instantiate(program, { env: { now: () => performance.now() / 1_000 } });
  const memory = () => new Uint8Array(tiny.memory.buffer); // another one each time that it grows
  function put(bytes) {
    const at = tiny.tinyasr_alloc(bytes.length);
    memory().set(bytes, at);
    return at;
  }
  const textAt = (at) => new TextDecoder().decode(memory().slice(at, memory().indexOf(0, at)));
  const problem = put(new Uint8Array(PROBLEM));
  const check = (given) => {
    if (!given) throw new Error(textAt(problem));
    return given;
  };
  const models = check(tiny.tinyasr_load(put(model), model.length, put(voices), voices.length, problem, PROBLEM));
  const code = put(new TextEncoder().encode(`${language}\0`));

  return function recognize(sound) {
    const file = check(tiny.tinyasr_file_new(models, code, BEAM, problem, PROBLEM));
    const at = put(new Uint8Array(sound.buffer, sound.byteOffset, sound.byteLength));
    tiny.tinyasr_file_push(file, at, sound.length);
    tiny.tinyasr_dealloc(at, sound.byteLength);
    tiny.tinyasr_file_finish(file);
    const words = [];
    for (let next; (next = tiny.tinyasr_file_next(file));) words.push(...JSON.parse(textAt(next)));
    tiny.tinyasr_file_free(file);
    return words;
  };
}
