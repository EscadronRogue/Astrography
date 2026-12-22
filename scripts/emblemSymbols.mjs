/**
 * @file What each constellation stands for, as drawings for emblems. Most come from Game Icons (game-icons.net, CC BY
 * 3.0), from which only the outlines are used. The others are drawn here.
 */

const point = (x, y) => `${x.toFixed(1)} ${y.toFixed(1)}`;
const polar = (x, y, radius, degrees) => [x + radius * Math.sin(degrees * Math.PI / 180), y - radius * Math.cos(degrees * Math.PI / 180)];
const circle = (x, y, radius) => `M${point(x - radius, y)}A${radius} ${radius} 0 1 0 ${point(x + radius, y)}A${radius} ${radius} 0 1 0 ${point(x - radius, y)}Z`;
const line = (...points) => `M${points.map(([x, y]) => point(x, y)).join('L')}`;

/** An octant: a frame of an eighth of a circle with a scale and an arm. */
function drawOctant() {
  const apex = [256, 46];
  const at = (radius, degrees) => polar(...apex, radius, 180 - degrees);
  const arc = radius => `M${point(...at(radius, -24))}A${radius} ${radius} 0 0 0 ${point(...at(radius, 24))}`;
  return [
    line(at(26, -24), at(424, -24)), line(at(26, 24), at(424, 24)), arc(424), arc(376), circle(...apex, 26), circle(...apex, 9),
    ...Array.from({ length: 9 }, (_, index) => line(at(376, -20 + 5 * index), at(400, -20 + 5 * index))),
    line(at(28, 4), at(396, 8)), line(at(28, 14), at(396, 11)), line(at(396, 8), at(396, 11)), line(at(210, -24), at(210, 6)), line(at(210, 13), at(210, 24))
  ].join('');
}

/** A peacock with its tail spread. */
function drawPeacock() {
  const root = [256, 372];
  const feathers = Array.from({ length: 11 }, (_, index) => -100 + 20 * index).flatMap(degrees => {
    const [eye, tip] = [polar(...root, 258, degrees), polar(...root, 306, degrees)];
    const [left, right] = [-7.5, 7.5].map(side => polar(...root, 232, degrees + side));
    return [line(polar(...root, 92, degrees), polar(...root, 226, degrees)), circle(...eye, 11), `M${point(...left)}Q${point(...polar(...root, 300, degrees - 8))} ${point(...tip)}Q${point(...polar(...root, 300, degrees + 8))} ${point(...right)}`];
  });
  return [
    ...feathers,
    'M256 470C204 470 190 416 214 376C232 346 240 322 236 292C234 268 246 254 260 254C276 254 284 266 282 280L300 290L280 296C278 324 284 350 300 376C322 416 308 470 256 470Z',
    circle(262, 274, 4), line([256, 254], [248, 232]), line([260, 253], [260, 230]), line([264, 254], [272, 232]), line([240, 470], [234, 498]), line([272, 470], [278, 498])
  ].join('');
}

