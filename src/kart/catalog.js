// What the garage offers. Every body shares one physics, so the stats only describe how each one feels to look at.
export const KARTS = [
  { id: 'wireframe', name: 'Wireframe', blurb: 'Welded chromoly tubes, a chequer-plate floor and nothing you do not need.', stats: { speed: 3, grip: 4, weight: 1 } },
  { id: 'orchard', name: 'Orchard Crate', blurb: 'Grandpa\'s soapbox: screwed plywood, leather hood straps and a painted bonnet.', stats: { speed: 3, grip: 3, weight: 3 } },
  { id: 'comet', name: 'Comet 34', blurb: 'Hand-beaten aluminium streamliner, a thousand rivets and a tail fin.', stats: { speed: 5, grip: 2, weight: 3 } },
  { id: 'kestrel', name: 'Kestrel RS', blurb: 'Carbon tub, deep-section wheels and a fairing shaped in a shed wind tunnel.', stats: { speed: 4, grip: 4, weight: 2 } },
  { id: 'orehound', name: 'Ore Hound', blurb: 'A quarry tub on wheels. Rust, rivets, chain and patched steel.', stats: { speed: 2, grip: 3, weight: 5 }, wear: 1 },
  { id: 'skytub', name: 'Sky Tub', blurb: 'Moulded plastic, chrome handlebars, feet up front. Straight off the hire rank.', stats: { speed: 3, grip: 4, weight: 2 } },
];

// color: main, accent: stripes and second suit colour, ink: number plate lettering
export const PAINTS = [
  { id: 'crimson', name: 'Crimson', color: '#a50f16', accent: '#f1ead8' },
  { id: 'tangerine', name: 'Tangerine', color: '#e8590c', accent: '#16181d' },
  { id: 'sunflower', name: 'Sunflower', color: '#f0b400', accent: '#16181d' },
  { id: 'lime', name: 'Acid Lime', color: '#76c410', accent: '#122014' },
  { id: 'racing-green', name: 'Racing Green', color: '#0b3d24', accent: '#d9b86a' },
  { id: 'teal', name: 'Lagoon', color: '#008c8c', accent: '#f1ead8' },
  { id: 'azure', name: 'Azure', color: '#1479d6', accent: '#f4f6f8' },
  { id: 'midnight', name: 'Midnight', color: '#141c4a', accent: '#e8590c' },
  { id: 'violet', name: 'Violet', color: '#5b21a6', accent: '#f0b400' },
  { id: 'magenta', name: 'Magenta', color: '#c3146f', accent: '#f4f6f8' },
  { id: 'ivory', name: 'Ivory', color: '#e6dfc8', accent: '#8d1b1b' },
  { id: 'graphite', name: 'Graphite', color: '#2b2e33', accent: '#76c410', metal: 0.6 },
];
