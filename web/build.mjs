// Builds the editor into the Android app's assets.
import { build } from "esbuild";
import { cp, mkdir, rm } from "node:fs/promises";

const out = new URL("../app/src/main/assets/www/", import.meta.url).pathname;
const from = (p) => new URL(p, import.meta.url).pathname;
await rm(out, { recursive: true, force: true });
await mkdir(out + "fonts", { recursive: true });
await build({
  entryPoints: [from("src/main.js")], outfile: out + "app.js",
  bundle: true, minify: true, format: "iife", target: "chrome90", legalComments: "none",
});
await cp(from("src/index.html"), out + "index.html");
await cp(from("src/style.css"), out + "app.css");
const font = (pkg, file, name) => cp(from(`node_modules/@fontsource-variable/${pkg}/files/${pkg}-${file}.woff2`), `${out}fonts/${name}.woff2`);
await font("hanken-grotesk", "latin-wght-normal", "hanken-latin");
await font("hanken-grotesk", "latin-ext-wght-normal", "hanken-latin-ext");
await font("hanken-grotesk", "latin-wght-italic", "hanken-latin-italic");
await font("jetbrains-mono", "latin-wght-normal", "jetbrains-latin");
await font("jetbrains-mono", "latin-ext-wght-normal", "jetbrains-latin-ext");