const DRAWN = Object.freeze({
  /** A giraffe. */
  Cam: [
    'M148 492L156 388C134 356 134 316 160 296C196 280 232 284 258 262L306 92C310 78 318 68 330 64L326 42M342 62L346 40M330 64C348 56 364 62 374 76L412 98C418 108 410 118 398 117L362 116C352 122 348 134 344 150L322 282C318 306 308 326 306 348L314 492L292 492L280 366C246 378 214 376 190 366L176 400L170 492Z',
    'M196 372L202 492L222 492L226 378M258 374L262 492L280 492', circle(356, 82, 4),
    'M312 122L334 128L328 150L306 142ZM298 172L322 178L316 204L292 196ZM284 226L308 232L300 256L276 250ZM184 312L212 306L220 330L192 338ZM238 298L264 288L272 314L246 324ZM206 350L234 346L240 362L214 366Z'
  ].join(''),
  /** A pair of compasses. */
  Cir: [
    circle(256, 104, 28), circle(256, 104, 9), 'M246 78L246 34L266 34L266 78', 'M236 124L112 452L104 486L128 460L254 132', 'M276 124L400 452L408 486L384 460L258 132',
    'M176 338Q256 384 336 338M182 322Q256 364 330 322', 'M70 470Q256 540 442 470'
  ].join(''),
  /** The hair of Berenice, tied and flowing. */
  Com: [
    'M214 118C214 92 298 92 298 118C298 144 214 144 214 118Z', 'M226 100C170 70 176 22 230 30C250 34 256 60 256 92M286 100C342 70 336 22 282 30C262 34 256 60 256 92',
    'M222 134C120 214 236 270 132 356C98 386 96 430 134 438C160 442 166 412 144 408', 'M236 140C168 226 270 286 186 382C162 412 166 456 200 462C226 464 230 434 210 432',
    'M250 142C224 236 306 300 246 398C228 432 236 480 268 482C294 482 294 452 274 452', 'M266 142C276 232 344 296 306 386C294 420 306 462 336 460C360 456 354 428 336 430',
    'M280 138C330 216 372 270 362 350C358 390 376 424 402 416C424 406 412 382 396 388', 'M292 132C380 200 404 240 414 300C422 336 446 352 462 336C474 320 458 304 446 314'
  ].join(''),
  /** The southern cross. */
  Cru: 'M236 30L276 30L266 158L388 146L388 186L266 176L278 482L234 482L246 176L124 186L124 146L246 158Z',
  /** Table Mountain with its cloth of clouds. */
  Men: [
    'M22 452L92 330L128 304L150 226L362 226L384 304L420 330L490 452Z', 'M128 304L384 304M150 226L166 304M206 226L200 304M256 226L262 304M310 226L318 304', 'M92 330L140 372L176 344L230 388L290 350L340 384L420 330',
    'M118 226C74 224 74 168 124 168C128 124 196 112 220 146C246 100 326 108 338 152C390 134 428 180 398 226'
  ].join(''),
  /** A set square and a rule. */
  Nor: [
    'M96 56L96 404L444 404Z', 'M150 188L150 350L312 350Z', 'M60 432L468 432L468 480L60 480Z',
    ...Array.from({ length: 11 }, (_, index) => line([88 + 35 * index, 432], [88 + 35 * index, index % 2 ? 446 : 456]))
  ].join(''),
  Oct: drawOctant(),
  Pav: drawPeacock(),
  /** An arrow. */
  Sge: [
    'M466 46L366 84L396 116L428 146Z', 'M386 110L112 384M402 126L128 400', 'M150 346L104 346L40 410L86 410L102 426L102 472L166 408L166 362', 'M150 346L166 362M118 378L72 378M134 394L134 440'
  ].join('')
});

/** Names of icons, with parts of an emblem as [icon, scale, right, down, isMirrored] and `loops` to use only some outlines. */
const ICONS = Object.freeze({
  And: 'breaking-chain', Ant: 'bellows', Aps: 'hummingbird', Aqr: 'pouring-pot', Aql: 'eagle-emblem', Ara: 'star-altar', Ari: 'ram-profile',
  Aur: 'chariot', Boo: 'shepherds-crook', Cae: 'chisel', Cnc: 'crab', CVn: [['sitting-dog', 0.62, 128, 46, true], ['sitting-dog', 0.62, -128, 46]],
  CMa: 'sitting-dog', CMi: 'basset-hound-head', Cap: 'goat', Car: 'galleon', Cas: 'stone-throne', Cen: 'centaur', Cep: 'throne-king', Cet: 'whale-tail',
  Cha: 'chameleon-glyph', Col: 'dove', CrA: 'laurel-crown', CrB: 'tiara', Crv: 'raven', Crt: 'jeweled-chalice', Cyg: 'swan', Del: 'dolphin',
  Dor: { icon: 'double-fish', from: 0, to: 256 }, Dra: 'sea-dragon', Equ: 'horse-head', Eri: 'river', For: 'furnace', Gem: [['person', 0.9, -96, 0], ['person', 0.9, 96, 0]],
  Gru: 'heron', Her: 'wood-club', Hor: 'pocket-watch', Hya: 'hydra', Hyi: 'sand-snake', Ind: 'two-feathers', Lac: 'gecko', Leo: 'lion', LMi: 'feline',
  Lep: 'rabbit', Lib: 'scales', Lup: 'wolf-head', Lyn: 'lynx-head', Lyr: 'lyre', Mic: 'microscope', Mon: 'unicorn', Mus: 'fly', Oph: 'rod-of-asclepius',
  Ori: 'bowman', Peg: 'pegasus', Per: 'medusa-head', Phe: [['dove', 0.72, 0, -78], ['flame', 0.5, 0, 150]], Pic: 'easel', Psc: 'double-fish', PsA: 'salmon',
  Pup: 'ship-wheel', Pyx: 'compass', Ret: 'reticule', Sgr: 'pocket-bow', Sco: 'scorpion', Scl: 'stone-bust', Sct: 'checked-shield', Ser: 'snake',
  Sex: 'sextant', Tau: 'bull', Tel: 'telescope', Tri: 'triangle-target', TrA: 'moebius-triangle', Tuc: 'toucan', UMa: 'polar-bear', UMi: 'bear-head',
  Vel: 'sailboat', Vir: 'wheat', Vol: 'flying-trout', Vul: 'fox'
});

