/**
 * @file Names of areas, such as seas and continents, on all maps. They are written across what one sees of the
 * area and lie on it: on the ground of the sky maps, and in the 3D map on the skin of bodies, with which they
 * bend and turn.
 *
 * The view is looked at in coarse fields to see which area is where. A name stays where it is as long as it
 * still runs across its area. When it does not any more, it fades out and a new one fades in at the right place.
 * This only depends on the view, not on whether the map moves, so nothing is left to change when the map stops.
 */
import { ROW_HEIGHT, findAreaLine, findCircle, findPatches } from './areaLines.js';

const FADE_MS = 280;
/** Milliseconds between two looks at the view while the map moves. */
const LOOK_MS = 90;
/** Pixels of a field, and about how many of them there are next to each other. */
const FIELD_SIZES = Object.freeze([5, 12]);
const FIELD_COUNT = 150;
/** A name is written anew when it fits its area less than this, compared with how well it did at first. */
const MIN_FIT = 0.4;
/** Share of a name that has to lie on its patch. */
const MIN_INSIDE = 0.7;
/** Points along a name at which it is checked whether it still lies on its area. */
const CHECKS = 7;
/** Further patches of an area get a name if they have at least this share of the largest one. */
const MIN_PATCH_SHARE = 0.15;
/** Fields that a patch needs at least. */
const MIN_PATCH = 8;
/** Share of what is seen of a body from which its open part is the better place for its name. */
const OPEN_SHARE = 0.3;
/** Largest difference in distance between neighboring fields of one surface, in units of what is looked at. */
const MAX_STEP = 3;
/** Steepest slope of a surface, away from the viewer, on which names are written. */
const MAX_SLOPE = 1.9;
/** The face of a cut is a better place for names than the surfaces behind it. */
const FACE_VALUE = 4;
/** Scale of the text layouts from which the lengths of names are taken. */
const LAYOUT_SIZE = 20;
/** Letters of a row that is shorter than its text come this much closer at most. */
const MIN_SPACING = 0.92;
/** Letters are fainter the larger they are, so large names stay in the background: sizes in pixels and strengths. */
const FADING = Object.freeze({ from: 12, to: 34, strengths: Object.freeze([0.88, 0.6]) });
/** Rounds in which small dents of the surface below a name are evened out. */
const SMOOTHING = 8;
/** Points along each side of the net under an emblem, and how often it is smoothed. */
const NET_SIZE = 9;
const NET_SMOOTHING = 3;
/** Largest size of an emblem in heights of a letter, its distance from the name as a share of that, smaller sizes, and places along the name. */
const EMBLEM_SIZE = 3.6;
const EMBLEM_GAP = 0.45;
/** Radius in pixels of emblems without a name, for areas that are too small for one. */
const LONE_EMBLEM = Object.freeze({ from: 11, to: 26 });
/** On ground that bends more than this (as a cosine) emblems only stand if there is no better place. */
const FLAT_GROUND = 0.8;
/** So many of these other places are tried. */
const MORE_PLACES = 6;
/** Names are written anew when zooming makes them this much smaller or larger than text of their kind should be. */
const KEPT_SIZES = Object.freeze([0.7, 1.4]);
/** When this much more of an area can be seen, there may be room for what had to be left out. */
const MORE_ROOM = 1.5;
const EMBLEM_SHARES = Object.freeze([1, 0.8, 0.64, 0.5]);
const EMBLEM_PLACES = Object.freeze([0.5, 0.38, 0.62, 0.26, 0.74]);
/** Points of an emblem that have to lie in its area. */
const RIM = Object.freeze(Array.from({ length: 16 }, (_, index) => [Math.cos(index * Math.PI / 8), Math.sin(index * Math.PI / 8)]));

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const add = (a, b, share) => [a[0] + b[0] * share, a[1] + b[1] * share, a[2] + b[2] * share];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const getLength = a => Math.sqrt(dot(a, a));
const normalize = a => {
  const length = getLength(a) || 1;
  return [a[0] / length, a[1] / length, a[2] / length];
};
const mix = (a, b, share) => add(a, add(b, a, -1), share);
const clamp = (value, from, to) => Math.max(from, Math.min(to, value));

