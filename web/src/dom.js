export const $ = (id) => document.getElementById(id);

const svg = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
const ICON = {
  close: svg("M6 6l12 12M18 6L6 18"),
  back: svg("M11 5l-7 7 7 7M4.500 12H20"),
  out: svg("M9 5H5v14h14v-4M13 5h6v6M19 5l-9 9"),
  file: svg("M6 4h8l4 4v12H6zM14 4v4h4"),
  folder: svg("M4 18V6.5h5.5l2 2.5H20v9z"),
  cloud: svg("M7.500 18.500a4.300 4.300 0 01-.6-8.550 5.500 5.500 0 0110.600 1.250 3.700 3.700 0 01-.5 7.300z"),
  disk: svg("M5 6.500A1.500 1.500 0 016.500 5h9.300L19 8.200v9.300a1.500 1.500 0 01-1.500 1.500h-11A1.500 1.500 0 015 17.500zM8.500 5v4h6V5M8.500 19v-5.500h7V19"),
  sync: `<svg viewBox="0 0 24 24" aria-hidden="true"><g class="turn"><path d="M19.600 10A8 8 0 005.300 7.600L3.800 9.400M3.800 4.900v4.500h4.500M4.400 14a8 8 0 0014.300 2.400l1.500-1.800M20.200 19.100v-4.500h-4.500"/></g><path class="tick" d="M9.200 12.200l2 2 3.700-4.100"/></svg>`,
};
for (const k in ICON) ICON[k] = ICON[k].replace(/(\.\d+?)0+(?=\D)/g, "$1");

export const icon = (name) => { const t = document.createElement("template"); t.innerHTML = ICON[name]; return t.content; };

export const el = (tag, props = {}, ...kids) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...kids.filter(Boolean));
  return node;
};
