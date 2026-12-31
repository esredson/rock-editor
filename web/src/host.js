// The Android side (see MainActivity.java). Calls that take time answer through window.Rock.answer.
export const host = window.RockHost;

const waiting = new Map();
let next = 1;

window.Rock = {
  answer(id, result) {
    waiting.get(id)?.(result);
    waiting.delete(id);
  },
};

export const ask = (method, ...args) => new Promise((resolve) => {
  const id = next++;
  waiting.set(id, resolve);
  host[method](id, ...args);
});