/**
 * Areas are { key, frame, numbers, openNumbers, rows, minSize, maxSize, maxSpread, font, color, alpha } with
 * - `numbers`: Set of the numbers that belong to it. Areas that lie inside of others have some of the same.
 * - `openNumbers`: the part of it that has no other name. It is named there. If there is no room, it is named
 *   across all of it, but only after its parts have their names.
 * - `rows`: ways to break the name into rows, such as [['Altair Strait'], ['Altair', 'Strait']]
 * - `frame`: changes when everything lies elsewhere. No name stays where it was then.
 * - `smoothing`: how smoothly it goes over edges of the surface, if that differs from the usual
 * - `isStrong`: whether large letters are as strong as small ones
 * - `emblemRows`: how many rows are left free above the name for an emblem, 0 if there is none
 * - `isRepeated`: whether other patches of it get a name too
 * - `isInside`: whether it is seen through everything in front of it. It always has a name.
 * Those that come first choose their place first.
 */
export class AreaText {
  constructor(layoutText) {
    this.layoutText = layoutText;
    this.areas = [];
    this.createCast = null;
    /** Names on the map: { area, alpha, isWanted, letters, path, size, area share … }. */
    this.names = [];
    this.lastUpdate = 0;
    this.lastLook = -Infinity;
  }

  /**
   * @param {Object[]} areas
   * @param {Function} createCast - (camera, width, height, area) → function (x, y, out, isExact) that writes the
   * `number` of the area under a point of the screen, its place `point` and the direction `normal` in which the
   * surface looks there into `out`. The number is 0 if there is none. `distance` and `layer` tell surfaces apart that
   * only lie next to each other on the screen. `isBack` marks a surface that looks away from the viewer. With an
   * area it only looks for that one.
   */
  setAreas(areas, createCast) {
    this.areas = areas;
    this.createCast = createCast;
    this.isStale = true;
  }

  /**
   * Takes the view of SkyText.update() and SpaceText.update().
   * @returns {{ hasChanged: boolean, isBusy: boolean }} Whether to draw the names again, and whether to call again soon.
   */
  update(view) {
    const { now } = view;
    if (view.viewKey !== this.lastViewKey) this.mustLook = true;
    this.lastViewKey = view.viewKey;
    let hasChanged = false;
    if (this.isStale || (this.mustLook && now - this.lastLook >= LOOK_MS)) {
      this.arrange(view);
      this.lastLook = now;
      this.isStale = false;
      this.mustLook = false;
      hasChanged = true;
    }
    const change = clamp((now - this.lastUpdate) / FADE_MS, 0, 1);
    this.lastUpdate = now;
    let isFading = false;
    this.names.forEach(name => {
      const target = name.isWanted ? 1 : 0;
      if (name.alpha === target) return;
      name.alpha = target ? Math.min(1, name.alpha + change) : Math.max(0, name.alpha - change);
      isFading ||= name.alpha !== target;
      hasChanged = true;
    });
    this.names = this.names.filter(({ alpha, isWanted }) => alpha > 0 || isWanted);
    return { hasChanged, isBusy: isFading || Boolean(this.mustLook) };
  }

