/**
 * @file Names that are written on the skin of bodies in the 3D map, like those on a globe: they bend with it,
 * turn with it and are hidden by what lies in front.
 *
 * They are part of the background: other text does not make room for them, so they look for spots without any.
 *
 * Each name can stand on several sides of its body. It stays where it is as long as it can be read there. When
 * it turns away it fades out, and appears on the side that faces the viewer then.
 */
import { ROW_HEIGHT, getPathPoint } from './surfacePaths.js';

const FADE_MS = 250;
/** Milliseconds per frame for finding out where names can stand. */
const SEARCH_BUDGET = 14;
/** While the map moves, names that cannot be seen look for a spot only in one of so many frames. */
const SEARCH_FRAMES = 3;
/** Small letters are only used where large ones could not be read well. */
const SMALL_QUALITY = 0.7;
/** The same for names beside a body. They move onto it as soon as they can be read this well there. */
const BESIDE_QUALITY = 0.5;
const MOVE_ONTO = 0.6;
/** So much better a new spot has to be for a name to move there. */
const BETTER = 0.12;
/** How well a name can be read, from 0 to 1, for it to stay and to appear. */
const STAY = 0.22;
const APPEAR = 0.4;
/** Pixels that names keep apart, to stay and to appear. */
const GAPS = Object.freeze({ stay: -3, appear: 7 });
/** Points along a name at which it is checked whether they can be seen. */
const CHECKS = Object.freeze([-0.95, -0.5, 0, 0.5, 0.95]);
/** Pixels of the whole map below which letters become larger, so they can be read on phones. */
const NORMAL_MAP_SIZE = 600;
const MAX_ENLARGING = 1.6;
/** While the viewer zooms in, letters grow only with this power of the zoom. */
const GROWTH = 0.45;
/** Each star that lies on a name counts as much as this loss of readability. Smaller ones do not matter. */
const STAR_COST = 0.08;
const MIN_STAR_RADIUS = 3;
/** The same for a name that lies completely under other text. */
const TEXT_COST = 0.6;
/** Light-years by which a skin has to lie in front of letters to hide them. They are flat and the skin is not. */
const SKIN_REACH = 1;
const UP = Object.freeze([0, 1, 0]);

const subtract = (a, { x, y, z }) => [a[0] - x, a[1] - y, a[2] - z];

function smoothstep(from, to, value) {
  const share = Math.max(0, Math.min(1, (value - from) / (to - from)));
  return share * share * (3 - 2 * share);
}

const overlaps = (box, others, gap) => others.some(other => (
  box.x - gap < other.x + other.width && other.x - gap < box.x + box.width &&
  box.y - gap < other.y + other.height && other.y - gap < box.y + box.height
));

/**
 * Labels are { text, size, color, alpha, key, rank } with
 * - `rows`: ways to break the name into rows, such as [['Altair Strait'], ['Altair', 'Strait']]
 * - `sizes`: heights of the letters in light-years, best first
 * - `origin`: the viewpoint, seen from the Sun
 * - `skin`, `own` and `canOverflow`: where it stands, see Skin.findLines(), and `accepts(point)` for what is shown
 * - `canStandBeside`: whether the name may stand below or above the body when there is no room on it
 * - or `flat`: points on a level face to choose from, best first, `flatRows` to write there, and
 *   `isOn(point)`: whether something belongs to the place
 * - `isInside`: whether it stands inside of another body and is read through it
 * - `isHidden(point, viewer, isBeside)`: whether a point is behind something, for names beside a body other than this one
 */
export class SurfaceText {
  constructor(layoutText) {
    this.layoutText = layoutText;
    this.labels = [];
    /** Spots at which each label can stand, and labels for which they are still looked for. */
    this.spots = new Map();
    this.searches = [];
    /** What is shown for each label by its key, as { label, spot, alpha, isWanted }. */
    this.shown = [];
    /** Places on screen that names have taken. */
    this.boxes = [];
    this.lastUpdate = 0;
    this.frame = 0;
    this.lastChange = 0;
  }

