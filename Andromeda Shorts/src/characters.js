// Cartoon people: a big round head on a small body, thick dark outlines, simple faces.
// Each one is drawn around its feet at (0, 0), about 620 px tall at scale 1.
import { palette, darker } from './palette.js';

const INK = palette.ink;
const SKIN = '#f6d2b0';
const ol = (w = 7, c = INK) => `stroke="${c}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"`;
const OL = ol();

// The roster. Storyboards pick one by `who`. Add new people here.
export const roster = {
  hitler: { name: 'Adolf Hitler', outfit: '#a08d5d', trousers: '#3e3a32', hair: 'fringe', hairColor: '#3a2a1f', mustache: 'toothbrush', armband: true },
  stalin: { name: 'Joseph Stalin', outfit: '#878a58', trousers: '#5d5f3d', hair: 'swept', hairColor: '#3b3836', mustache: 'walrus', mustacheColor: '#3b3836' },
  chamberlain: { name: 'Neville Chamberlain', outfit: '#2f3238', trousers: '#2a2c31', hair: 'sides', hairColor: '#9a9a9a', mustache: 'small', mustacheColor: '#8d8d8d', suit: true },
  churchill: { name: 'Winston Churchill', outfit: '#33363c', trousers: '#2a2c31', hair: 'wisp', hairColor: '#d9b48a', bowtie: true, cigar: true, suit: true, round: true },
  mussolini: { name: 'Benito Mussolini', outfit: '#2c2c2c', trousers: '#3a3a3a', hair: 'bald', jaw: true },
  daladier: { name: 'Édouard Daladier', outfit: '#363a46', trousers: '#2c2f38', hair: 'short', hairColor: '#4a3b30', suit: true },
  roosevelt: { name: 'Franklin D. Roosevelt', outfit: '#3b4150', trousers: '#2f3440', hair: 'short', hairColor: '#8e8e8e', suit: true, glasses: true },
  'polish soldier': { name: 'Polish soldier', outfit: '#6f7552', trousers: '#5c6144', helmet: 'round', helmetColor: '#5f6a45' },
  'german soldier': { name: 'German soldier', outfit: '#6d7262', trousers: '#4f5447', helmet: 'stahlhelm', helmetColor: '#5b6157' },
  'soviet soldier': { name: 'Soviet soldier', outfit: '#8b8a5a', trousers: '#6a6943', helmet: 'round', helmetColor: '#5c6b3e', star: true },
  'british soldier': { name: 'British soldier', outfit: '#8a7b55', trousers: '#6d6043', helmet: 'brodie', helmetColor: '#6b6a4a' },
  'french soldier': { name: 'French soldier', outfit: '#6f87a8', trousers: '#5a6f8d', helmet: 'adrian', helmetColor: '#5d7392' },
  'american soldier': { name: 'American soldier', outfit: '#7d7552', trousers: '#6b6345', helmet: 'round', helmetColor: '#5d5f3c' },
  'japanese soldier': { name: 'Japanese soldier', outfit: '#8a8156', trousers: '#6c6443', helmet: 'round', helmetColor: '#6d6a46', star: true, starColor: '#f2c84b' },
  king: { name: 'A king', outfit: '#a6343a', trousers: '#3a2b2b', hair: 'short', hairColor: '#6b4a32', crown: true, beard: true },
  queen: { name: 'A queen', outfit: '#6a3fa0', trousers: '#4c2d73', hair: 'long', hairColor: '#7a4a2a', crown: true },
  peasant: { name: 'A peasant', outfit: '#8f7a55', trousers: '#6b5a3d', hair: 'messy', hairColor: '#6b4a32' },
  person: { name: 'Someone', outfit: '#4a82d9', trousers: '#33415e', hair: 'short', hairColor: '#4a3426' },
};

export function knownCharacter(who) { return Object.prototype.hasOwnProperty.call(roster, String(who).toLowerCase()); }

function arm(sx, sy, hx, hy, color) {
  const mx = (sx + hx) / 2 + (hx > sx ? 10 : -10), my = (sy + hy) / 2 + 20;
  const d = `M${sx},${sy} Q${mx},${my} ${hx},${hy}`;
  return `<path d="${d}" fill="none" stroke="${INK}" stroke-width="52" stroke-linecap="round"/>` +
    `<path d="${d}" fill="none" stroke="${color}" stroke-width="38" stroke-linecap="round"/>`;
}