  /** Looks at the view and decides which names stay and where new ones are written. */
  arrange(view) {
    const { width, height, camera, reserved = [] } = view;
    this.names.forEach(name => { name.isWanted = false; });
    if (!this.areas.length || !width || !height) return;
    const fieldSize = clamp(width / FIELD_COUNT, ...FIELD_SIZES);
    const grid = { columns: Math.floor(width / fieldSize), rows: Math.floor(height / fieldSize), fieldSize };
    const taken = new Uint8Array(grid.columns * grid.rows);
    const markBox = (left, top, right, bottom) => {
      for (let row = Math.max(0, Math.floor(top / fieldSize)); row <= Math.min(grid.rows - 1, Math.floor(bottom / fieldSize)); row += 1) {
        const [from, to] = [Math.max(0, Math.floor(left / fieldSize)), Math.min(grid.columns - 1, Math.floor(right / fieldSize))];
        if (from <= to) taken.fill(1, row * grid.columns + from, row * grid.columns + to + 1);
      }
    };
    reserved.forEach(box => markBox(box.x, box.y, box.x + box.width, box.y + box.height));

    const cast = this.createCast(camera, width, height);
    const seen = this.look(cast, grid, view);
    const markName = (name, area) => {
      Object.assign(name, { isWanted: true, area });
      const reach = 0.52 * name.shownSize * name.rowCount;
      this.getScreenPoints(name, view, name.path.length).forEach(({ x, y }) => markBox(x - reach, y - reach, x + reach, y + reach));
    };

    const targets = this.areas.map(area => {
      const own = area.isInside ? this.createCast(camera, width, height, area) : cast;
      const picture = area.isInside ? this.look(own, grid, view) : seen;
      const find = numbers => this.getPatches(numbers, picture, grid).slice(0, area.isRepeated ? Infinity : 1);
      return { area, own, patches: find(area.openNumbers ?? area.numbers), all: area.openNumbers ? find(area.numbers) : [] };
    });
    // Names that still fit stay where they are, and all others go around them. Otherwise one name that moves
    // would drive away the next.
    targets.forEach(target => {
      const { area, own, patches, all } = target;
      const keep = patch => {
        const name = this.keepName(area, patch, taken, grid, view, own);
        if (name) markName(name, area);
        return Boolean(name);
      };
      target.empty = patches.filter(patch => !keep(patch));
      // The open part of a body may have become large enough for its name.
      const hasOpened = patches.length && all.length && patches[0].length > OPEN_SHARE * all[0].length;
      if (area.openNumbers && target.empty.length === patches.length && !hasOpened && all.some(keep)) target.isDone = true;
    });
    const write = (area, patch, own) => {
      // Where other names already stand, the largest rest of the patch is used.
      const [rest] = findPatches(patch.filter(field => !taken[field]), grid);
      const name = rest?.length >= MIN_PATCH ? this.writeName(area, rest, grid, view, own) : null;
      if (name) markName(name, area);
      return Boolean(name);
    };
    const late = targets.filter(({ area, own, patches, empty, isDone }) => {
      const written = isDone ? [] : empty.filter(patch => write(area, patch, own));
      return area.openNumbers && !isDone && empty.length === patches.length && !written.length;
    });
    // Bodies whose open part is too small are named across all of it, after everything else has its name.
    late.forEach(({ area, own, all }) => all.forEach(patch => write(area, patch, own)));
  }

  /**
   * What lies in all fields: `numbers` of areas, `layers` and `distances`. Surfaces that are seen at a very flat
   * angle have the number 0, because names on them would be squeezed.
   */
  look(cast, { columns, rows, fieldSize }, { project, isFlat }) {
    const out = {};
    const count = columns * rows;
    const seen = { numbers: new Uint16Array(count), layers: new Uint8Array(count), distances: new Float32Array(count), maxStep: MAX_STEP * (cast.unit ?? 1) };
    for (let index = 0; index < count; index += 1) {
      cast((index % columns + 0.5) * fieldSize, (Math.floor(index / columns) + 0.5) * fieldSize, out, false);
      seen.numbers[index] = out.number;
      seen.layers[index] = out.layer;
      seen.distances[index] = out.distance;
    }
    if (isFlat || !project(0, 0, 0, out)) return seen;
    const { numbers, layers, distances, maxStep } = seen;
    const unitsPerField = fieldSize / out.scale;
    const isSame = (field, other) => numbers[other] && layers[field] === layers[other] && Math.abs(distances[field] - distances[other]) < 2 * maxStep;
    /** How much the distance changes from one field to the next, averaged over a few of them. */
    const getSlope = (field, step, across) => {
      let [sum, weight] = [0, 0];
      [-across, 0, across].forEach(shift => {
        const [before, after] = [field + shift - 2 * step, field + shift + 2 * step];
        if (!isSame(field, before) || !isSame(field, after)) return;
        sum += (distances[after] - distances[before]) / 4;
        weight += 1;
      });
      return weight ? sum / weight / unitsPerField : 0;
    };
    const steep = [];
    for (let row = 3; row < rows - 3; row += 1) {
      for (let column = 3; column < columns - 3; column += 1) {
        const field = row * columns + column;
        if (numbers[field] && !layers[field] && Math.hypot(getSlope(field, 1, columns), getSlope(field, columns, 1)) > MAX_SLOPE) steep.push(field);
      }
    }
    steep.forEach(field => { numbers[field] = 0; });
    return seen;
  }

  /** Connected parts of what is seen of some areas, the best place for a name first. */
  getPatches(numbers, { numbers: seen, layers, distances, maxStep }, grid) {
    const fields = [];
    for (let field = 0; field < seen.length; field += 1) if (seen[field] && numbers.has(seen[field])) fields.push(field);
    const areJoined = (field, next) => layers[field] === layers[next] && Math.abs(distances[field] - distances[next]) < maxStep;
    const getSize = patch => patch.length * (layers[patch[0]] ? FACE_VALUE : 1);
    const patches = findPatches(fields, grid, areJoined)
      .filter(({ length }) => length >= MIN_PATCH)
      .sort((left, right) => getSize(right) - getSize(left));
    return patches.filter(patch => layers[patch[0]] === layers[patches[0][0]] && patch.length >= MIN_PATCH_SHARE * patches[0].length);
  }

