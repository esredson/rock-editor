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
  saveas: svg("M11 19H6.500A1.500 1.500 0 015 17.500v-11A1.500 1.500 0 016.500 5h9.300L19 8.200v2.300M8.500 5v4h6V5M8.500 19v-5.500h4.500M17.500 14v6.500M14.250 17.250h6.500"),
  undo: svg("M8.500 5L4.500 9l4 4M4.500 9h9.250a5.250 5.250 0 010 10.500H8"),
  redo: svg("M15.500 5l4 4-4 4M19.500 9h-9.250a5.250 5.250 0 000 10.500H16"),
  search: svg("M10.750 17.500a6.750 6.750 0 100-13.500 6.750 6.750 0 000 13.500zM15.700 15.700L20 20"),
  up: svg("M6 14.500l6-6 6 6"),
  down: svg("M6 9.500l6 6 6-6"),
  pencil: svg("M14.800 5.600l3.600 3.600M5 19l1-4.300L16 4.700a1.600 1.600 0 012.300 0l1 1a1.600 1.600 0 010 2.300L9.300 18z"),
  done: svg("M5.500 12.500l4.300 4.300 8.700-9.800"),
  plus: svg("M12 6v12M6 12h12"),
  minus: svg("M6 12h12"),
  heading: svg("M9.500 5L7.500 19M16.500 5l-2 14M5 9.500h14.500M4.500 14.500H19"),
  jump: svg("M12 4v11M7 10.500l5 5 5-5M6 20h12"),
  link: svg("M10 14a4 4 0 005.800.3l2.700-2.700a4 4 0 00-5.700-5.700l-1.200 1.200M14 10a4 4 0 00-5.800-.3l-2.700 2.700a4 4 0 005.700 5.700l1.200-1.200"),
  omega: svg("M4.500 19h5.250c-2.700-1.500-4.250-4-4.250-7a6.500 6.500 0 0113 0c0 3-1.550 5.500-4.250 7h5.250"),
  sync: `<svg viewBox="0 0 24 24" aria-hidden="true"><g class="turn"><path d="M19.600 10A8 8 0 005.300 7.600L3.800 9.400M3.800 4.900v4.500h4.500M4.400 14a8 8 0 0014.300 2.400l1.500-1.800M20.200 19.100v-4.500h-4.500"/></g><path class="tick" d="M9.200 12.200l2 2 3.700-4.100"/></svg>`,
};
for (const k in ICON) ICON[k] = ICON[k].replace(/(\.\d+?)0+(?=\D)/g, "$1");

export const icon = (name) => { const t = document.createElement("template"); t.innerHTML = ICON[name]; return t.content; };

export const el = (tag, props = {}, ...kids) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...kids.filter(Boolean));
  return node;
};
