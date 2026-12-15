// Colours for the cartoon look. Storyboards use these names ("germany", "allies"...) or any
// #hex colour.
export const palette = {
  sea: '#5cb8dc',
  seaDeep: '#3f97c2',     // the shadow land casts on the sea
  shallow: '#a6e1f2',     // the light band of shallow water along the coasts
  land: '#f4e7c5',        // land nobody in the story owns
  border: '#5b4a39',
  ink: '#1d1d1f',
  paper: '#fff8e6',
  highlight: '#ffd23f',   // the word being spoken in captions
  front: '#fff3b0',       // the glowing edge of territory as it changes hands

  germany: '#5e6a7b',
  poland: '#ec4f61',
  ussr: '#c8332b',
  france: '#3b7ddd',
  uk: '#f2a531',
  allies: '#3b7ddd',
  italy: '#44ac57',
  japan: '#f6f1e7',
  usa: '#2c5cb8',
  neutral: '#dccfac',
  hungary: '#97c255',
  romania: '#f3c845',
  slovakia: '#97a6b8',
  lithuania: '#d6a357',
  austria: '#d99ac2',
  czech: '#22b3a3',
  red: '#dc3d35', blue: '#3a78d8', green: '#4caf50', yellow: '#f3c93a', orange: '#f0862e',
  purple: '#8b5cd0', grey: '#8a919a', gray: '#8a919a', black: '#2b2b2b', white: '#ffffff', brown: '#8b6a44',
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