function hands(pose, t) {
  // [left hand, right hand] positions relative to the shoulders
  const wave = Math.sin(t * 10) * 18;
  switch (pose) {
    case 'point': return [[-125, -160], [235, -360]];
    case 'fist': return [[-125, -160], [150, -470]];
    case 'wave': return [[-125, -160], [190 + wave * 0.4, -455 + wave]];
    case 'shrug': return [[-185, -330], [185, -330]];
    case 'cheer': return [[-170, -470 + wave * 0.5], [170, -470 - wave * 0.5]];
    case 'hips': return [[-150, -190], [150, -190]];
    case 'hold': return [[-125, -160], [150, -260]];
    default: return [[-125, -150], [125, -150]];
  }
}

function eyebrows(mood) {
  switch (mood) {
    case 'angry': return `<path d="M-78,-520 L-22,-500 M78,-520 L22,-500" ${ol(11)} fill="none"/>`;
    case 'worried': case 'sad': return `<path d="M-75,-505 L-22,-522 M75,-505 L22,-522" ${ol(10)} fill="none"/>`;
    case 'shocked': return `<path d="M-75,-530 Q-48,-548 -20,-532 M75,-530 Q48,-548 20,-532" ${ol(10)} fill="none"/>`;
    case 'smug': return `<path d="M-75,-512 L-22,-512 M75,-524 Q48,-536 20,-520" ${ol(10)} fill="none"/>`;
    default: return `<path d="M-74,-515 Q-48,-526 -22,-515 M74,-515 Q48,-526 22,-515" ${ol(9)} fill="none"/>`;
  }
}

function mouth(mood, open) {
  if (open > 0.05) {
    const ry = 6 + open * 26;
    return `<ellipse cx="0" cy="-372" rx="${26 - open * 4}" ry="${ry.toFixed(1)}" fill="#7a2630" ${OL}/>`;
  }
  switch (mood) {
    case 'happy': case 'cheer': return `<path d="M-38,-385 Q0,-345 38,-385 Z" fill="#7a2630" ${OL}/>`;
    case 'angry': return `<path d="M-30,-365 Q0,-385 30,-365" fill="none" ${ol(9)}/>`;
    case 'sad': case 'worried': return `<path d="M-28,-364 Q0,-384 28,-364" fill="none" ${ol(8)}/>`;
    case 'shocked': return `<ellipse cx="0" cy="-368" rx="20" ry="26" fill="#7a2630" ${OL}/>`;
    case 'smug': return `<path d="M-30,-378 Q5,-360 36,-388" fill="none" ${ol(8)}/>`;
    default: return `<path d="M-28,-378 Q0,-362 28,-378" fill="none" ${ol(8)}/>`;
  }
}

function hair(c) {
  const hc = c.hairColor || '#4a3426';
  switch (c.hair) {
    case 'fringe': // side parting, a fringe swept across the forehead
      return `<path d="M-128,-480 Q-140,-585 -30,-592 Q90,-598 128,-500 Q110,-540 60,-545 Q-10,-548 -60,-505 Q-95,-530 -128,-480 Z" fill="${hc}" ${OL}/>`;
    case 'swept':
      return `<path d="M-132,-470 Q-150,-600 0,-610 Q150,-600 132,-470 Q120,-540 70,-560 Q0,-575 -70,-560 Q-120,-540 -132,-470 Z" fill="${hc}" ${OL}/>`;
    case 'sides':
      return `<path d="M-136,-440 Q-140,-505 -110,-525 L-100,-470 Z M136,-440 Q140,-505 110,-525 L100,-470 Z" fill="${hc}" ${OL}/>`;
    case 'wisp':
      return `<path d="M-20,-582 Q0,-610 25,-585" fill="none" ${ol(10, hc)}/>`;
    case 'short':
      return `<path d="M-130,-470 Q-138,-590 0,-595 Q138,-590 130,-470 Q115,-545 0,-550 Q-115,-545 -130,-470 Z" fill="${hc}" ${OL}/>`;
    case 'long':
      return `<path d="M-140,-330 Q-165,-600 0,-600 Q165,-600 140,-330 Q120,-420 118,-470 Q100,-545 0,-548 Q-100,-545 -118,-470 Q-120,-420 -140,-330 Z" fill="${hc}" ${OL}/>`;
    case 'messy':
      return `<path d="M-132,-470 L-120,-560 L-80,-540 L-50,-600 L-10,-560 L30,-605 L60,-555 L110,-580 L132,-470 Q110,-530 0,-540 Q-110,-530 -132,-470 Z" fill="${hc}" ${OL}/>`;
    default: return '';
  }
}