  /** The name that already stands on a patch, if it still runs across it and no other name is in its way. */
  keepName(area, patch, taken, grid, view, cast) {
    const fields = new Set(patch);
    const { columns, fieldSize } = grid;
    const sum = patch.reduce(([x, y], field) => [x + field % columns, y + Math.floor(field / columns)], [0, 0]);
    const middle = sum.map(value => (value / patch.length + 0.5) * fieldSize);
    const extent = Math.sqrt(patch.length) * fieldSize;
    let best = null;
    this.names.filter(name => name.area.key === area.key && name.area.frame === area.frame && !name.isWanted).forEach(name => {
      const points = this.getScreenPoints(name, view);
      if (points.length < CHECKS) return;
      const scale = this.getScale(name, view) / name.scale;
      const size = name.shownSize * scale;
      if (size < KEPT_SIZES[0] * Math.min(area.minSize, name.shownSize) || size > KEPT_SIZES[1] * Math.max(area.maxSize, name.shownSize)) return;
      if (!name.isWhole && patch.length * fieldSize ** 2 > MORE_ROOM * name.room) return;
      const isInside = ({ x, y }) => {
        const field = Math.floor(y / fieldSize) * columns + Math.floor(x / fieldSize);
        return x >= 0 && x < columns * fieldSize && fields.has(field) && !taken[field];
      };
      const inside = points.filter(isInside).length / CHECKS;
      // It may stand on another patch of the area.
      if (inside < MIN_INSIDE) return;
      // Its emblem has to lie there as well, and not behind another part of the area.
      if (name.emblem && !this.isEmblemSeen(name.emblem, view, cast, ({ x, y }) => fields.has(Math.floor(y / fieldSize) * columns + Math.floor(x / fieldSize)))) return;
      if (!name.known) Object.assign(name, { known: true, ...this.describe(points, middle, extent) });
      const { offset, length, angle } = this.describe(points, middle, extent);
      const turned = Math.cos(angle - name.angle);
      const facing = points.reduce((total, { facing: value }) => total + value, 0) / CHECKS;
      const shift = Math.hypot(offset[0] - name.offset[0], offset[1] - name.offset[1]);
      const growth = Math.min(length / name.length, name.length / length);
      const fit = inside ** 2 * clamp(1 - shift, 0, 1) * Math.sqrt(growth) * clamp(3 * turned - 1.5, 0, 1) * clamp(facing / name.facing, 0, 1);
      if (fit >= MIN_FIT && (!best || fit > best.fit)) best = { name, fit };
    });
    return best?.name ?? null;
  }

  /** Where a name stands on its patch: how far from the middle and how long, both compared with its extent, and its direction. */
  describe(points, [x, y], extent) {
    const [first, center, last] = [points[0], points[CHECKS >> 1], points.at(-1)];
    return {
      offset: [(center.x - x) / extent, (center.y - y) / extent],
      length: Math.max(1e-3, Math.hypot(last.x - first.x, last.y - first.y) / extent),
      angle: Math.atan2(last.y - first.y, last.x - first.x),
      facing: Math.max(0.1, points.reduce((total, { facing }) => total + facing, 0) / CHECKS)
    };
  }

  /** Points along a name on the screen, as { x, y, facing }. Those that cannot be seen are left out. */
  getScreenPoints({ path }, { project, viewer, isFlat, round }, count = CHECKS) {
    // On a map that repeats itself, the repetition closest to the viewer counts.
    const shift = round ? Math.round((viewer.x - path[path.length >> 1].point[0]) / round) * round : 0;
    return Array.from({ length: count }, (_, index) => path[Math.round(index / (count - 1) * (path.length - 1))]).flatMap(({ point, normal }) => {
      const out = {};
      if (!project(point[0] + shift, point[1], point[2], out)) return [];
      const facing = isFlat ? 1 : dot(normalize([viewer.x - point[0], viewer.y - point[1], viewer.z - point[2]]), normal);
      return facing > 0.05 ? [{ x: out.x, y: out.y, facing }] : [];
    });
  }

