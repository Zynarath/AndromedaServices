// Colours for the cartoon look. Storyboards use these names ("germany", "allies"...) or any
// #hex colour.
export const palette = {
  sea: '#8fd0e6',
  seaDeep: '#7cc3dc',
  land: '#efe4c6',        // land nobody in the story owns
  border: '#5d5446',
  ink: '#1d1d1f',
  paper: '#fff8e6',
  highlight: '#ffd23f',   // the word being spoken in captions

  germany: '#7d8794',
  poland: '#ee6b7b',
  ussr: '#c23b30',
  france: '#4a82d9',
  uk: '#e3a53c',
  allies: '#4a82d9',
  italy: '#62b05c',
  japan: '#f2f2f2',
  usa: '#3b62b8',
  neutral: '#d9cfb4',
  hungary: '#a7c470',
  romania: '#e6cf5a',
  slovakia: '#a3acb7',
  lithuania: '#c9a46b',
  austria: '#e0e0e0',
  czech: '#5fb3b3',
  red: '#d8433b', blue: '#3d7bd6', green: '#58a65a', yellow: '#f0c93a', orange: '#ec8a35',
  purple: '#8a62c7', grey: '#8f959c', gray: '#8f959c', black: '#2b2b2b', white: '#ffffff', brown: '#8b6a44',
};

export function color(c, fallback = palette.land) {
  if (!c) return fallback;
  if (c.startsWith('#')) return c;
  return palette[c.toLowerCase()] || fallback;
}

export function mix(a, b, t) {
  const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
  const ch = (p, s) => (p >> s) & 255;
  const m = (s) => Math.round(ch(pa, s) + (ch(pb, s) - ch(pa, s)) * t);
  return '#' + [m(16), m(8), m(0)].map((v) => v.toString(16).padStart(2, '0')).join('');
}

export function darker(c, t = 0.35) { return mix(c, '#000000', t); }
export function lighter(c, t = 0.35) { return mix(c, '#ffffff', t); }
