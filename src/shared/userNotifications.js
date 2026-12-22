/**
 * @file Short messages in the corner of the page.
 */
const REGION_ID = 'app-notification-region';
const SUCCESS_DURATION_MS = 5000;
const ERROR_DURATION_MS = 12000;

function getRegion() {
  let region = document.getElementById(REGION_ID);
  if (!region) {
    region = document.createElement('div');
    region.id = REGION_ID;
    // Inside the fullscreen element, or it would not be visible there.
    (document.fullscreenElement ?? document.body).append(region);
  }
  return region;
}

/** @param {'success'|'error'} [type] */
export function notify(title, message = '', { type = 'success', durationMs } = {}) {
  const item = document.createElement('div');
  item.className = `app-notification app-notification-${type}`;
  item.setAttribute('role', type === 'error' ? 'alert' : 'status');

  const titleElement = document.createElement('div');
  titleElement.className = 'app-notification-title';
  titleElement.textContent = title;
  const messageElement = document.createElement('div');
  messageElement.className = 'app-notification-message';
  messageElement.textContent = message;
  const closeButton = document.createElement('button');
  closeButton.type = 'button';
  closeButton.className = 'app-notification-close';
  closeButton.setAttribute('aria-label', 'Close the message');
  closeButton.textContent = '×';
  closeButton.addEventListener('click', () => item.remove());

  item.append(titleElement, messageElement, closeButton);
  getRegion().append(item);
  setTimeout(() => item.remove(), durationMs ?? (type === 'error' ? ERROR_DURATION_MS : SUCCESS_DURATION_MS));
  return item;
}

export function notifyError(title, error) {
  return notify(title, error?.message || String(error ?? ''), { type: 'error' });
}