  /** Writes a new name across a patch. Returns null if there is no room for it. */
  writeName(area, patch, grid, view, cast) {
    const find = empty => {
      const layouts = area.rows.map(rows => [...Array(empty).fill(''), ...rows].map(text => this.layoutText({ ...area, text, size: LAYOUT_SIZE })));
      const line = findAreaLine(patch, grid, {
        ...area,
        widths: layouts.map(rows => Math.max(...rows.map(({ width }) => width)) / LAYOUT_SIZE),
        rows: layouts.map(({ length }) => length)
      }) ?? (area.isInside ? this.getEmergencyLine(patch, grid, area, layouts[0][0]) : null);
      return line && { line, layouts, emptyRows: empty };
    };
    // Empty rows above the name leave room for an emblem. Without that much room, the name comes first.
    const found = find(area.emblemRows ?? 0) ?? (area.emblemRows ? find(0) : null);
    if (!found) return area.emblemRows ? this.writeEmblem(area, patch, grid, view, cast) : null;
    const { line, layouts, emptyRows } = found;
    const path = this.layOnSurface(line.points, cast, view, area.smoothing);
    if (!path || !(area.isInside || this.isOnArea(path, area, cast, view))) return null;

    const lengths = [0];
    path.slice(1).forEach(({ point }, index) => lengths.push(lengths[index] + getLength(add(point, path[index].point, -1))));
    const total = lengths.at(-1);
    const center = path[path.length >> 1];
    const out = {};
    if (!view.project(...center.point, out)) return null;
    // Letters on a surface that is seen at an angle look lower. This makes up for a part of it.
    const facing = view.isFlat ? 1 : Math.max(0.35, this.getUpright(center, view));
    // They may not become wider than the space for them.
    const size = line.size * Math.min(Math.min(1.45, facing ** -0.7) / out.scale, line.spread * total / line.length);
    const rows = layouts[line.choice];
    const letters = rows.flatMap((layout, row) => {
      const drop = ((rows.length - 1) / 2 - row) * ROW_HEIGHT * size;
      const scale = size / LAYOUT_SIZE;
      const own = getRowPath(path, drop);
      // The line is as long as the longest row on the screen. On the surface it can be longer.
      const share = total * (line.size / LAYOUT_SIZE) * line.spread / line.length;
      const spacing = share * clamp(own.length / (layout.width * share || 1), MIN_SPACING, 1);
      return layout.getQuads().map(quad => {
        const { point, right, up } = getPathPoint(own.path, own.lengths, own.middle + (quad.x + quad.width / 2 - layout.width / 2) * spacing);
        return {
          point,
          right,
          up,
          box: [-quad.width / 2 * scale, quad.y * scale, quad.width * scale, quad.height * scale],
          cell: quad.cell,
          alpha: quad.alpha
        };
      });
    });
    const share = area.isStrong ? 0 : clamp((line.size - FADING.from) / (FADING.to - FADING.from), 0, 1);
    const strength = FADING.strengths[0] + (FADING.strengths[1] - FADING.strengths[0]) * share;
    // Around large letters a halo would look like a shadow.
    const halo = 1 - 0.7 * share;
    const [above, below] = [rows.length / 2 - emptyRows, rows.length / 2].map(count => count * ROW_HEIGHT * size + EMBLEM_GAP * size);
    const placeElsewhere = () => {
      const reach = (rows.length - emptyRows) * ROW_HEIGHT * line.size / 2 + grid.fieldSize;
      const places = this.getScreenPoints({ path }, view, path.length);
      const isFree = field => {
        const [x, y] = [field % grid.columns, Math.floor(field / grid.columns)].map(value => (value + 0.5) * grid.fieldSize);
        return places.every(place => Math.abs(place.x - x) > reach || Math.abs(place.y - y) > reach);
      };
      return this.layFreeEmblem(area, patch.filter(isFree), grid, view, cast)?.emblem ?? null;
    };
    const emblem = !area.emblemRows ? null : this.placeEmblem(
      share => getPathPoint(path, lengths, total * share), [[above, 1], [-below, -1]], EMBLEM_SIZE * size, area, cast, view
    ) ?? placeElsewhere();
    const isWhole = !area.emblemRows || Boolean(emblem);
    const name = { area, alpha: 0, letters, path, emblem, strength, halo, shownSize: line.size, rowCount: rows.length, scale: out.scale, isWhole, room: patch.length * grid.fieldSize ** 2, known: false };
    this.names.push(name);
    return name;
  }

  /** Marks an area that is too small for its name with nothing but its emblem. */
  writeEmblem(area, patch, grid, view, cast) {
    const free = this.layFreeEmblem(area, patch, grid, view, cast);
    if (!free) return null;
    const { emblem, path, radius, scale } = free;
    const name = { area, alpha: 0, letters: [], path, emblem, strength: 1, halo: 0, shownSize: 2 * radius / EMBLEM_SIZE, rowCount: EMBLEM_SIZE, scale, isWhole: false, room: patch.length * grid.fieldSize ** 2, known: false };
    this.names.push(name);
    return name;
  }

