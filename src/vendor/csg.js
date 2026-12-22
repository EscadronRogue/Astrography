/**
 * @file Constructive solid geometry: unions and differences of closed meshes.
 *
 * Used for the holes, numbers and branches of the 3D-printable star kit.
 *
 * Based on csg.js by Evan Wallace (MIT licence, https://evanw.github.io/csg.js/).
 * A BSP tree sorts the faces of one solid into those inside and outside of the
 * other one. Differences from the original:
 *   - faces outside of the other solid's bounding box are not looked at;
 *   - a face that turns out to be kept completely is not left in pieces;
 *   - pieces keep the plane of their face, which is exact even for thin slivers;
 *   - solids that do not touch are simply put together.
 * This makes both the calculation and the files several times smaller.
 */

const EPSILON = 1e-5;
const FRONT = 1;
const BACK = 2;
const SPANNING = 3;

/** A convex face: vertices [x, y, z] and the plane { x, y, z, w } they lie in. */
class Polygon {
  constructor(vertices, plane) {
    this.vertices = vertices;
    this.plane = plane;
  }

  flipped() {
    const { x, y, z, w } = this.plane;
    return new Polygon(this.vertices.slice().reverse(), { x: -x, y: -y, z: -z, w: -w });
  }
}

/** Returns null for a triangle without an area. */
function createPlane(a, b, c) {
  const [ux, uy, uz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const [vx, vy, vz] = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const x = uy * vz - uz * vy;
  const y = uz * vx - ux * vz;
  const z = ux * vy - uy * vx;
  const length = Math.hypot(x, y, z);
  if (length < 1e-12) return null;
  return { x: x / length, y: y / length, z: z / length, w: (x * a[0] + y * a[1] + z * a[2]) / length };
}

function getSide(plane, vertex) {
  const distance = plane.x * vertex[0] + plane.y * vertex[1] + plane.z * vertex[2] - plane.w;
  return distance < -EPSILON ? BACK : distance > EPSILON ? FRONT : 0;
}

/** On which side of a plane a face is: FRONT, BACK, SPANNING (both) or 0 (in the plane). */
function classify(plane, { vertices }) {
  let side = 0;
  for (let index = 0; index < vertices.length; index += 1) {
    side |= getSide(plane, vertices[index]);
    if (side === SPANNING) break;
  }
  return side;
}

function isSameDirection(a, b) {
  return a.x * b.x + a.y * b.y + a.z * b.z > 0;
}

/** Cuts a face along a plane. A part can be missing, if it would be too thin. */
function split(plane, polygon) {
  const front = [];
  const back = [];
  const { vertices } = polygon;
  vertices.forEach((from, index) => {
    const to = vertices[(index + 1) % vertices.length];
    const fromSide = getSide(plane, from);
    if (fromSide !== BACK) front.push(from);
    if (fromSide !== FRONT) back.push(from);
    if ((fromSide | getSide(plane, to)) !== SPANNING) return;
    const start = plane.x * from[0] + plane.y * from[1] + plane.z * from[2];
    const end = plane.x * to[0] + plane.y * to[1] + plane.z * to[2];
    const t = (plane.w - start) / (end - start);
    const vertex = [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t, from[2] + (to[2] - from[2]) * t];
    front.push(vertex);
    back.push(vertex);
  });
  return {
    front: front.length >= 3 ? new Polygon(front, polygon.plane) : null,
    back: back.length >= 3 ? new Polygon(back, polygon.plane) : null
  };
}

/** Space divided by the planes of a solid's faces. In front of the last one is outside, behind it is inside. */
class Tree {
  constructor(polygons) {
    this.plane = polygons[0].plane;
    this.front = null;
    this.back = null;
    // Convex solids give one long branch, so it is followed in a loop and not by recursion.
    let node = this;
    let rest = polygons;
    while (rest.length) {
      const front = [];
      const back = [];
      rest.forEach(polygon => {
        const side = classify(node.plane, polygon);
        if (side === FRONT) front.push(polygon);
        else if (side === BACK) back.push(polygon);
        else if (side === SPANNING) {
          const parts = split(node.plane, polygon);
          if (parts.front) front.push(parts.front);
          if (parts.back) back.push(parts.back);
        }
      });
      if (front.length && back.length) node.front = new Tree(front);
      rest = back.length ? back : front;
      if (!rest.length) break;
      const next = Object.create(Tree.prototype);
      Object.assign(next, { plane: rest[0].plane, front: null, back: null });
      if (back.length) node.back = next;
      else node.front = next;
      node = next;
    }
  }

  /** Adds the parts of a face that are outside to `kept`. Returns true if that is all of it. */
  collectOutside(polygon, kept) {
    let node = this;
    let piece = polygon;
    let isComplete = true;
    for (;;) {
      let side = classify(node.plane, piece);
      if (side === 0) side = isSameDirection(node.plane, piece.plane) ? FRONT : BACK;
      if (side === SPANNING) {
        const { front, back } = split(node.plane, piece);
        if (front) {
          if (!node.front) kept.push(front);
          else if (!node.front.collectOutside(front, kept)) isComplete = false;
        }
        if (!back) return isComplete;
        piece = back;
        side = BACK;
      }
      const next = side === FRONT ? node.front : node.back;
      if (!next) {
        if (side === BACK) return false;
        kept.push(piece);
        return isComplete;
      }
      node = next;
    }
  }

  /** What is left of some faces after everything inside of the solid is taken away. */
  clip(polygons) {
    const result = [];
    polygons.forEach(polygon => {
      const kept = [];
      if (this.collectOutside(polygon, kept)) result.push(polygon);
      else result.push(...kept);
    });
    return result;
  }
}

function createBox() {
  return { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
}

function extendBox({ min, max }, { vertices }) {
  vertices.forEach(vertex => {
    for (let axis = 0; axis < 3; axis += 1) {
      if (vertex[axis] < min[axis]) min[axis] = vertex[axis];
      if (vertex[axis] > max[axis]) max[axis] = vertex[axis];
    }
  });
}

function isTouching(a, b) {
  return [0, 1, 2].every(axis => a.min[axis] <= b.max[axis] + EPSILON && b.min[axis] <= a.max[axis] + EPSILON);
}

const flipAll = polygons => polygons.map(polygon => polygon.flipped());

export class CSG {
  constructor(polygons = []) {
    this.polygons = polygons;
  }

  getBox() {
    if (!this.box) {
      this.box = createBox();
      this.polygons.forEach(polygon => extendBox(this.box, polygon));
    }
    return this.box;
  }

  /** Faces that may touch another solid, and those that are certainly outside of it. */
  separate(box) {
    const near = [];
    const far = [];
    this.polygons.forEach(polygon => {
      const own = createBox();
      extendBox(own, polygon);
      (isTouching(own, box) ? near : far).push(polygon);
    });
    return { near, far };
  }

  /** This solid without the other one. */
  subtract(other) {
    if (!this.polygons.length || !other.polygons.length || !isTouching(this.getBox(), other.getBox())) return this;
    const { near, far } = this.separate(other.getBox());
    const inverse = new Tree(flipAll(this.polygons));
    const outer = new Tree(other.polygons).clip(flipAll(near));
    // What the other solid leaves behind: the walls of the hole. Twice, so faces in the same plane are not doubled.
    const walls = inverse.clip(flipAll(inverse.clip(other.separate(this.getBox()).near)));
    return new CSG([...far, ...flipAll(outer), ...walls]);
  }

  /** Both solids as one, without what is inside. */
  union(other) {
    if (!other.polygons.length) return this;
    if (!this.polygons.length) return other;
    if (!isTouching(this.getBox(), other.getBox())) return new CSG([...this.polygons, ...other.polygons]);
    const mine = this.separate(other.getBox());
    const others = other.separate(this.getBox());
    const tree = new Tree(this.polygons);
    return new CSG([
      ...mine.far,
      ...others.far,
      ...new Tree(other.polygons).clip(mine.near),
      ...flipAll(tree.clip(flipAll(tree.clip(others.near))))
    ]);
  }

  /** @param {Array<{ a: number[], b: number[], c: number[] }>} triangles */
  static fromTriangles(triangles) {
    const polygons = [];
    triangles.forEach(({ a, b, c }) => {
      const plane = createPlane(a, b, c);
      if (plane) polygons.push(new Polygon([a, b, c], plane));
    });
    return new CSG(polygons);
  }

  toTriangles() {
    return this.polygons.flatMap(({ vertices }) => (
      vertices.slice(2).map((vertex, index) => ({ a: vertices[0], b: vertices[index + 1], c: vertex }))
    ));
  }
}