  setLabels(labels) {
    this.labels = [...labels].sort((left, right) => left.rank - right.rank);
    this.isStale = true;
  }

  /**
   * Looks for spots where labels can stand until the deadline, and goes on the next time.
   * @returns {boolean} Whether something was found.
   */
  search(deadline) {
    let hasFound = false;
    while (this.searches.length && performance.now() < deadline) {
      const [{ label, steps }] = this.searches;
      const { done, value } = steps.next();
      if (!done) continue;
      this.spots.set(label, [...(this.spots.get(label) ?? []), ...value]);
      this.searches.shift();
      hasFound = true;
    }
    return hasFound;
  }

  /** @param {boolean} isSmall - Whether to look for spots for small letters, or for the largest for which there is room. */
  * findSpots(label, enlarging, isSmall) {
    const getLayouts = rows => rows.map(text => this.layoutText({ ...label, text }));
    const name = isSmall ? 'small' : 'large';
    if (label.flat) {
      const layouts = getLayouts(label.flatRows ?? label.rows[0]);
      return label.flat.map((point, index) => ({
        id: `flat ${name} ${index}`,
        isFlat: true,
        size: label.sizes.at(isSmall ? -1 : 0) * enlarging,
        layouts,
        point,
        quality: (isSmall ? SMALL_QUALITY : 1) * (1 - 0.04 * index)
      }));
    }
    const sizes = isSmall ? label.sizes.slice(-1) : label.sizes;
    const { size, choice, lines } = yield* label.skin.findLines({
      key: `${label.key}|${enlarging}|${name}`,
      own: label.own,
      canOverflow: label.canOverflow,
      choices: label.rows.map(rows => getLayouts(rows).map(({ width }) => width / label.size)),
      sizes: sizes.map(height => height * enlarging)
    });
    const layouts = getLayouts(label.rows[choice]);
    const beside = isSmall && label.canStandBeside && label.accepts(label.skin.getReach(UP).center)
      ? [['below', -1], ['above', 1]].map(([id, side]) => (
        { id, isBeside: true, skin: label.skin, side, size, layouts: getLayouts(label.rows[0]), quality: BESIDE_QUALITY - 0.01 * side }
      ))
      : [];
    return lines
      .map(({ rows, bend }, index) => ({
        id: `${name} ${index}`, rows, size, layouts, quality: (isSmall ? SMALL_QUALITY : 1) * (0.8 + 0.2 * bend)
      }))
      .filter(({ rows }) => rows.every(path => path.every(({ point }) => label.accepts(point))))
      .concat(beside);
  }

  /**
   * The plane on which a name stands that does not follow a skin, as { point, right, up, normal }. After a change
   * of the settings a name can fade out at a spot that its new label does not have any more.
   */
  getPlane(label, spot) {
    const { sideways, forward, upward, right, viewer } = this.view;
    if (spot.isFlat) return { point: spot.point, right: sideways, up: forward, normal: UP };
    // Below or above the body as the viewer sees it.
    const { center, reach } = spot.skin.getReach(upward.map(value => value * spot.side));
    const point = center.map((value, axis) => value + upward[axis] * spot.side * (reach + spot.size));
    const away = subtract(point, label.origin);
    const normal = [viewer.x - away[0], viewer.y - away[1], viewer.z - away[2]];
    const length = Math.hypot(...normal);
    return { point, right, up: upward, normal: normal.map(value => value / length) };
  }

  /** The way along each row of a name, as functions from a distance from its middle to { point, right, up, normal }. */
  getRows(label, spot) {
    const { shrinking } = this.view;
    const plane = spot.rows ? null : this.getPlane(label, spot);
    return spot.layouts.map((_, row) => {
      const drop = ((spot.layouts.length - 1) / 2 - row) * ROW_HEIGHT * spot.size;
      const move = (place, distance, direction) => ({
        ...place, point: place.point.map((value, axis) => value + direction[axis] * distance)
      });
      if (plane) return at => move(move(plane, at, plane.right), drop * shrinking, plane.up);
      return at => {
        const place = getPathPoint(spot.rows[row], at);
        // Rows of smaller letters move together.
        return move(place, drop * (shrinking - 1), place.up);
      };
    });
  }