  /** Lays an emblem where some fields leave the most room: { emblem, path, radius, scale }, with its radius in pixels, or null. */
  layFreeEmblem(area, fields, grid, view, cast) {
    if (!fields.length) return null;
    const { x, y, radius: room } = findCircle(fields, grid);
    if (room < LONE_EMBLEM.from) return null;
    const path = this.layOnSurface(Array.from({ length: CHECKS }, (_, index) => [x + (index / (CHECKS - 1) - 0.5) * room, y]), cast, view, area.smoothing);
    const out = {};
    if (!path || !view.project(...path[CHECKS >> 1].point, out)) return null;
    const { scale } = out;
    const radius = Math.min(room, LONE_EMBLEM.to);
    const emblem = this.placeEmblem(() => ({ ...path[CHECKS >> 1] }), null, 2 * radius / scale, area, cast, view);
    return emblem && { emblem, path, radius, scale };
  }

  /** Pixels per unit of the scene where a name stands. */
  getScale({ path }, { project, viewer, round }) {
    const out = {};
    const [x, y, z] = path[path.length >> 1].point;
    return project(x + (round ? Math.round((viewer.x - x) / round) * round : 0), y, z, out) ? out.scale : 0;
  }

  /**
   * Finds a place for an emblem next to a name, as large as it fits into the area: above or below its middle, or a little
   * to the side, best where the ground is flat. `getPoint` gives points of the path from 0 to 1, and `edges` are the
   * heights where the emblem can begin and whether it goes up or down from there. Without them it lies on the path.
   */
  placeEmblem(getPoint, edges, size, area, cast, view) {
    const out = {};
    const look = point => {
      out.point = null;
      if (view.project(...point, out)) cast(out.x, out.y, out, true);
      return out.point && { point: [...out.point], normal: [...out.normal] };
    };
    const isOnFlatGround = ({ point, right, up }, radius) => {
      const middle = view.isFlat || look(point);
      return view.isFlat || Boolean(middle) && RIM.every(([x, y], index) => {
        if (index % 2) return true;
        const other = look(add(add(point, right, x * radius), up, y * radius));
        return other && dot(middle.normal, other.normal) > FLAT_GROUND;
      });
    };
    const isInside = ({ point, right, up }, radius) => RIM.every(([x, y]) => {
      if (!view.project(...add(add(point, right, x * radius), up, y * radius), out)) return false;
      cast(out.x, out.y, out, false);
      return area.numbers.has(out.number);
    });
    const others = [];
    const lay = ({ place, radius }) => {
      const net = this.layNet(place, radius, cast, view);
      return this.isEmblemSeen(net, view, cast) ? net : null;
    };
    for (const share of EMBLEM_SHARES) {
      const radius = size * share / 2;
      for (const [edge, side] of edges ?? [[0, 0]]) {
        for (const at of edges ? EMBLEM_PLACES : [0.5]) {
          const place = getPoint(at);
          place.point = add(place.point, place.up, edge + side * radius);
          if (!isInside(place, radius * 1.08)) continue;
          const net = isOnFlatGround(place, radius) ? lay({ place, radius }) : null;
          if (net) return net;
          others.push({ place, radius });
        }
      }
    }
    for (const other of others.slice(0, MORE_PLACES)) {
      const net = lay(other);
      if (net) return net;
    }
    return null;
  }

