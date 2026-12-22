/**
 * @file The empires of the user: groups of star systems with a name, a color and an emblem. They are kept in this
 * browser. A system belongs to one empire at most.
 */
import { logWarn } from '../../shared/logger.js';
import { readStorageItem, writeStorageItem } from '../../shared/storageUtils.js';
import { DEFAULT_STYLE, findFigureByName, isEmblem } from './emblems.js';

export const EMPIRES_KEY = 'astrography-empires';
const VERSION = 1;
export const MAX_NAME_LENGTH = 40;
/** Calm colors that are easy to tell apart. */
export const EMPIRE_COLORS = Object.freeze(['#a8514c', '#4576a6', '#a98a45', '#4e8a62', '#7f62a0', '#ab6f42', '#438a8c', '#a45f80']);
/** Emblems for empires that have no star yet. The first star brings that of its constellation. */
const FIRST_EMBLEMS = Object.freeze(['Lyr', 'Cyg', 'Ori', 'Cas', 'CrB', 'Aql', 'Leo', 'UMi']);

const HEX_COLOR = /^#[0-9a-f]{6}$/i;
let empires = [];
let activeId = null;
const listeners = new Set();
/** Empires of a map from elsewhere are not saved over the own ones. */
let isSavingOn = true;

const isText = value => typeof value === 'string' && value.length > 0;

/** Leaves out everything that is not a proper empire, since the storage can hold anything. */
export function cleanEmpires(value) {
  const taken = new Set();
  return (Array.isArray(value) ? value : []).filter(empire => empire && isText(empire.id) && Array.isArray(empire.systems)).map(empire => ({
    id: empire.id,
    name: isText(empire.name) ? empire.name.slice(0, MAX_NAME_LENGTH) : 'Empire',
    color: HEX_COLOR.test(empire.color) ? empire.color : EMPIRE_COLORS[0],
    emblem: isEmblem(empire.emblem) ? empire.emblem : { constellation: FIRST_EMBLEMS[0] },
    systems: empire.systems.filter(name => isText(name) && !taken.has(name) && taken.add(name))
  }));
}

export function loadEmpires() {
  const text = readStorageItem(EMPIRES_KEY, { onError: error => logWarn('Could not read the empires:', error) });
  try {
    empires = cleanEmpires(JSON.parse(text ?? 'null')?.empires);
  } catch (error) {
    logWarn('The saved empires are damaged:', error);
    empires = [];
  }
  activeId = empires[0]?.id ?? null;
  return empires;
}

/** Keeps the empires and tells everyone. Returns false if they could not be saved. */
function change(next) {
  empires = next;
  if (!empires.some(({ id }) => id === activeId)) activeId = empires.at(-1)?.id ?? null;
  const isSaved = !isSavingOn || writeStorageItem(EMPIRES_KEY, JSON.stringify({ version: VERSION, empires }), {
    onError: error => logWarn('Could not save the empires:', error)
  });
  listeners.forEach(listener => listener({ isSaved }));
  return isSaved;
}

/** Calls `listener({ isSaved })` after every change. */
export function onEmpiresChange(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const getEmpires = () => empires;
export const getActiveEmpire = () => empires.find(({ id }) => id === activeId) ?? null;
export const getEmpireOf = systemName => empires.find(({ systems }) => systems.includes(systemName)) ?? null;

/** The empire that new stars are added to. */
export function setActiveEmpire(id) {
  if (activeId === id) return;
  activeId = id;
  listeners.forEach(listener => listener({ isSaved: true }));
}

/** Founds an empire, which becomes the active one. */
export function createEmpire(changes = {}) {
  const number = empires.length + 1;
  const free = EMPIRE_COLORS.find(color => !empires.some(empire => empire.color === color)) ?? EMPIRE_COLORS[empires.length % EMPIRE_COLORS.length];
  const id = `${Date.now().toString(36)}-${number}-${Math.random().toString(36).slice(2, 7)}`;
  activeId = id;
  change([...empires, { id, name: `Empire ${number}`, color: free, emblem: { constellation: FIRST_EMBLEMS[(number - 1) % FIRST_EMBLEMS.length], style: DEFAULT_STYLE, isFirst: true }, systems: [], ...changes }]);
  return getActiveEmpire();
}

export const updateEmpire = (id, changes) => change(empires.map(empire => (empire.id === id ? cleanEmpires([{ ...empire, ...changes }])[0] : empire)));
export const setEmpireSaving = isOn => { isSavingOn = isOn; };

/** Brings back an earlier state, or takes over empires from elsewhere. */
export const replaceEmpires = list => change(cleanEmpires(list));
export const removeEmpire = id => change(empires.filter(empire => empire.id !== id));

/**
 * Gives a system to an empire, and takes it away from the one it belonged to. With null it becomes free. The first one
 * of an empire also brings the emblem of its `constellation`, unless the user has chosen another.
 */
export function assignSystem(systemName, id, constellation = null) {
  const figure = findFigureByName(constellation);
  change(empires.map(empire => {
    const systems = empire.systems.filter(name => name !== systemName);
    if (empire.id !== id) return { ...empire, systems };
    const isFirst = !systems.length && empire.emblem.isFirst && figure;
    return { ...empire, systems: [...systems, systemName], emblem: isFirst ? { constellation: figure.id, style: empire.emblem.style } : empire.emblem };
  }));
}
