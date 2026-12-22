/**
 * @file Maps as files and links. A map from elsewhere is only shown at first. Nothing of the own one is lost until its
 * owner decides what to do with it.
 */
import { cleanEmpires, setEmpireSaving } from '../features/empires/empireStore.js';
import { captureMap, restoreMap } from './mapState.js';
import { setSettingsSaving } from './savedSettings.js';

const KIND = 'astrography-map';
const VERSION = 1;
const LINK_START = '#map=';
/** Longer texts are no maps. This is also what a packed link may unpack to. */
const MAX_LENGTH = 8_000_000;

/** Only what differs from the defaults, so that links stay short. */
function getChanges(form, settings) {
  return Object.fromEntries([...form.querySelectorAll('input')].flatMap(input => {
    const { id, type, defaultChecked, defaultValue } = input;
    if (!Object.hasOwn(settings, id) || id.endsWith('-number')) return [];
    const usual = type === 'checkbox' || type === 'radio' ? defaultChecked : defaultValue;
    return settings[id] === usual ? [] : [[id, settings[id]]];
  }));
}

/** @param {string|null} viewpoint - The id of the star that the maps are seen from. */
export function describeMap(form, viewpoint = null) {
  const { settings, ...rest } = captureMap(form);
  return { kind: KIND, version: VERSION, settings: getChanges(form, settings), viewpoint, ...rest };
}

const isTextList = value => Array.isArray(value) && value.every(item => typeof item === 'string');

/** Reads a map from a file or link, which can hold anything. Returns null if it is none. */
export function readMap(text) {
  if (text.length > MAX_LENGTH) return null;
  try {
    const map = JSON.parse(text);
    if (map?.kind !== KIND || !(map.version <= VERSION) || typeof map.settings !== 'object') return null;
    const settings = Object.fromEntries(Object.entries(map.settings ?? {}).filter(([, value]) => ['string', 'number', 'boolean'].includes(typeof value)));
    return {
      settings,
      hiddenStars: isTextList(map.hiddenStars) ? map.hiddenStars : [],
      hiddenNames: isTextList(map.hiddenNames) ? map.hiddenNames : [],
      empires: cleanEmpires(map.empires),
      viewpoint: typeof map.viewpoint === 'string' ? map.viewpoint : null
    };
  } catch {
    return null;
  }
}

/** Runs bytes through one of the browser's packers, up to MAX_LENGTH. */
async function run(stream, bytes) {
  const writer = stream.writable.getWriter();
  // Damaged data makes reading fail below, and nobody waits for these.
  writer.write(bytes).catch(() => {});
  writer.close().catch(() => {});
  const chunks = [];
  let length = 0;
  for (const reader = stream.readable.getReader(); ;) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > MAX_LENGTH) throw new Error('Too long.');
    chunks.push(value);
  }
  return new Uint8Array(await new Blob(chunks).arrayBuffer());
}

/** The end of a link. Own pictures would make it far too long, so those empires get the emblem of a constellation. */
export async function toLink(map) {
  const empires = map.empires.map(({ emblem, ...empire }) => ({ ...empire, ...(emblem.picture ? {} : { emblem }) }));
  const bytes = await run(new CompressionStream('deflate-raw'), new TextEncoder().encode(JSON.stringify({ ...map, empires })));
  const base64 = btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(''));
  return LINK_START + base64.replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

/** The map in the end of an address, or null. */
export async function fromLink(hash) {
  if (!hash.startsWith(LINK_START)) return null;
  try {
    const base64 = hash.slice(LINK_START.length).replaceAll('-', '+').replaceAll('_', '/');
    const bytes = Uint8Array.from(atob(base64), letter => letter.charCodeAt(0));
    return readMap(new TextDecoder().decode(await run(new DecompressionStream('deflate-raw'), bytes)));
  } catch {
    return null;
  }
}

/** The own empires with those of another map. Stars that already belong to an own empire stay there. */
export function joinEmpires(own, others) {
  const ids = new Set(own.map(({ id }) => id));
  return cleanEmpires([...own, ...others.map(empire => (ids.has(empire.id) ? { ...empire, id: `${empire.id}-2` } : empire))])
    .filter(({ systems }, index) => index < own.length || systems.length);
}

/**
 * Shows maps from elsewhere.
 * @param {Object} options
 * @param {Function} options.onShow - async (map) after the form was set. `map.viewpoint` is an id or null.
 * @param {Function} options.onOpen - (isOpen) when a map from elsewhere is shown or gone.
 */
export function createSharedMap(form, { onShow, onOpen }) {
  let own = null;
  const setSaving = isOn => { setEmpireSaving(isOn); setSettingsSaving(isOn); };
  const show = map => {
    restoreMap(form, map);
    return onShow(map);
  };
  return {
    isOpen: () => own !== null,
    async open(map, viewpoint) {
      own ??= { ...captureMap(form), viewpoint };
      setSaving(false);
      const inputs = ['enable-save-presets', 'enable-star-interactions'].map(id => form.querySelector(`#${id}`)).filter(Boolean);
      const kept = inputs.map(({ checked }) => checked);
      form.reset();
      // How the page works stays as its owner wants it.
      inputs.forEach((input, index) => { input.checked = kept[index]; });
      onOpen(true);
      await show(map);
    },
    /** Goes on with this map, together with the own empires. */
    async keep(viewpoint) {
      const { empires } = own;
      own = null;
      setSaving(true);
      onOpen(false);
      const map = captureMap(form);
      await show({ ...map, empires: joinEmpires(empires, map.empires), viewpoint });
    },
    async close() {
      const map = own;
      own = null;
      onOpen(false);
      await show(map);
      setSaving(true);
    }
  };
}