/** Steps that a curve is cut into. */
const CURVE_STEPS = 10;
/** Farthest that an outline may lie from the drawing, and shortest one that is kept, compared with the radius of the emblem. */
const TOLERANCE = 0.006;
const MIN_LOOP = 0.05;
/** Coordinates are whole numbers, this many for the radius. */
export const UNITS = 400;

/** Cuts a path of an SVG into lists of points. */
export function flattenPath(path) {
  const tokens = path.match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?/g);
  const loops = [];
  let [position, command] = [0, ''];
  let [x, y, startX, startY, controlX, controlY] = [0, 0, 0, 0, 0, 0];
  const read = () => { const value = Number(tokens[position]); position += 1; return value; };
  const go = (nextX, nextY) => { [x, y] = [nextX, nextY]; loops.at(-1).push([x, y]); };
  const curve = getPoint => { for (let step = 1; step <= CURVE_STEPS; step += 1) loops.at(-1).push(getPoint(step / CURVE_STEPS)); [x, y] = loops.at(-1).at(-1); };
  const cubic = (x1, y1, x2, y2, x3, y3) => {
    const [x0, y0] = [x, y];
    const at = (t, a, b, c, d) => (1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t * t * c + t ** 3 * d;
    curve(t => [at(t, x0, x1, x2, x3), at(t, y0, y1, y2, y3)]);
  };
  const arc = (rx, ry, turn, isLarge, isForward, endX, endY) => {
    // As in the appendix of the SVG specification.
    const phi = turn * Math.PI / 180;
    const [dx, dy] = [(x - endX) / 2, (y - endY) / 2];
    const [px, py] = [Math.cos(phi) * dx + Math.sin(phi) * dy, -Math.sin(phi) * dx + Math.cos(phi) * dy];
    const factor = Math.max(1, Math.sqrt((px / rx) ** 2 + (py / ry) ** 2));
    const [a, b] = [Math.abs(rx) * factor, Math.abs(ry) * factor];
    const root = Math.sqrt(Math.max(0, (a * a * b * b - a * a * py * py - b * b * px * px) / (a * a * py * py + b * b * px * px))) * (Boolean(isLarge) === Boolean(isForward) ? -1 : 1);
    const [cx, cy] = [root * a * py / b, -root * b * px / a];
    const [mx, my] = [Math.cos(phi) * cx - Math.sin(phi) * cy + (x + endX) / 2, Math.sin(phi) * cx + Math.cos(phi) * cy + (y + endY) / 2];
    const from = Math.atan2((py - cy) / b, (px - cx) / a);
    let sweep = Math.atan2((-py - cy) / b, (-px - cx) / a) - from;
    if (isForward && sweep < 0) sweep += 2 * Math.PI;
    if (!isForward && sweep > 0) sweep -= 2 * Math.PI;
    curve(t => {
      const angle = from + sweep * t;
      return [mx + a * Math.cos(angle) * Math.cos(phi) - b * Math.sin(angle) * Math.sin(phi), my + a * Math.cos(angle) * Math.sin(phi) + b * Math.sin(angle) * Math.cos(phi)];
    });
    [x, y] = [endX, endY];
  };
  /** Flags of arcs can stand without a space before the next number. */
  const readFlag = () => {
    const token = tokens[position];
    if (token.length > 1) { tokens[position] = token.slice(1); return Number(token[0]); }
    return read();
  };
  while (position < tokens.length) {
    if (/[a-zA-Z]/.test(tokens[position])) { command = tokens[position]; position += 1; }
    const isRelative = command === command.toLowerCase();
    const [baseX, baseY] = isRelative ? [x, y] : [0, 0];
    const kind = command.toUpperCase();
    if (!'CS'.includes(kind) && !'QT'.includes(kind)) [controlX, controlY] = [NaN, NaN];
    const mirror = (value, control) => (Number.isNaN(control) ? value : 2 * value - control);
    if (kind === 'M') {
      [x, y] = [baseX + read(), baseY + read()];
      [startX, startY] = [x, y];
      loops.push([[x, y]]);
      command = isRelative ? 'l' : 'L';
    } else if (kind === 'Z') {
      go(startX, startY);
      if (position < tokens.length && !/[Mm]/.test(tokens[position])) loops.push([[x, y]]);
    } else if (kind === 'L') go(baseX + read(), baseY + read());
    else if (kind === 'H') go(baseX + read(), y);
    else if (kind === 'V') go(x, baseY + read());
    else if (kind === 'C' || kind === 'S') {
      const [x1, y1] = kind === 'C' ? [baseX + read(), baseY + read()] : [mirror(x, controlX), mirror(y, controlY)];
      const [x2, y2, x3, y3] = [baseX + read(), baseY + read(), baseX + read(), baseY + read()];
      cubic(x1, y1, x2, y2, x3, y3);
      [controlX, controlY] = [x2, y2];
    } else if (kind === 'Q' || kind === 'T') {
      const [x1, y1] = kind === 'Q' ? [baseX + read(), baseY + read()] : [mirror(x, controlX), mirror(y, controlY)];
      const [endX, endY] = [baseX + read(), baseY + read()];
      cubic(x + (x1 - x) * 2 / 3, y + (y1 - y) * 2 / 3, endX + (x1 - endX) * 2 / 3, endY + (y1 - endY) * 2 / 3, endX, endY);
      [controlX, controlY] = [x1, y1];
    } else if (kind === 'A') {
      const [rx, ry, turn] = [read(), read(), read()];
      const [isLarge, isForward] = [readFlag(), readFlag()];
      arc(rx, ry, turn, isLarge, isForward, baseX + read(), baseY + read());
    } else throw new Error(`Unknown command ${command}`);
  }
  return loops.filter(({ length }) => length > 1);
}

