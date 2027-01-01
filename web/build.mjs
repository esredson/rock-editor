// Builds the editor into the Android app's assets.
import { build } from "esbuild";
import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";

const out = new URL("../app/src/main/assets/www/", import.meta.url).pathname;
const from = (p) => new URL(p, import.meta.url).pathname;
await rm(out, { recursive: true, force: true });
await mkdir(out + "fonts", { recursive: true });
await build({
  entryPoints: [from("src/main.js")], outfile: out + "app.js",
  bundle: true, minify: true, format: "iife", target: "chrome90", legalComments: "none",
});
await cp(from("src/index.html"), out + "index.html");

// The emoji font is used only for emoji, so the list of its characters comes along.
const range = /unicode-range:([^;]+)/.exec(await readFile(from("node_modules/@fontsource-variable/noto-emoji/wght.css"), "utf8"))[1];
await writeFile(out + "app.css", `@font-face{font-family:"Rock Emoji";src:url(fonts/emoji.woff2);font-weight:300 700;font-display:block;unicode-range:U+FE0F,${range.replace(/\s+/g, "")}}\n`
  + await readFile(from("fonts/symbols.css"), "utf8") + await readFile(from("src/style.css"), "utf8"));
for (const file of await readdir(from("fonts"))) {
  if (/\.(woff2|txt)$/.test(file)) await cp(from("fonts/" + file), out + "fonts/" + file);
}
const font = (pkg, file, name) => cp(from(`node_modules/@fontsource-variable/${pkg}/files/${pkg}-${file}.woff2`), `${out}fonts/${name}.woff2`);
await font("hanken-grotesk", "latin-wght-normal", "hanken-latin");
await font("hanken-grotesk", "latin-ext-wght-normal", "hanken-latin-ext");
await font("hanken-grotesk", "latin-wght-italic", "hanken-latin-italic");
await font("jetbrains-mono", "latin-wght-normal", "jetbrains-latin");
await font("jetbrains-mono", "latin-ext-wght-normal", "jetbrains-latin-ext");