  /** Points of a name from left to right for each row, at shares of its length from the middle. */
  getPoints(label, spot, shares) {
    return this.getRows(label, spot).flatMap((getPoint, row) => {
      const half = spot.layouts[row].width / label.size * spot.size * this.view.shrinking / 2;
      return shares.map(share => getPoint(share * half));
    });
  }

  /** Whether the middle of a name looks away from the viewer. Most spots do, and this is quick to find out. */
  isTurnedAway({ rows }, { origin }) {
    if (!rows) return false;
    const { viewer } = this.view;
    const { point: [x, y, z], normal } = rows[0][rows[0].length >> 1];
    return (viewer.x + origin.x - x) * normal[0] + (viewer.y + origin.y - y) * normal[1] + (viewer.z + origin.z - z) * normal[2] <= 0;
  }

  /** How well a name could be read at a spot from 0 to 1, if nothing is in front of it. */
  getReadability(label, spot) {
    if (this.isTurnedAway(spot, label)) return 0;
    const { viewer, project, width, height } = this.view;
    const points = this.getPoints(label, spot, CHECKS);
    const middle = subtract(points[2].point, label.origin);
    const { right } = points[2];
    const [from, to] = [{}, {}];
    if (!project(...middle, from) || from.x < 0 || from.y < 0 || from.x > width || from.y > height) return 0;
    if (!project(...middle.map((value, axis) => value + right[axis] * 0.5), to)) return 0;
    const isLevel = smoothstep(0.75, 1, (to.x - from.x) / (Math.hypot(to.x - from.x, to.y - from.y) || 1));
    if (!isLevel) return 0;
    let sum = 0;
    let weakest = 1;
    for (const { point, normal } of points) {
      const place = subtract(point, label.origin);
      const away = [viewer.x - place[0], viewer.y - place[1], viewer.z - place[2]];
      const facing = (away[0] * normal[0] + away[1] * normal[1] + away[2] * normal[2]) / Math.hypot(...away);
      const strength = smoothstep(0.14, 0.5, facing);
      if (!strength) return 0;
      sum += strength;
      weakest = Math.min(weakest, strength);
    }
    // On a level face it depends on the direction of the view whether a name fits onto its place.
    const fit = spot.isFlat ? points.filter(({ point }) => label.isOn(point)).length / points.length : 1;
    // Half a name helps nobody.
    return sum / points.length * smoothstep(0, 0.1, weakest) * isLevel * fit ** 2 * spot.quality;
  }

  /** Whether something is in front of a part of a name. */
  isCovered(label, spot) {
    const { viewer } = this.view;
    return this.getPoints(label, spot, CHECKS).some(({ point, normal }) => {
      const [x, y, z] = subtract(point, label.origin);
      return label.isHidden({ x: x + normal[0], y: y + normal[1], z: z + normal[2] }, viewer, spot.isBeside);
    });
  }

  /** The best spot that is better than `limit`, as { spot, boxes, score }, or null. */
  findBest(label, spots, limit, isFree) {
    let best = null;
    const ranked = spots
      .map(spot => ({ spot, score: this.getReadability(label, spot) }))
      .filter(({ score }) => score > limit)
      .sort((left, right) => right.score - left.score);
    for (const { spot, score } of ranked) {
      // Stars and text only make it worse, so none of the others can win.
      if (best && score <= best.score) break;
      const boxes = this.getBoxes(label, spot);
      if (!isFree(boxes, GAPS.appear) || this.isCovered(label, spot)) continue;
      const value = score - this.getClutter(boxes);
      if (!best || value > best.score) best = { spot, boxes, score: value };
    }
    return best;
  }

