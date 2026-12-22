/**
 * @file Takes the small pictures of the presets from the app itself: `npm run presets:pictures`. Run it after a change of
 * src/features/filters/state/presets.js or of how the maps look.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { PRESETS } from '../src/features/filters/state/presets.js';
import { startServer } from './server.mjs';

const TARGET = fileURLToPath(new URL('../images/presets/', import.meta.url));
/** Twice the size on the page, for sharp screens. */
const [WIDTH, HEIGHT] = [208, 140];
/** Map, steps to zoom in, and what is turned off to leave a clear picture. */
const VIEWS = Object.freeze({
  'night-sky': ['uvMap', 3], network: ['map3D', 3], clouds: ['map3D', 3], chains: ['map3D', 1],
  'far-seas': ['map3D', 0], 'milky-way': ['map3D', 0], suns: ['map3D', 0]
});
const USUAL = ['map3D', 2];
/** Pages that are open at the same time. */
const PARALLEL = 4;
const EMPIRES = [
  { id: 'a', name: ' ', color: '#4576a6', emblem: { constellation: 'Leo', style: 'both' }, systems: ['Sirius', 'Procyon', "Luyten's Star", 'Ross 614', 'DX Cancri', 'Epsilon Eridani'] },
  { id: 'b', name: ' ', color: '#a8514c', emblem: { constellation: 'Cyg', style: 'symbol' }, systems: ['61 Cygni', 'Struve 2398', 'Kruger 60', 'Groombridge 34', 'Ross 248', 'Gliese 687'] },
  { id: 'c', name: ' ', color: '#4e8a62', emblem: { constellation: 'Cen', style: 'both' }, systems: ['Alpha Centauri', 'Luhman 16', 'Gliese 674', 'SCR 1845-6357', 'Epsilon Indi'] }
];

const server = await startServer();
const browser = await chromium.launch();
try {
  await mkdir(TARGET, { recursive: true });
  const takePicture = async preset => {
    const page = await browser.newPage({ viewport: { width: 900, height: 700 }, deviceScaleFactor: 1 });
    await page.addInitScript(empires => localStorage.setItem('astrography-empires', JSON.stringify({ version: 1, empires })), preset.id === 'empires' ? EMPIRES : []);
    await page.goto(server.url);
    await page.waitForFunction(() => document.getElementById('progress-bar-container').classList.contains('hidden'));
    await page.locator('.preset', { hasText: preset.title }).click();
    // Text would be too small to read, and the rest is not part of the map.
    await page.addStyleTag({ content: '.map-tools, .map-card, .map-hint, header, #progress-bar-container { display: none !important; }' });
    await page.evaluate(() => {
      const set = (id, value) => { const input = document.getElementById(id); if (typeof value === 'boolean') input.checked = value; else input.value = value; };
      [['show-legend', false], ['star-name-opacity-slider', 0], ['show-constellation-names', false], ['show-place-names', false], ['show-cloud-names', false], ['show-connection-distances', false], ['show-grid', false]].forEach(change => set(...change));
      document.getElementById('filters-form').dispatchEvent(new Event('change', { bubbles: true }));
    });
    const [map, zoom] = VIEWS[preset.id] ?? USUAL;
    await page.locator(`#${map}`).focus();
    for (let step = 0; step < zoom; step += 1) await page.keyboard.press('+');
    // Some landscapes take a moment to be found.
    await page.waitForTimeout(1000);
    await page.waitForFunction(() => document.getElementById('panel-time').getAttribute('aria-busy') !== 'true');
    await page.waitForTimeout(2500);
    const picture = await page.locator(`.map-viewport:has(#${map})`).screenshot();
    const data = await page.evaluate(async ([base64, width, height]) => {
      const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${base64}`)).blob());
      // The middle of the map in the shape of the picture.
      const share = Math.min(image.width / width, image.height / height) * 0.94;
      const canvas = Object.assign(document.createElement('canvas'), { width, height });
      const context = canvas.getContext('2d');
      context.imageSmoothingQuality = 'high';
      context.drawImage(image, (image.width - width * share) / 2, (image.height - height * share) / 2, width * share, height * share, 0, 0, width, height);
      return canvas.toDataURL('image/webp', 0.86).split(',')[1];
    }, [picture.toString('base64'), WIDTH, HEIGHT]);
    await writeFile(`${TARGET}${preset.id}.webp`, Buffer.from(data, 'base64'));
    await page.close();
  };
  const queue = [...PRESETS];
  await Promise.all(Array.from({ length: PARALLEL }, async () => { while (queue.length) await takePicture(queue.shift()); }));
  console.log(`Took ${PRESETS.length} pictures.`);
} finally {
  await browser.close();
  server.close();
}