function helmet(c) {
  const hc = c.helmetColor || '#5b6157';
  const hi = darker(hc, -0.0);
  let s = '';
  switch (c.helmet) {
    case 'stahlhelm':
      s = `<path d="M-150,-500 Q-150,-620 0,-622 Q150,-620 150,-500 L174,-450 L126,-490 L-126,-490 L-174,-450 Z" fill="${hi}" ${OL}/>`; break;
    case 'brodie':
      s = `<path d="M-185,-490 L185,-490 Q150,-470 120,-490 Q110,-600 0,-600 Q-110,-600 -120,-490 Q-150,-470 -185,-490 Z" fill="${hi}" ${OL}/>`; break;
    case 'adrian':
      s = `<path d="M-160,-480 Q-150,-470 -120,-480 Q-120,-600 0,-605 Q120,-600 120,-480 Q150,-470 160,-480 Q150,-455 0,-462 Q-150,-455 -160,-480 Z" fill="${hi}" ${OL}/><path d="M-20,-605 L0,-630 L20,-605" fill="${hi}" ${OL}/>`; break;
    default:
      s = `<path d="M-145,-470 Q-145,-610 0,-612 Q145,-610 145,-470 Z" fill="${hi}" ${OL}/>`;
  }
  if (c.star) {
    const sc = c.starColor || '#d8433b';
    s += `<path d="M0,-575 L9,-552 L33,-552 L14,-538 L21,-515 L0,-529 L-21,-515 L-14,-538 L-33,-552 L-9,-552 Z" fill="${sc}" stroke="${INK}" stroke-width="3"/>`;
  }
  return s;
}

function mustache(c) {
  const mc = c.mustacheColor || c.hairColor || '#2e2420';
  switch (c.mustache) {
    case 'toothbrush': return `<rect x="-17" y="-412" width="34" height="20" rx="4" fill="${mc}" stroke="${INK}" stroke-width="4"/>`;
    case 'walrus': return `<path d="M-70,-385 Q-60,-420 0,-412 Q60,-420 70,-385 Q40,-398 0,-392 Q-40,-398 -70,-385 Z" fill="${mc}" ${OL}/>`;
    case 'small': return `<path d="M-40,-398 Q0,-418 40,-398 Q0,-404 -40,-398 Z" fill="${mc}" ${ol(4)}/>`;
    default: return '';
  }
}

/**
 * Draws one character.
 * opts: { mood, pose, talk (0..1 mouth open), blink (0..1), look (-1..1), t (seconds), holding }
 */