  /** How much stars and other text disturb a name that would stand in some boxes. */
  getClutter(boxes) {
    const { texts = [] } = this.view;
    const stars = this.stars.filter(({ x, y }) => boxes.some(box => (
      x > box.x && y > box.y && x < box.x + box.width && y < box.y + box.height
    ))).length;
    return STAR_COST * stars + TEXT_COST * boxes.filter(box => overlaps(box, texts, 0)).length / boxes.length;
  }

  /** The place that a name takes on screen, as a row of boxes. */
  getBoxes(label, spot) {
    const { project, shrinking } = this.view;
    const point = {};
    return this.getPoints(label, spot, [-1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1]).flatMap(({ point: place }) => {
      if (!project(...subtract(place, label.origin), point)) return [];
      const half = 0.55 * spot.size * shrinking * point.scale;
      return [{ x: point.x - 1.4 * half, y: point.y - half, width: 2.8 * half, height: 2 * half }];
    });
  }

  /**
   * Takes the view of SpaceLayout.update(), and `texts`: boxes { x, y, width, height } of other text.
   * @returns {{ hasChanged: boolean, isBusy: boolean }} Whether to draw the names again, and whether to call again soon.
   */
  update(view) {
    const { now, zoom, reserved = [], budget = SEARCH_BUDGET } = view;
    const enlarging = Number(Math.max(1, Math.min(MAX_ENLARGING, (NORMAL_MAP_SIZE / view.mapSize) ** 0.6)).toFixed(1));
    const wasStale = this.isStale;
    if (wasStale || enlarging !== this.enlarging) {
      this.enlarging = enlarging;
      this.spots = new Map();
      // Where there is no room for large letters, small ones are better than none.
      this.searches = [false, true].flatMap(isSmall => (
        this.labels.map(label => ({ label, steps: this.findSpots(label, enlarging, isSmall) }))
      ));
    }
    const hasFound = this.search(performance.now() + budget);
    this.hasFound = hasFound;
    this.frame += 1;
    if (wasStale || hasFound || view.viewKey !== this.lastViewKey) this.lastChange = this.frame;
    // Every name gets its turn once more after the map has come to rest.
    const isNew = this.frame - this.lastChange < SEARCH_FRAMES;
    if (isNew) {
      this.isStale = false;
      this.lastViewKey = view.viewKey;
      this.view = { ...view, ...getDirections(view.camera), shrinking: Math.min(1, zoom ** (GROWTH - 1)) };
      this.boxes = [];
      /** Where the larger stars are on screen. */
      this.stars = (view.discs ?? []).map(({ x, y, z, radius }) => {
        const point = {};
        return view.project(x, y, z, point) && view.getRadius(radius) > MIN_STAR_RADIUS ? point : null;
      }).filter(Boolean);
      this.labels.forEach((label, index) => {
        const isItsTurn = wasStale || hasFound || budget === Infinity || (this.frame + index) % SEARCH_FRAMES === 0;
        this.placeLabel(label, reserved, isItsTurn);
      });
      const keys = new Set(this.labels.map(({ key }) => key));
      this.shown = this.shown.filter(({ label }) => keys.has(label.key));
    }
    const change = Math.min(1, Math.max(0, now - this.lastUpdate) / FADE_MS);
    this.lastUpdate = now;
    let isBusy = false;
    this.shown.forEach(entry => {
      const strength = entry.isWanted ? 1 : 0;
      if (entry.alpha === strength) return;
      entry.alpha = strength ? Math.min(1, entry.alpha + change) : Math.max(0, entry.alpha - change);
      isBusy ||= entry.alpha !== strength;
      this.hasFaded = true;
    });
    this.shown = this.shown.filter(({ alpha, isWanted }) => alpha > 0 || isWanted);
    const hasChanged = isNew || isBusy || Boolean(this.hasFaded);
    this.hasFaded = false;
    return { hasChanged, isBusy: isBusy || this.searches.length > 0 || this.frame - this.lastChange < SEARCH_FRAMES - 1 };
  }

