// Whether someone may be typing: the phone's keyboard is open, which takes a part of the window's height.
let wide = innerWidth, tall = innerHeight;
addEventListener("resize", () => {
  if (innerWidth !== wide) { wide = innerWidth; tall = innerHeight; }
  tall = Math.max(tall, innerHeight);
});
// With a real keyboard there is none on the screen. Its keys have a code, the phone's own don't.
let real = false;
addEventListener("keydown", (e) => { if (e.code) real = true; }, true);

export const keyboardOpen = () => real || innerHeight < tall * 0.8;