export function drawCharacter(who, opts = {}) {
  const c = roster[String(who).toLowerCase()] || roster.person;
  const { mood = 'neutral', pose = 'idle', talk = 0, blink = 0, look = 0, t = 0, holding } = opts;
  const [lh, rh] = hands(pose === 'idle' && holding ? 'hold' : pose, t);
  const bodyW = c.round ? 150 : 120;
  let s = '';
  // shadow
  s += `<ellipse cx="0" cy="4" rx="150" ry="22" fill="#000" fill-opacity="0.18"/>`;
  // legs and shoes
  s += `<rect x="-62" y="-120" width="50" height="112" rx="16" fill="${c.trousers}" ${OL}/>`;
  s += `<rect x="12" y="-120" width="50" height="112" rx="16" fill="${c.trousers}" ${OL}/>`;
  s += `<ellipse cx="-42" cy="-6" rx="42" ry="20" fill="#2a2522" ${OL}/><ellipse cx="42" cy="-6" rx="42" ry="20" fill="#2a2522" ${OL}/>`;
  // arms behind the body
  s += arm(-90, -300, lh[0], lh[1], c.outfit);
  // body
  s += `<path d="M-95,-330 Q0,-350 95,-330 Q${bodyW},-200 ${bodyW - 5},-110 Q0,-90 ${-bodyW + 5},-110 Q${-bodyW},-200 -95,-330 Z" fill="${c.outfit}" ${OL}/>`;
  if (c.suit) {
    s += `<path d="M-38,-338 L0,-250 L38,-338 Z" fill="#f4f1ea" ${ol(5)}/>`;
    s += c.bowtie ? `<path d="M-30,-330 L0,-318 L30,-330 L30,-305 L0,-318 L-30,-305 Z" fill="#c23b30" ${ol(4)}/>`
      : `<path d="M-10,-330 L10,-330 L14,-270 L0,-255 L-14,-270 Z" fill="#7b2230" ${ol(4)}/>`;
  } else {
    s += `<path d="M0,-338 L0,-120" stroke="${darker(c.outfit, 0.3)}" stroke-width="5"/>`;
    s += [-275, -225, -175].map((y) => `<circle cx="0" cy="${y}" r="7" fill="${darker(c.outfit, 0.45)}"/>`).join('');
    s += `<path d="M-95,-150 Q0,-135 95,-150" fill="none" stroke="${darker(c.outfit, 0.45)}" stroke-width="16"/>`;
  }
  // right arm in front
  s += arm(90, -300, rh[0], rh[1], c.outfit);
  if (c.armband) {
    const ax = 90 + (rh[0] - 90) * 0.42, ay = -300 + (rh[1] + 300) * 0.42 + 10;
    s += `<circle cx="${ax}" cy="${ay}" r="22" fill="#c8312b" stroke="${INK}" stroke-width="4"/><circle cx="${ax}" cy="${ay}" r="9" fill="#ffffff"/>`;
  }
  s += `<circle cx="${lh[0]}" cy="${lh[1]}" r="25" fill="${SKIN}" ${OL}/><circle cx="${rh[0]}" cy="${rh[1]}" r="25" fill="${SKIN}" ${OL}/>`;
  if (holding === 'paper') {
    s += `<g transform="translate(${rh[0] + 10},${rh[1] - 70}) rotate(8)"><rect x="-38" y="-50" width="76" height="100" fill="#fffdf4" ${ol(5)}/>` +
      [-28, -12, 4, 20].map((y) => `<path d="M-24,${y} L24,${y}" stroke="#9a9a9a" stroke-width="5"/>`).join('') + '</g>';
  } else if (holding === 'flag') {
    s += `<path d="M${rh[0]},${rh[1] + 40} L${rh[0]},${rh[1] - 230}" stroke="${INK}" stroke-width="10"/><path d="M${rh[0]},${rh[1] - 230} L${rh[0] + 140},${rh[1] - 200} L${rh[0]},${rh[1] - 150} Z" fill="#ffffff" ${OL}/>`;
  }
  // neck and head
  s += `<rect x="-30" y="-350" width="60" height="40" fill="${SKIN}" ${OL}/>`;
  if (c.hair === 'long') s += hair(c);
  s += `<circle cx="0" cy="-455" r="138" fill="${SKIN}" ${OL}/>`;
  if (c.jaw) s += `<path d="M-90,-370 Q0,-300 90,-370" fill="${SKIN}" ${OL}/>`;
  if (c.beard) s += `<path d="M-120,-430 Q-120,-310 0,-300 Q120,-310 120,-430 Q90,-360 0,-365 Q-90,-360 -120,-430 Z" fill="${c.hairColor}" ${OL}/>`;
  // ears
  s += `<circle cx="-138" cy="-450" r="22" fill="${SKIN}" ${OL}/><circle cx="138" cy="-450" r="22" fill="${SKIN}" ${OL}/>`;
  s += `<circle cx="0" cy="-455" r="131" fill="${SKIN}"/>`;
  // eyes
  const ery = 30 * (1 - Math.min(1, blink) * 0.92);
  const px = look * 9;
  for (const ex of [-46, 46]) {
    s += `<ellipse cx="${ex}" cy="-465" rx="25" ry="${ery.toFixed(1)}" fill="#ffffff" ${ol(6)}/>`;
    if (blink < 0.6) s += `<circle cx="${ex + px}" cy="-462" r="${mood === 'shocked' ? 8 : 12}" fill="${INK}"/>`;
  }
  if (c.glasses) s += `<circle cx="-46" cy="-465" r="36" fill="none" ${ol(6)}/><circle cx="46" cy="-465" r="36" fill="none" ${ol(6)}/><path d="M-10,-468 L10,-468" ${ol(6)}/>`;
  s += eyebrows(mood);
  // nose
  s += `<path d="M-6,-440 Q14,-420 -8,-408" fill="none" ${ol(6)}/>`;
  s += `<circle cx="-82" cy="-400" r="16" fill="#f0a0a0" fill-opacity="0.45"/><circle cx="82" cy="-400" r="16" fill="#f0a0a0" fill-opacity="0.45"/>`;
  s += mouth(mood, talk);
  s += mustache(c);
  if (c.cigar) s += `<rect x="20" y="-385" width="70" height="16" rx="6" fill="#7a4e2c" ${ol(4)} transform="rotate(12 20 -377)"/><circle cx="92" cy="-362" r="6" fill="#f08a3a"/>`;
  if (c.hair !== 'long') s += hair(c);
  if (c.helmet) s += helmet(c);
  if (c.crown) s += `<path d="M-80,-560 L-80,-640 L-40,-600 L0,-650 L40,-600 L80,-640 L80,-560 Z" fill="#f2c84b" ${OL}/>`;
  return s;
}