/** Leaves out points that hardly change a line. */
function simplify(points, tolerance) {
  if (points.length < 3) return points;
  const [[x1, y1], [x2, y2]] = [points[0], points.at(-1)];
  const length = Math.hypot(x2 - x1, y2 - y1);
  let [farthest, distance] = [0, 0];
  points.forEach(([x, y], index) => {
    const own = length < 1e-9 ? Math.hypot(x - x1, y - y1) : Math.abs((x2 - x1) * (y1 - y) - (x1 - x) * (y2 - y1)) / length;
    if (own > distance) [farthest, distance] = [index, own];
  });
  if (distance <= tolerance) return [points[0], points.at(-1)];
  return [...simplify(points.slice(0, farthest + 1), tolerance).slice(0, -1), ...simplify(points.slice(farthest), tolerance)];
}

/** The smallest circle around some points, found by going toward the farthest one in ever smaller steps. */
export function getCircle(points) {
  let center = points[0];
  const getDistance = ([x, y]) => Math.hypot(x - center[0], y - center[1]);
  for (let step = 1; step < 3000; step += 1) {
    const farthest = points.reduce((best, own) => (getDistance(own) > getDistance(best) ? own : best));
    center = center.map((value, axis) => value + (farthest[axis] - value) / (step + 1));
  }
  return { center, radius: Math.max(...points.map(getDistance)) };
}

/** The drawing for a constellation as lists of numbers: right and up of every point, UNITS for the radius of the emblem. */
export function buildSymbol(id, icons) {
  const getLoops = name => {
    if (!icons[name]) throw new Error(`There is no icon ${name}.`);
    return [...icons[name].body.matchAll(/\bd="([^"]+)"/g)].flatMap(([, path]) => flattenPath(path));
  };
  const parts = ICONS[id];
  let loops;
  if (DRAWN[id]) loops = flattenPath(DRAWN[id]);
  else if (Array.isArray(parts)) {
    loops = parts.flatMap(([name, scale, right, down, isMirrored]) => getLoops(name).map(points => points.map(([x, y]) => (
      [256 + right + (isMirrored ? 256 - x : x - 256) * scale, 256 + down + (y - 256) * scale]
    ))));
  } else if (parts.icon) loops = getLoops(parts.icon).filter(points => points.every(([, y]) => y >= parts.from && y <= parts.to));
  else loops = getLoops(parts);
  const { center: [x0, y0], radius } = getCircle(loops.flat());
  return loops
    .map(points => simplify(points.map(([x, y]) => [(x - x0) / radius, (y0 - y) / radius]), TOLERANCE))
    .filter(points => Math.max(...[0, 1].map(axis => Math.max(...points.map(own => own[axis])) - Math.min(...points.map(own => own[axis])))) > MIN_LOOP)
    .map(points => points.flatMap(own => own.map(value => Math.round(value * UNITS))));
}
