// Vite plugin: the build joins the hundred-odd files of public/assets into a few packs, so that opening the game takes
// a couple of dozen requests at most. src/core/files.js reads them back. In development every file is loaded on its own.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, rmSync, rmdirSync } from 'node:fs';
import path from 'node:path';

const ID = 'virtual:packs';
const LIMIT = 25 << 20; // Cloudflare refuses larger files
const sets = (...names) => names.map((n) => `tex/${n}/`);

// A pack is fetched whole when its first file is wanted, so files that are needed together belong together.
// An entry is a file, or a folder with its slash. What is listed nowhere stays a file of its own.
const PACKS = {
  kart: ['kart/', 'fx/', 'sky/sun.json'],
  sounds: ['audio/manifest.json', 'audio/music_menu.mp3', ...'brake cheer crash_big crash_med crash_small crowd freewheel go horn1 horn2 lava metal1 metal2 push1 push2 push3 rattle roll_asphalt roll_cobble roll_dirt roll_metal roll_wood sandbag scrape skid straw1 straw2 thud1 thud2 ui_back ui_bag ui_beep ui_down ui_error ui_final ui_join ui_leave ui_move ui_ready ui_select ui_up ui_win wet wind wood1 wood2 amb_alpine'.split(' ').map((n) => `audio/${n}.mp3`)],
  // wanted by three or four maps, and the small files wanted by two
  shared: [...sets('asphalt', 'gravel', 'bark', 'concrete', 'metal_plate', 'wood_planks', 'straw', 'rusty_metal'), ...['crowd.json', 'crowd.webp', 'crowd_normal.webp', 'rock_slab.glb', 'boulder.glb', 'scrub.webp', 'rock_face.glb'].map((n) => `props/${n}`)],
  masonry: sets('cobble', 'forest_floor', 'alpine_rock', 'stone_wall', 'plaster', 'slate'), // alpine, town and skydeck
  alpine: ['sky/alpine.hdr', ...sets('grass', 'snow'), ...['fir_bough.webp', 'fir_tree.webp', 'rock_face_b.glb', 'stump.glb', 'log.glb'].map((n) => `props/${n}`)],
  skydeck: ['sky/skydeck.hdr', ...sets('canopy'), 'props/leaf_spray.webp', 'props/leaf_tree.webp'],
  mesa: ['sky/mesa.hdr', ...sets('dirt', 'sand', 'red_rock'), 'props/boulder_desert.glb', 'props/cliff_desert.glb'],
  town: ['sky/town.hdr', ...sets('roof_tiles', 'brick'), 'props/barrel.glb', 'props/crate.glb', 'props/buoy.glb'],
  ember: ['sky/ember.hdr', ...sets('asphalt_worn', 'ash', 'volcanic_rock', 'basalt')],
  ...Object.fromEntries(['alpine', 'mesa', 'town', 'ember'].map((m) => [`sounds-${m}`, [`audio/music_${m}.mp3`, `audio/music_${m}_fire.mp3`, ...(m === 'alpine' ? [] : [`audio/amb_${m}.mp3`])]])),
};
const TYPES = { '.webp': 'image/webp', '.json': 'application/json', '.mp3': 'audio/mpeg', '.glb': 'model/gltf-binary' };

function list(root) {
  const all = readdirSync(root, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.relative(root, path.join(e.parentPath, e.name)).split(path.sep).join('/')).sort();
  const packed = new Set();
  return Object.entries(PACKS).map(([name, entries]) => {
    const files = entries.flatMap((entry) => {
      const found = entry.endsWith('/') ? all.filter((f) => f.startsWith(entry)) : all.filter((f) => f === entry);
      if (!found.length) throw new Error(`pack ${name}: nothing at public/assets/${entry}`);
      return found;
    });
    for (const f of files) { if (packed.has(f)) throw new Error(`${f} is in two packs`); packed.add(f); }
    return { name, files };
  });
}

export function packs() {
  let config;
  return {
    name: 'gravity-kart-packs',
    configResolved(c) { config = c; },
    resolveId: (id) => (id === ID ? `\0${ID}` : null),
    load(id) {
      if (id !== `\0${ID}`) return null;
      const urls = {}, files = {};
      if (config.command === 'build') {
        const root = path.join(config.publicDir, 'assets');
        for (const pack of list(root)) {
          const parts = pack.files.map((f) => readFileSync(path.join(root, f)));
          let at = 0;
          pack.files.forEach((f, i) => { files[f] = [pack.name, at, at += parts[i].length, TYPES[path.extname(f)] ?? '']; });
          const source = Buffer.concat(parts);
          if (source.length > LIMIT) throw new Error(`pack ${pack.name} is ${(source.length / 1048576).toFixed(1)} MiB, over the limit of 25`);
          urls[pack.name] = `assets/${pack.name}-${createHash('sha256').update(source).digest('hex').slice(0, 8)}.pack`;
          this.emitFile({ type: 'asset', fileName: urls[pack.name], source });
        }
      }
      return `export const urls = ${JSON.stringify(urls)};\nexport const files = ${JSON.stringify(files)};`;
    },
    // Vite has copied public/ as it is: take out what the packs hold
    closeBundle() {
      if (config.command !== 'build') return;
      const root = path.resolve(config.root, config.build.outDir, 'assets');
      for (const { files } of list(path.join(config.publicDir, 'assets'))) for (const f of files) rmSync(path.join(root, f), { force: true });
      for (const e of readdirSync(root, { recursive: true, withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => path.join(d.parentPath, d.name)).sort().reverse()) {
        if (!readdirSync(e).length) rmdirSync(e);
      }
    },
  };
}
