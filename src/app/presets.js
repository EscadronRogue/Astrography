/**
 * @file Remembers the settings on this device, if the user asked for that.
 */
import { hiddenNames, hiddenStars } from '../features/filters/logic/starVisibility.js';
import { captureFormState, restoreFormState } from '../shared/formUtils.js';
import { readStorageItem, removeStorageItem, writeStorageItem } from '../shared/storageUtils.js';
import { logWarn } from '../shared/logger.js';

export const PRESET_KEY = 'astrography-presets';
export const PRESET_SCHEMA_VERSION = 5;
const REMEMBER_ID = 'enable-save-presets';

/** Brings settings saved by earlier versions into the current form. */
export function migratePresetForm(savedForm, schemaVersion = 1) {
  const form = { ...savedForm };
  if (schemaVersion < 4) {
    // Clouds used to have one checkbox for the lines and another one for the haze.
    let hasDensity = false;
    const hasLines = Object.entries(savedForm).some(([id, value]) => (
      id.startsWith('dust-cloud-') && !id.startsWith('dust-cloud-mode-') && value === true
    ));
    Object.entries(savedForm).forEach(([id, value]) => {
      if (!id.startsWith('dust-density-')) return;
      if (value === true) {
        form[id.replace('dust-density-', 'dust-cloud-')] = true;
        hasDensity = true;
      }
      delete form[id];
    });
    if (!('dust-cloud-mode-lines' in savedForm) && (hasDensity || hasLines)) {
      form['dust-cloud-mode-density'] = hasDensity;
      form['dust-cloud-mode-lines'] = !hasDensity;
    }
  }
  if (schemaVersion < 5) {
    // The thickness was in units of the scene and is now in pixels.
    delete form['connection-width-slider'];
    delete form['connection-width-number'];
  }
  return form;
}

export function savePresets(form) {
  if (!document.getElementById(REMEMBER_ID).checked) {
    removeStorageItem(PRESET_KEY, { onError: error => logWarn('Could not delete the saved settings:', error) });
    return;
  }
  const payload = {
    schemaVersion: PRESET_SCHEMA_VERSION,
    form: captureFormState(form),
    hiddenStars: [...hiddenStars],
    hiddenNames: [...hiddenNames]
  };
  writeStorageItem(PRESET_KEY, JSON.stringify(payload), {
    onError: error => logWarn('Could not save the settings:', error)
  });
}

/** Returns true if saved settings were restored. */
export function loadPresets(form) {
  const text = readStorageItem(PRESET_KEY, { onError: error => logWarn('Could not read the saved settings:', error) });
  if (!text) return false;
  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    return false;
  }
  if (!payload?.form || payload.schemaVersion > PRESET_SCHEMA_VERSION) return false;

  restoreFormState(form, migratePresetForm(payload.form, payload.schemaVersion));
  document.getElementById(REMEMBER_ID).checked = true;
  [[hiddenStars, payload.hiddenStars], [hiddenNames, payload.hiddenNames]].forEach(([target, ids]) => {
    target.clear();
    if (Array.isArray(ids)) ids.forEach(id => target.add(id));
  });
  return true;
}
