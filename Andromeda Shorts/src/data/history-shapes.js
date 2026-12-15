// Simplified historical borders, as [longitude, latitude] rings. They are drawn over the
// modern map and clipped to the coastline, so edges that run out to sea don't have to be
// exact. Cartoon-accurate, not atlas-accurate.

// Pomerania, Silesia, East Prussia, Danzig and Memel: German in 1939, not today.
export const germanEast = [
  [13.9, 54.2], [15.2, 54.6], [16.5, 54.85], [18.0, 54.95], [19.5, 54.7], [20.5, 55.1], [21.0, 56.0],
  [21.3, 55.9], [21.6, 55.55], [22.1, 55.35], [22.6, 55.1], [22.85, 54.9], [22.75, 54.6], [22.8, 54.35],
  [21.0, 52.0], [18.9, 49.6], [17.5, 49.6], [14.0, 49.4],
];

// The Second Polish Republic in 1939, after it took Teschen (1938).
export const poland1939 = [
  [17.95, 55.2], [18.55, 55.2], [18.55, 54.47], [18.45, 54.35], [18.5, 54.2], [18.75, 54.05], [18.85, 53.95],
  [18.8, 53.6], [18.9, 53.45], [19.3, 53.35], [19.6, 53.35], [20.0, 53.2], [20.6, 53.15], [21.2, 53.25],
  [21.7, 53.35], [22.0, 53.45], [22.4, 53.65], [22.7, 54.0], [22.8, 54.35], [23.45, 54.2], [23.9, 54.3],
  [24.3, 54.55], [24.6, 54.9], [25.2, 55.2], [25.9, 55.35], [26.6, 55.7], [27.6, 55.85], [28.2, 55.6],
  [27.9, 55.0], [27.35, 54.4], [27.1, 53.9], [26.9, 53.6], [27.3, 53.2], [27.6, 52.7], [27.7, 52.2],
  [27.5, 51.3], [27.2, 50.6], [26.6, 50.15], [26.25, 49.7], [26.1, 49.2], [26.25, 48.6], [25.4, 48.5],
  [24.9, 48.2], [24.6, 47.95], [24.1, 48.4], [23.5, 48.75], [23.0, 48.98], [22.6, 49.05], [22.2, 49.2],
  [21.5, 49.4], [20.9, 49.35], [20.3, 49.35], [19.9, 49.2], [19.5, 49.5], [19.0, 49.4], [18.85, 49.5],
  [18.6, 49.7], [18.5, 49.75], [18.35, 49.9], [18.45, 50.05], [18.6, 50.25], [18.85, 50.45], [18.55, 50.65],
  [18.4, 50.95], [18.1, 51.15], [17.6, 51.35], [17.2, 51.45], [16.7, 51.65], [16.3, 51.9], [15.9, 52.2],
  [16.0, 52.55], [16.3, 52.75], [16.6, 53.05], [17.2, 53.15], [17.4, 53.4], [17.35, 53.75], [17.55, 54.05],
  [17.8, 54.3], [17.75, 54.55], [17.9, 54.8],
];

// The Sudetenland (ceded to Germany at Munich, 1938): the border band around the Czech lands.
// Drawn as everything inside the box but outside the Czech core, clipped to Czechia.
export const sudetenOuter = [[11.5, 48.3], [11.5, 51.5], [19.2, 51.5], [19.2, 48.3]];
export const czechCore = [
  [13.2, 49.4], [13.05, 49.75], [13.3, 50.05], [13.75, 50.3], [14.25, 50.42], [14.75, 50.45], [15.2, 50.4],
  [15.6, 50.3], [16.1, 50.15], [16.5, 49.98], [16.95, 49.88], [17.45, 49.82], [17.75, 49.72], [18.05, 49.75],
  [18.45, 49.95], [19.5, 49.9], [19.5, 48.2], [17.15, 48.78], [16.6, 48.9], [16.05, 49.02], [15.5, 48.98],
  [15.0, 48.92], [14.6, 48.83], [14.2, 48.88], [13.8, 49.05], [13.5, 49.22],
];