  /**
   * A net of points on the surface around a place of a path, for something that is to lie on it. It has as many `points`
   * along each side as its `size`, row by row from below, and reaches `radius` far in units of the scene.
   */
  layNet({ point, right, up, normal }, radius, cast, { project, isFlat }) {
    const out = {};
    const guesses = Array.from({ length: NET_SIZE ** 2 }, (_, index) => {
      const [x, y] = [index % NET_SIZE, Math.floor(index / NET_SIZE)].map(value => (value / (NET_SIZE - 1) * 2 - 1) * radius);
      return add(add(point, right, x), up, y);
    });
    if (isFlat) return { points: guesses, size: NET_SIZE };
    const heights = guesses.map(guess => {
      if (!project(...guess, out)) return null;
      out.point = null;
      cast(out.x, out.y, out, true);
      if (!out.point || out.isBack) return null;
      const shift = add(out.point, guess, -1);
      // What lies far behind or in front is another surface.
      return Math.abs(dot(shift, normal)) < 1.5 * radius ? shift : null;
    });
    // Where there is no ground, the net goes on as high as it is on average.
    const known = heights.filter(Boolean);
    const mean = known.reduce((sum, shift) => sum + dot(shift, normal), 0) / (known.length || 1);
    let points = guesses.map((guess, index) => (heights[index] ? add(guess, heights[index], 1) : add(guess, normal, mean)));
    const smooth = step => points.map((own, index) => {
      const position = Math.floor(index / step) % NET_SIZE;
      return position === 0 || position === NET_SIZE - 1 ? own : own.map((value, axis) => (points[index - step][axis] + 2 * value + points[index + step][axis]) / 4);
    });
    for (let round = 0; round < NET_SMOOTHING; round += 1) {
      points = smooth(1);
      points = smooth(NET_SIZE);
    }
    // Smoothing cuts off the edges of the ground. The emblem goes over them.
    points = points.map((point, index) => {
      const depth = heights[index] ? dot(add(add(guesses[index], heights[index], 1), point, -1), normal) : 0;
      return depth > 0 ? add(point, normal, depth) : point;
    });
    return { points, size: NET_SIZE };
  }

  /** Whether all of an emblem can be seen. `isInside` can ask more of its outermost points. */
  isEmblemSeen(net, view, cast, isInside = () => true) {
    const rim = this.getNetRim(net, view);
    if (rim.length < 8 || !rim.every(isInside)) return false;
    if (view.isFlat) return true;
    const reach = getLength(add(net.points[0], net.points.at(-1), -1)) / 4;
    const out = {};
    return rim.every(({ x, y, point }) => {
      out.point = null;
      cast(x, y, out, true);
      return out.point && getLength(add(out.point, point, -1)) < reach;
    });
  }

  /** The outermost points of a net in eight directions, as { x, y } on the screen and `point` in the scene. */
  getNetRim({ points, size }, { project, viewer, round }) {
    const last = size - 1;
    const at = (x, y) => points[Math.round((y + 1) / 2 * last) * size + Math.round((x + 1) / 2 * last)];
    const shift = round ? Math.round((viewer.x - points[0][0]) / round) * round : 0;
    return [[-1, 0], [1, 0], [0, -1], [0, 1], [-0.7, -0.7], [0.7, -0.7], [-0.7, 0.7], [0.7, 0.7]].flatMap(([x, y]) => {
      const out = {};
      const point = at(x, y);
      return project(point[0] + shift, point[1], point[2], out) ? [{ x: out.x, y: out.y, point }] : [];
    });
  }

  /** Emblems above the names as { empire, alpha, net }, see EmblemLayer.setEmblems(). */
  getEmblems() {
    return this.names.filter(({ emblem }) => emblem).map(({ area, alpha, emblem }) => ({ empire: area.empire, alpha: alpha * (area.alpha ?? 1), net: emblem }));
  }

  /** On a surface that is seen from the side, a name can end up beside its area. */
  isOnArea(path, area, cast, view) {
    const out = {};
    const inside = this.getScreenPoints({ path }, view).filter(({ x, y }) => {
      cast(x, y, out, true);
      return area.numbers.has(out.number);
    }).length;
    return inside >= MIN_INSIDE * CHECKS;
  }

  /** How much of the height of a letter is seen. */
  getUpright({ point, up }, { viewer }) {
    const away = normalize([viewer.x - point[0], viewer.y - point[1], viewer.z - point[2]]);
    return Math.sqrt(Math.max(0, 1 - dot(away, up) ** 2));
  }

  /** For a name that has to be there although there is no room for it: a level line through the middle of the patch. */
  getEmergencyLine(patch, { columns, fieldSize }, { minSize }, { width }) {
    const [x, y] = patch.reduce(([a, b], field) => [a + field % columns, b + Math.floor(field / columns)], [0, 0])
      .map(value => (value / patch.length + 0.5) * fieldSize);
    const length = width / LAYOUT_SIZE * minSize;
    const points = Array.from({ length: 21 }, (_, index) => [x + (index / 20 - 0.5) * length, y]);
    return { points, size: minSize, spread: 1, choice: 0, length };
  }

