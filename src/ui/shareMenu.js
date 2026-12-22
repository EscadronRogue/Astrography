/**
 * @file The menu for taking a map along: a link, or a file. And the line above the maps while one from elsewhere is open.
 */
import { describeMap, fromLink, readMap, toLink } from '../app/sharedMap.js';
import { downloadBlob } from '../features/export/downloadUtils.js';
import { logWarn } from '../shared/logger.js';
import { notify } from '../shared/userNotifications.js';
import { createMenu } from './icons.js';
import { createButton, createElement } from './sidebar/controls.js';

const FILE_NAME = 'astrography_map.json';

const reject = () => notify('This is no Astrography map', '', { type: 'error' });

/**
 * @param {Object} options
 * @param {Object} options.sharedMap - See createSharedMap().
 * @param {Function} options.getViewpoint - The id of the star that the maps are seen from, or null.
 */
export async function setupShareMenu(form, { sharedMap, getViewpoint }) {
  const copyLink = async () => {
    const map = describeMap(form, getViewpoint());
    const link = `${location.origin}${location.pathname}${await toLink(map)}`;
    try {
      await navigator.clipboard.writeText(link);
      notify('Link copied', map.empires.some(({ emblem }) => emblem.picture) ? 'Own pictures are only in files.' : '');
    } catch (error) {
      logWarn('The link could not be copied:', error);
      // The address bar is the other place from which links are copied.
      history.replaceState(null, '', link);
      notify('Copy the link from the address bar');
    }
  };
  const saveFile = () => {
    downloadBlob(new Blob([JSON.stringify(describeMap(form, getViewpoint()), null, 1)], { type: 'application/json' }), FILE_NAME);
  };
  const open = async map => {
    if (map) await sharedMap.open(map, getViewpoint());
    else reject();
  };
  const input = createElement('input', { type: 'file', accept: '.json,application/json', hidden: true });
  input.addEventListener('change', async () => {
    if (input.files.length) await open(readMap(await input.files[0].text()));
    input.value = '';
  });

  const [button, menu] = createMenu('Share', 'share', [
    createButton('Copy Link', copyLink), createButton('Save File', saveFile), createButton('Open File', () => input.click())
  ]);
  document.getElementById('history').append(button, menu, input);

  const openLink = async () => {
    if (location.hash.startsWith('#map=')) await open(await fromLink(location.hash));
  };
  window.addEventListener('hashchange', openLink);
  await openLink();
}

/** Says that the map on the page is not the own one, and what can be done with it. */
export function setupSharedBanner({ keep, close }) {
  const banner = document.getElementById('shared-banner');
  const run = action => async () => {
    history.replaceState(null, '', location.pathname);
    await action();
  };
  banner.append(
    createElement('span', { textContent: 'This map is not saved.' }),
    createButton('Add to Mine', run(keep), { className: 'button' }),
    createButton('Back to Mine', run(close), { className: 'button is-main' })
  );
  return isOpen => { banner.hidden = !isOpen; };
}
