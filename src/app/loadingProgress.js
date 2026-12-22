/**
 * @file The progress bar shown while the app starts.
 */
export function setProgress(fraction, label) {
  document.getElementById('progress-bar-fill').style.width = `${Math.round(Math.min(1, fraction) * 100)}%`;
  document.getElementById('progress-bar-label').textContent = label;
}

export function hideProgress() {
  document.getElementById('progress-bar-container').classList.add('hidden');
}

export function showStartError(error) {
  setProgress(0, `Astrography could not start: ${error?.message || error}`);
  document.getElementById('progress-bar-container').classList.add('is-error');
}