// Where Germany and the USSR split Poland (September 1939), north to south.
export const partitionLine = [
  [22.9, 54.35], [22.3, 53.5], [21.7, 53.1], [21.9, 52.7], [22.6, 52.4], [23.4, 52.25], [23.65, 52.08],
  [23.6, 51.55], [24.1, 50.85], [23.5, 50.4], [22.95, 50.35], [22.7, 50.05], [22.78, 49.78], [22.65, 49.35],
  [22.75, 48.98],
];

const westOfLine = [...partitionLine, [22.75, 47.0], [10, 47], [10, 57], [22.9, 57]];
const eastOfLine = [...partitionLine, [22.75, 47.0], [35, 47], [35, 57], [22.9, 57]];

// Overlays are drawn in this order, above the modern countries. `redrawAfter` countries
// are painted again on top of an overlay whose rough edge spills over them.
export const overlays = [
  { id: 'germanEast', ring: germanEast, region: 'Germany', noStroke: true,
    redrawAfter: ['Czechia', 'Slovakia'], outlineAfter: ['Lithuania'] },
  { id: 'sudeten', ring: sudetenOuter, hole: czechCore, clipCountry: 'Czechia', region: 'Sudetenland', optional: true, outlineAfter: ['Czechia'] },
  { id: 'poland1939', ring: poland1939, region: 'Poland' },
  { id: 'polandWest', ring: poland1939, clip: westOfLine, region: 'German-occupied Poland', optional: true },
  { id: 'polandEast', ring: poland1939, clip: eastOfLine, region: 'Soviet-occupied Poland', optional: true },
];

// Names a storyboard can colour. Each is a group of modern countries and/or overlays.
// Plain modern country names (as in world-atlas, e.g. "France", "Czechia") work too.
export const regions = {
  'Germany': { countries: ['Germany'], overlays: ['germanEast'] },
  'Poland': { overlays: ['poland1939'] },
  'German-occupied Poland': { overlays: ['polandWest'] },
  'Soviet-occupied Poland': { overlays: ['polandEast'] },
  'USSR': { countries: ['Russia', 'Belarus', 'Ukraine', 'Georgia', 'Armenia', 'Azerbaijan', 'Kazakhstan',
    'Uzbekistan', 'Turkmenistan', 'Kyrgyzstan', 'Tajikistan'] },
  'Soviet Union': { same: 'USSR' },
  'Czechoslovakia': { countries: ['Czechia', 'Slovakia'], overlays: ['sudeten'] },
  'Yugoslavia': { countries: ['Slovenia', 'Croatia', 'Bosnia and Herz.', 'Serbia', 'Montenegro', 'Kosovo', 'Macedonia'] },
  'Britain': { countries: ['United Kingdom'] },
  'UK': { countries: ['United Kingdom'] },
  'Great Britain': { countries: ['United Kingdom'] },
  'Bohemia and Moravia': { countries: ['Czechia'], overlays: ['sudeten'] },
  'Czech lands': { countries: ['Czechia'], overlays: ['sudeten'] },
  'Sudetenland': { overlays: ['sudeten'] },
  'Ireland': { countries: ['Ireland'] },
  'USA': { countries: ['United States of America'] },
  'United States': { countries: ['United States of America'] },
};

// The label point (longitude, latitude) for regions whose label shouldn't sit at the
// centre of their modern shape.
export const labelPoints = {
  'Germany': [10.3, 51.2], 'Poland': [20.5, 52.2], 'USSR': [33, 55.5], 'France': [2.4, 46.8],
  'United Kingdom': [-1.8, 53.2], 'Britain': [-1.8, 53.2], 'UK': [-1.8, 53.2], 'Italy': [12.5, 42.8],
  'Czechoslovakia': [17.5, 49.3], 'Sudetenland': [13.4, 50.45], 'Bohemia and Moravia': [15.3, 49.7], 'German-occupied Poland': [19.6, 51.9], 'Soviet-occupied Poland': [25.6, 52.2],
  'Norway': [9, 61.5], 'Sweden': [15.5, 61], 'Finland': [26, 62.5], 'Spain': [-3.7, 40.2],
};