  /** The points of the surface under a line on the screen, as { point, normal, right, up }, or null. */
  layOnSurface(line, cast, { viewer, isFlat }, smoothing = SMOOTHING) {
    const out = {};
    const hits = line.map(([x, y]) => {
      cast(x, y, out, true);
      return out.number && !out.isBack ? { point: [...out.point], normal: [...out.normal] } : null;
    });
    const known = hits.flatMap((hit, index) => (hit ? [index] : []));
    if (known.length < 3) return null;
    // Where the line leaves the surface for a moment, it goes on straight.
    hits.forEach((hit, index) => {
      if (hit) return;
      const next = clamp(known.findIndex(other => other > index), 1, known.length - 1);
      const [from, to] = index > known.at(-1) ? known.slice(-2) : [known[next - 1], known[next]];
      const share = (index - from) / (to - from);
      hits[index] = { point: mix(hits[from].point, hits[to].point, share), normal: mix(hits[from].normal, hits[to].normal, clamp(share, 0, 1)) };
    });
    let points = hits.map(({ point }) => point);
    let normals = hits.map(({ normal }) => normal);
    const smooth = values => values.map((value, index) => (
      index && index < values.length - 1 ? value.map((own, axis) => (values[index - 1][axis] + 2 * own + values[index + 1][axis]) / 4) : value
    ));
    for (let round = 0; round < smoothing; round += 1) {
      points = smooth(points);
      normals = smooth(normals);
    }
    return points.map((point, index) => {
      const way = normalize(add(points[Math.min(points.length - 1, index + 1)], points[Math.max(0, index - 1)], -1));
      let normal = normalize(normals[index]);
      const away = isFlat ? normal : normalize([viewer.x - point[0], viewer.y - point[1], viewer.z - point[2]]);
      // Letters never lean away from the viewer so far that they could not be read.
      if (dot(normal, away) < 0.35) normal = normalize(add(normal, away, 0.35 - dot(normal, away) + 0.1));
      const right = normalize(add(way, normal, -dot(way, normal)));
      return { point, normal, right, up: cross(normal, right) };
    });
  }

  /** All letters as { point, right, up, box, cell, color, alpha, halo, reach }, see TextMesh.setLetters(). */
  getLetters() {
    return this.names.flatMap(({ area, alpha, strength, halo, letters }) => letters.map(letter => ({
      ...letter,
      color: area.color,
      halo,
      reach: area.isInside ? 100 : area.reach ?? 1,
      alpha: letter.alpha * alpha * strength * (area.alpha ?? 1)
    })));
  }

  /** Ends all fades, for a picture of the map. */
  finish(view) {
    if (this.isStale || this.mustLook) {
      this.arrange(view);
      this.isStale = false;
      this.mustLook = false;
    }
    this.names = this.names.filter(({ isWanted }) => isWanted);
    this.names.forEach(name => { name.alpha = 1; });
  }
}

/**
 * The line of one row, `drop` above the middle of a name. Where the surface bends, it is shorter or longer than the
 * line in the middle, so its letters are spaced along itself. Otherwise they would run into each other.
 */
export function getRowPath(path, drop) {
  const row = [];
  let middle = 0;
  const lengths = [];
  path.forEach((place, index) => {
    const point = add(place.point, place.up, drop);
    const last = row.at(-1);
    const step = last ? add(point, last.point, -1) : null;
    // Inside of a narrow bend the line would turn back for a moment.
    if (!last || dot(step, last.right) > 0 && dot(step, place.right) > 0) {
      lengths.push(last ? lengths.at(-1) + getLength(step) : 0);
      row.push({ ...place, point });
    }
    if (index === path.length >> 1) middle = lengths.at(-1);
  });
  const length = lengths.at(-1);
  if (middle > 0 && middle < length) return { path: row, lengths, middle, length };
  // In a bend narrower than the name too little is left of the line, so the row goes straight.
  const center = path[path.length >> 1];
  const point = add(center.point, center.up, drop);
  return { path: [-1, 1].map(side => ({ ...center, point: add(point, center.right, side) })), lengths: [0, 2], middle: 1, length: 2 };
}

/** A place on a path at a distance from its beginning. Beyond its ends it goes on straight. */
function getPathPoint(path, lengths, at) {
  let index = 0;
  while (index < path.length - 2 && lengths[index + 1] < at) index += 1;
  const share = (at - lengths[index]) / (lengths[index + 1] - lengths[index] || 1);
  const [from, to] = [path[index], path[index + 1]];
  const inner = clamp(share, 0, 1);
  const normal = normalize(mix(from.normal, to.normal, inner));
  const way = mix(from.right, to.right, inner);
  const right = normalize(add(way, normal, -dot(way, normal)));
  return { point: mix(from.point, to.point, share), right, up: cross(normal, right), normal };
}
