/** What moves like a thing with weight: it goes on from where it is and at the speed that it has when it gets another place to go to. */
export const MOVE = { response: 0.36, damping: 1 };
export const THROWN = { response: 0.4, damping: 0.86 };

export class Spring {
  /** @param {number} [least] what is too little to be seen */
  constructor(x = 0, least = 0.1) { Object.assign(this, { x, to: x, speed: 0, least, ...MOVE }); }

  /** @param {{ speed?: number, response?: number, damping?: number, now?: boolean }} [how] `now` is without moving */
  go(to, { speed = this.speed, response = MOVE.response, damping = MOVE.damping, now = false } = {}) {
    Object.assign(this, { to, speed, response, damping });
    if (now) this.rest();
  }

  rest() {
    this.x = this.to;
    this.speed = 0;
  }

  get still() { return Math.abs(this.x - this.to) < this.least && Math.abs(this.speed) < this.least * 30; }

  /** The exact place after some seconds, so it is the same however many frames there are. @returns {boolean} whether it still moves */
  step(seconds) {
    if (this.still) {
      this.rest();
      return false;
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