  /** @param {boolean} isItsTurn - Whether to look for a new spot if the name has none. */
  placeLabel(label, reserved, isItsTurn) {
    const known = this.shown.filter(entry => entry.label.key === label.key);
    const spots = this.spots.get(label);
    // As long as nothing is known about its new spots, a name stays where it was.
    if (!spots) {
      known.forEach(entry => { entry.label = label; });
      return;
    }
    const current = known.find(({ isWanted }) => isWanted);
    const taken = [...reserved, ...this.boxes];
    const isFree = (boxes, gap) => boxes.length > 0 && !boxes.some(box => overlaps(box, taken, gap));
    known.forEach(entry => Object.assign(entry, { label, isWanted: false, spot: spots.find(({ id }) => id === entry.spot.id) ?? entry.spot }));
    let chosen = null;
    let boxes = [];
    let score = -Infinity;
    if (current && spots.includes(current.spot)) {
      const readability = this.getReadability(label, current.spot);
      boxes = this.getBoxes(label, current.spot);
      if (readability > STAY && isFree(boxes, GAPS.stay) && !this.isCovered(label, current.spot)) {
        chosen = current.spot;
        score = readability - this.getClutter(boxes);
      }
    }
    const isBeside = chosen?.isBeside;
    // As long as spots are still being found, a better one may turn up. Names beside a body move onto it.
    if (isItsTurn && (!chosen || isBeside || this.hasFound)) {
      const better = this.findBest(label, isBeside ? spots.filter(spot => !spot.isBeside) : spots, isBeside ? MOVE_ONTO : APPEAR, isFree);
      if (better && (isBeside || better.score > score + BETTER)) {
        chosen = better.spot;
        ({ boxes } = better);
      }
    }
    if (!chosen) return;
    const entry = known.find(({ spot }) => spot === chosen);
    if (entry) entry.isWanted = true;
    else this.shown.push({ label, spot: chosen, alpha: 0, isWanted: true });
    this.boxes.push(...boxes);
  }

  /** All letters as { point, right, up, box, cell, color, alpha, halo }, in light-years from the viewpoint. */
  getLetters() {
    return this.shown.flatMap(({ label, spot, alpha }) => {
      const scale = spot.size * this.view.shrinking / label.size;
      const rows = this.getRows(label, spot);
      return spot.layouts.flatMap((layout, row) => layout.getQuads().map(quad => {
        const { point, right, up } = rows[row]((quad.x + quad.width / 2 - layout.width / 2) * scale);
        return {
          point: subtract(point, label.origin),
          right,
          up,
          box: [-quad.width / 2 * scale, quad.y * scale, quad.width * scale, quad.height * scale],
          cell: quad.cell,
          color: label.color,
          halo: label.halo ?? 1,
          // What is inside of a body can be read through it.
          reach: label.isInside ? 100 : SKIN_REACH,
          alpha: alpha * quad.alpha * (label.alpha ?? 1) * label.source.opacity
        };
      }));
    });
  }

  /** Finds all spots and ends all fades, for a picture of the map. */
  finish() {
    if (this.view) this.update({ ...this.view, budget: Infinity });
    this.shown = this.shown.filter(({ isWanted }) => isWanted);
    this.shown.forEach(entry => { entry.alpha = 1; });
  }
}

/** Directions for the viewer: `right` and `upward` on the screen, `sideways` and `forward` along a level face. */
function getDirections({ matrixWorld: { elements } }) {
  const right = [elements[0], elements[1], elements[2]];
  const length = Math.hypot(right[0], right[2]) || 1;
  const sideways = [right[0] / length, 0, right[2] / length];
  return { right, upward: [elements[4], elements[5], elements[6]], sideways, forward: [sideways[2], 0, -sideways[0]] };
}
