import skydeck from './skydeck.js';
import alpine from './alpine.js';
import mesa from './mesa.js';
import town from './town.js';
import ember from './ember.js';
import { compileTrack } from '../core/track.js';

export const TRACKS = { skydeck, alpine, mesa, town, ember };
export const TRACK_IDS = Object.keys(TRACKS);

const compiled = new Map();
export function getTrack(id) {
  if (!Object.hasOwn(TRACKS, id)) throw new Error(`No track called ${id}`);
  if (!compiled.has(id)) compiled.set(id, compileTrack(TRACKS[id]));
  return compiled.get(id);
}
