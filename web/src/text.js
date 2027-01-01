// Files keep the line endings they came with. Inside the editor a line always ends with "\n".
export const fromDisk = (raw) => ({ text: raw.replace(/\r\n?/g, "\n"), eol: /\r\n/.test(raw) ? "\r\n" : "\n" });
export const toDisk = (text, eol) => (eol === "\n" ? text : text.replace(/\n/g, eol));
