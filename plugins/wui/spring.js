/** What moves like a thing with weight: it goes on from where it is and at the speed that it has when it gets another place to go to. */
export const MOVE = { response: 0.36, damping: 1 };
export const THROWN = { response: 0.4, damping: 0.86 };
/** How long what folds takes to close and to open, in milliseconds. */
export const FOLD = { close: 120, open: 160 };

/** --ease-out of the page, cubic-bezier(0.23, 1, 0.32, 1), as in spring.rs: how much is gone at a part of its time, and how fast it goes then. */
function easeOut(time) {
  let [low, high] = [0, 1];
  for (let i = 0; i < 24; i++) {
    const at = (low + high) / 2;
    const rest = 1 - at;
    if (3 * rest * at * (0.23 * rest + 0.32 * at) + at ** 3 < time) low = at;
    else high = at;
  }
  const left = 1 - low;
  return { gone: 1 - left ** 3, speed: 3 * left * left / (3 * (0.23 * left * left + 0.18 * left * low + 0.68 * low * low)) };
}

export class Spring {
  /** @param {number} [least] what is too little to be seen */
  constructor(x = 0, least = 0.1) { Object.assign(this, { x, to: x, speed: 0, least, ...MOVE }); }

  /**
   * @param {{ speed?: number, response?: number, damping?: number, now?: boolean, lasts?: number }} [how] `now` is without moving. With
   * `lasts` it is not a spring: it eases out and is there after those milliseconds, from where it is, so it turns back at once
   */
  go(to, { speed = this.speed, response = MOVE.response, damping = MOVE.damping, now = false, lasts } = {}) {
    if (to !== this.to) this.eased = lasts && { from: this.x, seconds: lasts / 1000, at: 0 }; // and it goes on if it is told again
    Object.assign(this, { to, speed, response, damping });
    if (now) this.rest();
  }

  rest() {
    this.x = this.to;
    this.speed = 0;
    this.eased = undefined;
  }

  get still() { return !this.eased && Math.abs(this.x - this.to) < this.least && Math.abs(this.speed) < this.least * 30; }

  /** The exact place after some seconds, so it is the same however many frames there are. @returns {boolean} whether it still moves */
  step(seconds) {
    if (this.still) {
      this.rest();
      return false;
    }
    if (this.eased) {
      const { from, seconds: all } = this.eased;
      const time = Math.min(1, (this.eased.at += seconds) / all);
      const { gone, speed } = easeOut(time);
      this.x = from + (this.to - from) * gone;
      this.speed = (this.to - from) * speed / all;
      if (time === 1) this.rest();
      return time < 1;
    }
    const pace = 2 * Math.PI / this.response;
    const { speed, damping } = this;
    const far = this.x - this.to;
    const left = Math.exp(-damping * pace * seconds);
    if (damping >= 1) {
      const push = speed + pace * far;
      this.x = this.to + (far + push * seconds) * left;
      this.speed = (speed - pace * push * seconds) * left;
    } else {
      const turn = pace * Math.sqrt(1 - damping * damping);
      const [cos, sin] = [Math.cos(turn * seconds), Math.sin(turn * seconds)];
      this.x = this.to + left * (far * cos + (speed + damping * pace * far) / turn * sin);
      this.speed = left * (speed * cos - (damping * pace * speed + pace * pace * far) / turn * sin);
    }
    return true;
  }
}

export const within = (value, least = 0, most = 1) => Math.max(least, Math.min(most, value));
/** What is pulled past its end follows less and less. */
export const rubber = (over, size) => over * size * 0.55 / (size + 0.55 * Math.abs(over));
/** How far something goes on by itself with a speed. */
export const project = (speed) => speed * 0.099;
export const moveOf = (x, y, scale = 1) => `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0)${scale === 1 ? "" : ` scale(${scale.toFixed(4)})`}`;

const KEPT_MS = 90; // of what the hand did, to know its speed
const STOPPED_MS = 60; // after which it has none

/** The speed of a hand in pixels a second, from its last places. */
export function speedOf(past, now = performance.now()) {
  const few = past.filter(({ at }) => now - at < KEPT_MS);
  const [first, last] = [few[0], few.at(-1)];
  const ms = first ? last.at - first.at : 0;
  return ms < 8 || now - last.at > STOPPED_MS ? { x: 0, y: 0 } : { x: (last.x - first.x) / ms * 1000, y: (last.y - first.y) / ms * 1000 };
}
