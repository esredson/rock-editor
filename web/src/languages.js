// Colors for code blocks, and for code files opened on their own.
import { LanguageDescription, LanguageSupport, StreamLanguage, HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { tags as t } from "@lezer/highlight";
import { javascript } from "@codemirror/lang-javascript";
import { python } from "@codemirror/lang-python";
import { html } from "@codemirror/lang-html";
import { css } from "@codemirror/lang-css";
import { json } from "@codemirror/lang-json";
import { shell } from "@codemirror/legacy-modes/mode/shell";
import { yaml } from "@codemirror/legacy-modes/mode/yaml";
import { toml } from "@codemirror/legacy-modes/mode/toml";
import { xml } from "@codemirror/legacy-modes/mode/xml";
import { go } from "@codemirror/legacy-modes/mode/go";
import { rust } from "@codemirror/legacy-modes/mode/rust";
import { ruby } from "@codemirror/legacy-modes/mode/ruby";
import { swift } from "@codemirror/legacy-modes/mode/swift";
import { diff } from "@codemirror/legacy-modes/mode/diff";
import { properties } from "@codemirror/legacy-modes/mode/properties";
import { standardSQL } from "@codemirror/legacy-modes/mode/sql";
import { c, cpp, csharp, dart, java, kotlin } from "@codemirror/legacy-modes/mode/clike";

const lang = (name, alias, extensions, support) => LanguageDescription.of({ name, alias, extensions, support });
const old = (mode) => new LanguageSupport(StreamLanguage.define(mode));

export const languages = [
  lang("JavaScript", ["js", "jsx", "node"], ["js", "mjs", "cjs", "jsx"], javascript({ jsx: true })),
  lang("TypeScript", ["ts", "tsx"], ["ts", "tsx"], javascript({ jsx: true, typescript: true })),
  lang("Python", ["py"], ["py"], python()),
  lang("HTML", ["htm"], ["html", "htm"], html()),
  lang("CSS", ["scss"], ["css", "scss"], css()),
  lang("JSON", ["json5"], ["json"], json()),
  lang("Shell", ["sh", "bash", "zsh", "console"], ["sh", "bash", "zsh"], old(shell)),
  lang("YAML", ["yml"], ["yaml", "yml"], old(yaml)),
  lang("TOML", [], ["toml"], old(toml)),
  lang("XML", ["svg"], ["xml", "svg"], old(xml)),
  lang("SQL", [], ["sql"], old(standardSQL)),
  lang("Kotlin", ["kt"], ["kt", "kts"], old(kotlin)),
  lang("Java", [], ["java"], old(java)),
  lang("C", [], ["c", "h"], old(c)),
  lang("C++", ["cpp"], ["cpp", "cc", "hpp"], old(cpp)),
  lang("C#", ["cs", "csharp"], ["cs"], old(csharp)),
  lang("Dart", [], ["dart"], old(dart)),
  lang("Go", ["golang"], ["go"], old(go)),
  lang("Rust", ["rs"], ["rs"], old(rust)),
  lang("Ruby", ["rb"], ["rb"], old(ruby)),
  lang("Swift", [], ["swift"], old(swift)),
  lang("Diff", ["patch"], ["diff", "patch"], old(diff)),
  lang("Properties", ["ini"], ["ini", "properties", "conf", "cfg", "env"], old(properties)),
];

export const extensionOf = (name) => /\.([^.]+)$/.exec(name)?.[1].toLowerCase() || "";
export const isMarkdown = (name) => ["", "md", "markdown", "mdown", "mkd"].includes(extensionOf(name));
export const languageFor = (name) => languages.find((l) => l.extensions.includes(extensionOf(name)));

const TEXT = new Set(["txt", "text", "log", "csv", "tsv", "srt", "tex", "rst", "org", "gradle", "bat", "ps1", "php", "lua", "r"]);
export const isTextFile = (name, mime) =>
  /^text\//.test(mime || "") || /(json|xml|javascript|yaml|toml|x-sh)$/.test(mime || "") ||
  (extensionOf(name) !== "" && (isMarkdown(name) || !!languageFor(name) || TEXT.has(extensionOf(name))));

export const codeColors = syntaxHighlighting(HighlightStyle.define([
  { tag: t.processingInstruction, class: "c-sign" },
  { tag: [t.keyword, t.modifier, t.operatorKeyword, t.tagName], class: "c-key" },
  { tag: [t.string, t.special(t.string), t.regexp, t.inserted, t.attributeValue], class: "c-str" },
  { tag: [t.number, t.bool, t.null, t.atom, t.labelName], class: "c-num" },
  { tag: [t.comment, t.meta], class: "c-com" },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.className, t.typeName, t.attributeName, t.propertyName], class: "c-fn" },
  { tag: t.deleted, class: "c-num" },
]));
