/**
 * @file Uses the page in real browsers: draws the maps, changes settings, finds a star, exports.
 *
 * ASTROGRAPHY_BROWSERS  Browsers to use, separated by commas (default: chromium). A missing browser is an error.
 * ASTROGRAPHY_TARGETS   Parts to run, separated by commas: desktop, cells, files, phone (default: all).
 * ASTROGRAPHY_HEADED    Set to 1 to open windows. Firefox has no 3D graphics without one on many machines.
 * ASTROGRAPHY_URL       Test a published page instead of the files of this folder.
 */
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as playwright from 'playwright';
import { startServer } from './server.mjs';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const artifacts = join(root, 'artifacts', 'browser-smoke');
const readList = text => text.split(',').map(name => name.trim()).filter(Boolean);
const browserNames = readList(process.env.ASTROGRAPHY_BROWSERS || 'chromium');
/** Parts of the test, so that they can run next to each other. All of them if there is no choice. */
const targets = readList(process.env.ASTROGRAPHY_TARGETS || '');

const MAPS = ['map3D', 'uvMap', 'sphereMap'];
/** Button, map, start of the file, smallest believable size. */
const EXPORTS = [
  ['export-true-png', 'map3D', '\x89PNG', 200_000],
  ['export-uv-png', 'uvMap', '\x89PNG', 200_000],
  ['export-globe-pdf', 'sphereMap', '%PDF', 100_000],
  ['export-stl', 'map3D', '', 100_000],
  ['export-stl-kit', 'map3D', 'PK', 100_000]
];
/** Far more than needed; the first version of the app took minutes here, or crashed. */
const ALL_STARS_LIMIT_MS = 20_000;

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

