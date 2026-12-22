/**
 * @file Remembers the settings on this device, if the user asked for that.
 */
import { hiddenNames, hiddenStars } from '../features/filters/logic/starVisibility.js';
import { captureFormState, restoreFormState } from '../shared/formUtils.js';
import { readStorageItem, removeStorageItem, writeStorageItem } from '../shared/storageUtils.js';
import { logWarn } from '../shared/logger.js';

/** Its name is older than that of this file. Another one would lose what is saved. */
const SETTINGS_KEY = 'astrography-presets';
const SCHEMA_VERSION = 6;
const REMEMBER_ID = 'enable-save-presets';

/** Brings settings saved by earlier versions into the current form. */
export function migrateSettings(savedForm, schemaVersion = 1) {
  const form = { ...savedForm };
  if (schemaVersion < 4) {
    // Clouds used to have one checkbox for the lines and another one for the haze.
    Object.entries(savedForm).forEach(([id, value]) => {
      if (!id.startsWith('dust-density-')) return;
      if (value === true) form[id.replace('dust-density-', 'dust-cloud-')] = true;
      delete form[id];
    });
  }
  if (schemaVersion < 5) {
    // The thickness was in units of the scene and is now in pixels.
    delete form['connection-width-slider'];
    delete form['connection-width-number'];
  }
  if (schemaVersion < 6) {
    // Clouds were drawn around the stars behind them, and are now bodies with an opacity of their own.
    Object.keys(form)
      .filter(id => /^(dust-cloud-mode|cloud-density|cloud-opacity)-/.test(id))
      .forEach(id => { delete form[id]; });
  }
  return form;
}

/** Settings of a map from elsewhere are not saved over the own ones. */
let isSavingOn = true;
export const setSettingsSaving = isOn => { isSavingOn = isOn; };

export function saveSettings(form) {
  if (!isSavingOn) return;
  if (!document.getElementById(REMEMBER_ID).checked) {
    removeStorageItem(SETTINGS_KEY, { onError: error => logWarn('Could not delete the saved settings:', error) });
    return;
  }
  const payload = {
    schemaVersion: SCHEMA_VERSION,
    form: captureFormState(form),
    hiddenStars: [...hiddenStars],
    hiddenNames: [...hiddenNames]
  };
  writeStorageItem(SETTINGS_KEY, JSON.stringify(payload), {
    onError: error => logWarn('Could not save the settings:', error)
  });
}

/** Returns true if saved settings were restored. */
export function loadSettings(form) {
  const text = readStorageItem(SETTINGS_KEY, { onError: error => logWarn('Could not read the saved settings:', error) });
  if (!text) return false;
  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    return false;
  }
  if (!payload?.form || payload.schemaVersion > SCHEMA_VERSION) return false;

  restoreFormState(form, migrateSettings(payload.form, payload.schemaVersion));
  document.getElementById(REMEMBER_ID).checked = true;
  [[hiddenStars, payload.hiddenStars], [hiddenNames, payload.hiddenNames]].forEach(([target, ids]) => {
    target.clear();
    if (Array.isArray(ids)) ids.forEach(id => target.add(id));
  });
  return true;
}