/** Everything a test needs to use the page like a person. */
function createUser(page, label) {
  const get = id => page.locator(`#${id}`);
  const isReady = async () => {
    const progress = get('progress-bar-container');
    await page.waitForFunction(() => /\b(hidden|is-error)\b/.test(document.getElementById('progress-bar-container').className))
      .catch(async () => { throw new Error(`The page does not get ready: ${await progress.textContent()}`); });
    const isBroken = await progress.evaluate(element => element.classList.contains('is-error'));
    assert(!isBroken, `The page did not start: ${(await progress.textContent()).trim()}`);
  };
  const user = {
    page,
    label,
    get,
    async open(url) {
      await page.goto(url);
      await isReady();
    },
    async reload() {
      await page.reload();
      await isReady();
    },
    getCount: async () => Number((await get('star-count').innerText()).match(/^[\d,]+/)[0].replaceAll(',', '')),
    getValue: id => get(id).inputValue(),
    /** The card of what is selected. */
    getCard: () => page.locator('.map-card.is-open:not([hidden])'),
    screenshot: name => page.screenshot({ path: join(artifacts, `${label}-${name}.png`) }),
    /** Waits until the maps show what the settings say. */
    async settle(change) {
      const getUpdates = () => page.evaluate(() => globalThis.__astrographyPerformance.filter(({ name }) => name === 'filters.apply').length);
      const before = await getUpdates();
      await change();
      await page.waitForFunction(count => (
        globalThis.__astrographyPerformance.filter(({ name }) => name === 'filters.apply').length > count
      ), before, { timeout: 60_000 });
      await page.waitForTimeout(300);
    },
    openPanel: id => page.evaluate(panel => { document.getElementById(panel).open = true; }, id),
    async setNumber(id, value) {
      await get(id).fill(String(value));
      await get(id).press('Enter');
    },
    /** How many different colors a map shows, or its part to the right of a share of its width. An empty map has one. */
    async countColors(id, from = 0) {
      const picture = await get(id).screenshot({ path: join(artifacts, `${label}-${id}.png`) });
      return page.evaluate(async ([base64, share]) => {
        const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${base64}`)).blob());
        const canvas = document.createElement('canvas');
        canvas.width = image.width;
        canvas.height = image.height;
        const context = canvas.getContext('2d');
        context.drawImage(image, 0, 0);
        const left = Math.floor(image.width * share);
        return new Set(new Uint32Array(context.getImageData(left, 0, image.width - left, image.height).data.buffer)).size;
      }, [picture.toString('base64'), from]);
    },
    async checkMaps() {
      for (const id of MAPS) {
        const colors = await user.countColors(id);
        assert(colors > 200, `#${id} looks empty: ${colors} colors`);
      }
    }
  };
  return user;
}

const TESTS = {
  desktop: {
    options: { viewport: { width: 1440, height: 1000 } },
    steps: {
      async 'draws the maps'(user) {
        await user.checkMaps();
        assert(await user.getCount() > 100, 'Too few stars');
        await user.screenshot('start');
      },
      async 'shows the whole catalogue'(user) {
        await user.openPanel('panel-distance');
        const start = Date.now();
        await user.settle(() => user.setNumber('max-distance-number', 100));
        const duration = Date.now() - start;
        assert(await user.getCount() > 8500, 'Stars are missing');
        assert(duration < ALL_STARS_LIMIT_MS, `Took ${duration} ms`);
        await user.checkMaps();
        await user.screenshot('all-stars');
        await user.settle(() => user.setNumber('max-distance-number', 20));
      },
      async 'lays the maps on the galaxy'(user) {
        const count = await user.getCount();
        await user.openPanel('panel-maps');
        await user.settle(() => user.page.getByRole('radio', { name: 'Galaxy' }).click());
        assert(await user.getCount() === count, 'The base plane changes what is shown');
        await user.checkMaps();
        await user.screenshot('galaxy');
        await user.settle(() => user.page.getByRole('radio', { name: 'Equator' }).click());
      },
      async 'lets the stars drift through time'(user) {
        await user.openPanel('panel-time');
        const map = user.get('map3D');
        const before = await map.screenshot();
        await user.settle(() => user.setNumber('time-number', 20000));
        assert(/in 20,000 years/.test(await user.get('star-count').innerText()), 'It does not say which year it is');
        assert(!before.equals(await map.screenshot()), 'The stars did not move');
        assert(await user.page.getByRole('switch', { name: 'Gas Clouds' }).isDisabled(), 'Clouds cannot be known then');
        // Another year has other seas.
        await user.openPanel('panel-places');
        const list = user.get('place-list');
        const today = await list.innerText();
        await user.settle(() => user.page.getByRole('switch', { name: 'Seas and Continents' }).click());
        assert(await list.innerText() !== today, 'The seas are still those of today');
        await user.checkMaps();
        await user.screenshot('time');
        await user.settle(() => user.page.getByRole('switch', { name: 'Seas and Continents' }).click());
        await user.settle(() => user.setNumber('time-number', 0));
        assert(await list.innerText() === today, 'The seas of today are not back');
        assert(!/\d years/.test(await user.get('star-count').innerText()), 'Not back today');
      },
      async 'shows seas and continents at any distance'(user) {
        await user.openPanel('panel-places');
        await user.settle(() => user.page.getByRole('switch', { name: 'Seas and Continents' }).click());
        const list = user.get('place-list');
        const near = await list.innerText();
        await user.openPanel('panel-distance');
        await user.settle(() => user.setNumber('max-distance-number', 60));
        assert(await list.innerText() !== near && await list.getByRole('button').count() > 20, 'The places are still the near ones');
        await user.settle(() => user.get('cut-places').check());
        await user.settle(() => user.setNumber('place-height-number', 40));
        assert(await user.getValue('place-height-number') === '40', 'The cut does not reach high enough');
        await user.checkMaps();
        await user.screenshot('far-places');
        await user.settle(() => user.setNumber('place-height-number', 0));
        await user.settle(() => user.get('cut-places').uncheck());
        await user.settle(() => user.setNumber('max-distance-number', 20));
        assert(await list.innerText() === near, 'The near ones are not back');
        await user.settle(() => user.page.getByRole('switch', { name: 'Seas and Continents' }).click());
      },
      async 'moves the sky map past its edge'(user) {
        const { page } = user;
        const map = user.get('uvMap');
        await map.scrollIntoViewIfNeeded();
        const { x, y, width, height } = await map.boundingBox();
        // Twice, so that more than half of the view lies past 24 hours.
        for (let round = 0; round < 2; round += 1) {
          await page.mouse.move(x + width * 0.7, y + height / 2);
          await page.mouse.down();
          await page.mouse.move(x + width * 0.35, y + height / 2, { steps: 5 });
          await page.mouse.up();
        }
        await page.waitForTimeout(300);
        const colors = await user.countColors('uvMap', 0.6);
        assert(colors > 200, `Nothing follows after 24 hours: ${colors} colors`);
      },
      async 'draws every overlay'(user) {
        for (const title of ['Connections', 'Density', 'Isolation', 'Seas and Continents', 'Gas Clouds', 'Planes']) {
          const layer = user.page.getByRole('switch', { name: title });
          await user.settle(() => layer.click());
          assert(await layer.isChecked(), `${title} is not on`);
        }
        await user.checkMaps();
        await user.screenshot('overlays');
      },
      async 'turns the maps to a sea from the list'(user) {
        await user.openPanel('panel-places');
        const map = user.get('map3D');
        await map.scrollIntoViewIfNeeded();
        const before = await map.screenshot();
        const button = user.page.getByRole('button', { name: /^Mare Persei/ });
        await user.settle(() => button.click());
        assert(await button.getAttribute('aria-pressed') === 'true', 'The list does not show what is selected');
        await map.scrollIntoViewIfNeeded();
        assert(!before.equals(await map.screenshot()), 'The 3D map did not move');
        await user.checkMaps();
        await user.screenshot('places');
        await user.settle(() => button.click());
        assert(await button.getAttribute('aria-pressed') === 'false', 'The sea is still selected');
        await user.settle(() => user.get('show-land').uncheck());
        await user.settle(() => user.get('show-seas').uncheck());
        await user.settle(() => button.click());
        assert(await user.get('show-seas').isChecked(), 'The selected sea is not shown');
        await user.settle(() => button.click());
        await user.settle(() => user.get('show-land').check());
        const whole = await map.screenshot();
        await user.openPanel('panel-places');
        assert(!await user.get('show-margins').isChecked(), 'Shallow water and coasts would hide the rest of the 3D map');
        await user.settle(() => user.page.getByRole('button', { name: /^Vadum Persei/ }).click());
        assert(await user.get('show-margins').isChecked(), 'The selected shallows are not shown');
        await user.settle(() => user.page.getByRole('button', { name: /^Vadum Persei/ }).click());
        await user.checkMaps();
        await user.screenshot('margins');
        await user.openPanel('panel-places');
        await user.settle(() => user.get('show-margins').uncheck());
        await user.settle(() => user.get('cut-places').check());
        await user.settle(() => user.setNumber('place-height-number', 3));
        await map.scrollIntoViewIfNeeded();
        assert(!whole.equals(await map.screenshot()), 'The bodies are not cut open');
        await user.screenshot('places-cut');
        await user.openPanel('panel-places');
        await user.settle(() => user.get('cut-places').uncheck());
      },
      async 'shows ready-made maps and undoes everything'(user) {
        const { page } = user;
        const isOn = title => page.getByRole('switch', { name: title }).isChecked();
        const read = () => page.getByRole('switch').evaluateAll(switches => switches.map(({ checked }) => checked).join());
        const before = await read();
        await user.settle(() => page.getByRole('button', { name: 'Seas and Land' }).click());
        assert(await isOn('Seas and Continents') && !await isOn('Constellations'), 'The preset is not what the maps show');
        await user.settle(() => page.getByRole('button', { name: 'Night Sky' }).click());
        assert(await user.getCount() > 200 && !await isOn('Seas and Continents'), 'The other preset is not there');
        await user.settle(() => page.keyboard.press('Control+z'));
        assert(await isOn('Seas and Continents') && await page.getByRole('button', { name: 'Redo' }).isEnabled(), 'Not undone');
        await user.settle(() => page.getByRole('button', { name: 'Undo' }).click());
        assert(await read() === before, 'Not back at the beginning');
      },
      async 'finds settings, explains words, and switches a layer on with its controls'(user) {
        const { page } = user;
        await user.get('settings-search').fill('gas cl');
        assert(await page.locator('.preset:visible').count() === 1, 'The search does not find a preset');
        await user.get('settings-search').fill('voronoi');
        assert(await page.locator('.panel-title:visible').allInnerTexts().then(titles => titles.join() === 'Star Cells'), 'The search does not find the cells');
        await user.settle(() => page.getByRole('radio', { name: 'Slice' }).click());
        assert(await page.getByRole('switch', { name: 'Star Cells' }).isChecked(), 'A change does not switch the layer on');
        assert(await user.get('territory-height-slider').isVisible() && !await user.get('territory-gap-slider').isVisible(), 'Controls without an effect are there');
        await page.getByRole('radio', { name: 'One' }).hover();
        await user.get('tip').waitFor();
        assert(/Only the cell/.test(await user.get('tip').innerText()), 'The word is not explained');
        await user.settle(() => user.get('territory-view-map').click());
        await user.settle(() => page.getByRole('switch', { name: 'Star Cells' }).click());
        await user.get('settings-search').fill('');
        assert(await page.locator('.panel-title:visible').count() > 10, 'The settings do not come back');
      }
    }
  },
  cells: {
    options: { viewport: { width: 1440, height: 1000 } },
    steps: {
      async 'shows the space around stars and selects one'(user) {
        const map = user.get('map3D');
        await map.scrollIntoViewIfNeeded();
        const before = await map.screenshot();
        await user.openPanel('panel-territories');
        await user.settle(() => user.get('show-territories').check());
        await map.scrollIntoViewIfNeeded();
        assert(!before.equals(await map.screenshot()), 'No cells on the 3D map');
        await user.checkMaps();
        await user.screenshot('territories');
        await user.get('star-search-input').fill('procyon');
        await user.settle(() => user.page.keyboard.press('Enter'));
        const card = user.getCard();
        assert(/^Procyon A[\s\S]*Cell\s+\d+ cubic LY/.test(await card.innerText()), 'The card does not say what is selected');
        await user.settle(() => user.page.keyboard.press('Escape'));
        assert(!await card.isVisible(), 'Still selected');
      },
      async 'founds an empire and keeps it'(user) {
        await user.openPanel('panel-empires');
        await user.settle(() => user.get('new-empire').click());
        const read = () => user.page.evaluate(() => JSON.parse(localStorage.getItem('astrography-empires')).empires);
        // Clicks on the globe add stars now, whoever they belong to.
        const globe = user.get('sphereMap');
        await globe.scrollIntoViewIfNeeded();
        const { width, height } = await globe.boundingBox();
        await user.settle(() => globe.click({ position: { x: width * 0.5, y: height * 0.45 } }));
        assert((await read())[0].systems.length === 1, 'The click did not add a star');
        await user.openPanel('panel-empires');
        await user.page.getByRole('textbox', { name: 'Name', exact: true }).fill('Sirian League');
        // Every choice has to be saved, marked in the panel, and visible on the maps.
        const look = async () => { await globe.scrollIntoViewIfNeeded(); await user.page.mouse.move(1, 1); return globe.screenshot(); };
        const choose = async label => {
          const before = await look();
          const button = user.page.getByRole('button', { name: label, exact: true });
          await user.settle(() => button.click());
          assert(await button.getAttribute('aria-pressed') === 'true', `${label} is not marked as chosen`);
          assert(!before.equals(await look()), `${label} is not on the globe`);
        };
        await choose('Lyra');
        await choose('Corona Borealis');
        await choose('Stars');
        await choose('Both');
        const [{ name, emblem }] = await read();
        assert(name === 'Sirian League' && emblem.constellation === 'CrB' && emblem.style === 'both', `Not kept: ${name}, ${JSON.stringify(emblem)}`);
        await user.settle(() => user.page.locator('#empire-editor').getByRole('button', { name: 'Done' }).click());
        await user.checkMaps();
        await user.screenshot('empire');
        await user.openPanel('panel-empires');
        await user.settle(() => user.page.getByRole('button', { name: 'Delete Empire' }).click());
        assert((await read()).length === 0, 'The empire is still there');
        await user.settle(() => user.page.getByRole('button', { name: 'Undo' }).click());
        assert((await read())[0]?.name === 'Sirian League', 'The empire does not come back');
        await user.settle(() => user.page.getByRole('button', { name: 'Redo' }).click());
        await user.openPanel('panel-territories');
        await user.settle(() => user.get('show-territories').uncheck());
      },
      async 'finds a star and looks at the sky from there'(user) {
        await user.get('star-search-input').fill('gliese581');
        await user.page.keyboard.press('Enter');
        const card = user.getCard();
        await card.waitFor();
        assert((await card.innerText()).includes('Gliese 581'), 'Wrong star');
        await user.settle(() => card.getByRole('button', { name: 'View from Here' }).click());
        assert((await user.get('viewpoint-banner-text').innerText()).includes('Gliese 581'), 'Wrong viewpoint');
        await user.checkMaps();
        await user.settle(() => user.get('viewpoint-banner-reset').click());
        assert(!await user.get('viewpoint-banner').isVisible(), 'Still at the other star');
      }
    }
  },
  files: {
    options: { viewport: { width: 1440, height: 1000 } },
    steps: {
      async 'finds the way from star to star'(user) {
        const { page } = user;
        await user.get('star-search-input').fill('altair');
        await page.keyboard.press('Enter');
        const card = user.getCard();
        await user.settle(() => card.getByRole('button', { name: 'To Here' }).click());
        assert(await card.getByRole('button', { name: 'To Here' }).getAttribute('aria-pressed') === 'true', 'The card does not show the end of the route');
        assert(/^\d+\.\d LY$/.test(await user.get('panel-route-reading').innerText()), 'The route has no length');
        await user.openPanel('panel-route');
        const stops = user.get('route-stops').getByRole('button');
        const count = await stops.count();
        assert(count > 2 && /^Altair/.test(await stops.last().innerText()), 'The stops are not listed');
        await user.checkMaps();
        await user.screenshot('route');
        await user.settle(() => user.setNumber('route-jump-number', 5));
        await user.settle(() => user.get('route-stops').getByRole('button', { name: /^Allow/ }).click());
        assert(await stops.count() > 1, 'The jump it asks for is not enough');
        // What is only typed changes nothing.
        await user.get('route-to').fill('sir');
        await page.keyboard.press('Escape');
        assert(await user.getValue('route-to') === 'Altair', 'The name is gone');
        await user.get('route-to').fill('sirius');
        await user.settle(() => page.keyboard.press('Enter'));
        assert(await user.getValue('route-to') === 'Sirius A', 'The star was not chosen');
        await user.settle(() => page.getByRole('button', { name: 'Undo' }).click());
        assert(await user.getValue('route-to') === 'Altair', 'Not undone');
        await user.settle(() => page.getByRole('switch', { name: 'Route' }).click());
        assert(!await user.get('panel-route-reading').innerText(), 'The route is still there');
      },
      async 'opens a map from a file without losing the own one'(user) {
        const { page } = user;
        const readNames = () => page.evaluate(() => (JSON.parse(localStorage.getItem('astrography-empires')) ?? { empires: [] }).empires.map(({ name }) => name).join());
        const share = async item => {
          await user.get('history').getByRole('button', { name: 'Share' }).click();
          await user.get('history').getByRole('button', { name: item }).click();
        };
        await user.openPanel('panel-distance');
        await user.openPanel('panel-empires');
        await user.settle(() => user.get('new-empire').click());
        await user.settle(() => page.getByRole('textbox', { name: 'Name', exact: true }).fill('Theirs'));
        await user.settle(() => user.setNumber('max-distance-number', 15));
        const [download] = await Promise.all([page.waitForEvent('download'), share('Save File')]);
        const path = join(artifacts, `${user.label}-map.json`);
        await download.saveAs(path);

        await user.settle(() => page.getByRole('textbox', { name: 'Name', exact: true }).fill('Mine'));
        await user.settle(() => user.setNumber('max-distance-number', 20));
        await user.settle(() => page.locator('#history input[type="file"]').setInputFiles(path));
        await user.get('shared-banner').waitFor();
        assert(await user.getValue('max-distance-number') === '15' && await page.locator('#empire-list').innerText().then(text => text.includes('Theirs')), 'The map is not open');
        assert(await readNames() === 'Mine', 'The own empire is lost');
        await user.settle(() => page.getByRole('button', { name: 'Back to Mine' }).click());
        await page.waitForTimeout(500);
        assert(await user.getValue('max-distance-number') === '20' && !await user.get('shared-banner').isVisible() && await readNames() === 'Mine', 'The own map is not back');
        await user.settle(() => page.getByRole('button', { name: 'Delete Empire' }).click());
      },
      async 'remembers and resets the settings'(user) {
        const { page } = user;
        await user.get('enable-save-presets').check();
        await user.openPanel('panel-classes');
        await page.locator('[aria-controls="class-G-list"]').click();
        const before = await user.getCount();
        await user.settle(() => page.locator('#class-G-list .star-row input').first().uncheck());
        assert(await user.getCount() === before - 1, 'Hiding one star changes the count by one');
        await user.settle(() => user.setNumber('max-distance-number', 25));
        const count = await user.getCount();
        await user.reload();
        assert(await user.getCount() === count, 'Not the same stars after a reload');
        assert(await user.getValue('max-distance-slider') === '25', 'The distance is lost');
        await user.settle(() => user.get('reset-filters').click());
        assert(await user.getValue('max-distance-number') === '20', 'Not reset');
        assert(!await user.get('enable-connections').isChecked(), 'Connections are still on');
      },
      async 'exports files'(user) {
        const { page } = user;
        await user.openPanel('panel-connections');
        await user.settle(() => user.get('enable-connections').check());
        for (const [id, map, start, minSize] of EXPORTS) {
          if (!await user.get(id).isVisible()) await page.locator(`.map-viewport:has(#${map})`).getByRole('button', { name: 'Save' }).click();
          const [download] = await Promise.all([page.waitForEvent('download', { timeout: 120_000 }), user.get(id).click()]);
          const path = join(artifacts, download.suggestedFilename());
          await download.saveAs(path);
          const { size } = await stat(path);
          assert(size >= minSize, `${id}: only ${size} bytes`);
          assert((await readFile(path)).subarray(0, start.length).toString('latin1') === start, `${id}: wrong kind of file`);
        }
      }
    }
  },
  phone: {
    options: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
    steps: {
      async 'fits on the screen'(user) {
        await user.screenshot('start');
        const width = await user.page.evaluate(() => document.documentElement.scrollWidth);
        assert(width <= 390, `The page is ${width} pixels wide`);
        await user.checkMaps();
      },
      async 'opens the settings'(user) {
        await user.get('menu-toggle').tap();
        await user.openPanel('panel-density');
        await user.get('enable-density-filter').waitFor();
        await user.settle(() => user.get('enable-density-filter').tap());
        await user.screenshot('settings');
        await user.get('menu-toggle').tap();
        await user.checkMaps();
      }
    }
  }
};

/** Firefox cannot imitate a phone, but shows the page in the same width. */
function getOptions(browserName, options) {
  return browserName === 'firefox' ? { ...options, isMobile: undefined } : options;
}

async function runTarget(browser, browserName, target, url) {
  const { options, steps } = TESTS[target];
  const context = await browser.newContext({ ...getOptions(browserName, options), acceptDownloads: true });
  const page = await context.newPage();
  const errors = [];
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('pageerror', error => errors.push(error.message));
  page.on('crash', () => errors.push('The page crashed'));

  const label = `${browserName}-${target}`;
  const user = createUser(page, label);
  for (const [name, step] of Object.entries({ 'starts': () => user.open(url), ...steps })) {
    const start = Date.now();
    try {
      await step(user);
      assert(!errors.length, `Errors on the page:\n${errors.join('\n')}`);
    } catch (error) {
      await user.screenshot('failure').catch(() => {});
      throw new Error([`${label}, "${name}": ${error.message}`, ...errors].join('\n'), { cause: error });
    }
    console.log(`${label}: ${name} (${((Date.now() - start) / 1000).toFixed(1)} s)`);
  }
  const measures = await page.evaluate(() => globalThis.__astrographyPerformance);
  await writeFile(join(artifacts, `${label}-performance.json`), `${JSON.stringify(measures, null, 2)}\n`);
  await context.close();
}

await mkdir(artifacts, { recursive: true });
const server = process.env.ASTROGRAPHY_URL ? { url: process.env.ASTROGRAPHY_URL, close() {} } : await startServer();
try {
  for (const browserName of browserNames) {
    assert(playwright[browserName]?.launch, `Unknown browser: ${browserName}`);
    const browser = await playwright[browserName].launch({
      headless: process.env.ASTROGRAPHY_HEADED !== '1',
      ...(browserName === 'firefox' && { firefoxUserPrefs: { 'webgl.force-enabled': true } })
    });
    try {
      for (const target of targets.length ? targets : Object.keys(TESTS)) await runTarget(browser, browserName, target, server.url);
    } finally {
      await browser.close();
    }
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  server.close();
}
