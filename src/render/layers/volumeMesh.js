/**
 * @file Draws a region of space as a body: see-through like gas, or solid and lit.
 */
import * as THREE from '../../vendor/three.js';
import { hexToUnitRgb } from '../../shared/colorParsing.js';
import { createScreenUniforms, trackScreenUniforms } from '../engine/screenSpace.js';
import { VIEW_SHADER } from '../mapStyle.js';

/** Corners of a cell of the grid as steps along its axes, and the pairs that are joined by an edge. */
const CORNERS = Object.freeze([[0, 0, 0], [0, 0, 1], [0, 1, 0], [0, 1, 1], [1, 0, 0], [1, 0, 1], [1, 1, 0], [1, 1, 1]]);
const EDGES = Object.freeze([[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]]);

/** Moves every point toward the middle of its neighbours, so the steps of the grid do not show. */
function relax(positions, indices, rounds) {
  let current = Float32Array.from(positions);
  const counts = new Uint16Array(positions.length / 3);
  indices.forEach(point => { counts[point] += 2; });
  for (let round = 0; round < rounds; round += 1) {
    const sums = new Float32Array(current.length);
    for (let index = 0; index < indices.length; index += 3) {
      const [a, b, c] = [indices[index] * 3, indices[index + 1] * 3, indices[index + 2] * 3];
      for (let axis = 0; axis < 3; axis += 1) {
        sums[a + axis] += current[b + axis] + current[c + axis];
        sums[b + axis] += current[a + axis] + current[c + axis];
        sums[c + axis] += current[a + axis] + current[b + axis];
      }
    }
    current = current.map((value, index) => {
      const count = counts[Math.floor(index / 3)];
      return count ? (value + sums[index] / count) / 2 : value;
    });
  }
  return current;
}

/** Direction in which the surface looks at every point: the mean of the triangles around it. */
function getNormals(positions, indices) {
  const normals = new Float32Array(positions.length);
  const get = index => [positions[index * 3], positions[index * 3 + 1], positions[index * 3 + 2]];
  for (let index = 0; index < indices.length; index += 3) {
    const triangle = [indices[index], indices[index + 1], indices[index + 2]];
    const [a, b, c] = triangle.map(get);
    const [u, v] = [b, c].map(point => point.map((value, axis) => value - a[axis]));
    const cross = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    triangle.forEach(point => cross.forEach((value, axis) => { normals[point * 3 + axis] += value; }));
  }
  for (let index = 0; index < normals.length; index += 3) {
    const length = Math.hypot(normals[index], normals[index + 1], normals[index + 2]) || 1;
    for (let axis = 0; axis < 3; axis += 1) normals[index + axis] /= length;
  }
  return normals;
}

/**
 * The surface at which the values of a box (see getBody() in volumeGrid.js) cross `level`, as
 * { positions, normals, indices } in steps of its grid ("surface nets": one point in every cell
 * that the surface passes through). `relaxing` says how much its steps are smoothed.
 */
export function buildSurface({ values, size: [layers, rows, columns], start }, level = 0.5, relaxing = 4) {
  const positions = [];
  const indices = [];
  const strides = [rows * columns, columns, 1];
  const points = new Int32Array(values.length).fill(-1);
  const steps = CORNERS.map(corner => corner.reduce((sum, value, axis) => sum + value * strides[axis], 0));
  const corners = new Float32Array(8);

  for (let i = 0; i < layers - 1; i += 1) {
    for (let j = 0; j < rows - 1; j += 1) {
      for (let k = 0; k < columns - 1; k += 1) {
        const index = i * strides[0] + j * strides[1] + k;
        let inside = 0;
        for (let corner = 0; corner < 8; corner += 1) {
          corners[corner] = values[index + steps[corner]] - level;
          if (corners[corner] > 0) inside += 1;
        }
        if (inside === 0 || inside === 8) continue;
        const point = [0, 0, 0];
        let count = 0;
        EDGES.forEach(([from, to]) => {
          if (corners[from] > 0 === corners[to] > 0) return;
          const share = corners[from] / (corners[from] - corners[to]);
          for (let axis = 0; axis < 3; axis += 1) {
            point[axis] += CORNERS[from][axis] + (CORNERS[to][axis] - CORNERS[from][axis]) * share;
          }
          count += 1;
        });
        points[index] = positions.length / 3;
        positions.push(start[0] + i + point[0] / count, start[1] + j + point[1] / count, start[2] + k + point[2] / count);
      }
    }
  }

  // Every edge of the grid that the surface crosses is surrounded by four points.
  for (let index = strides[0]; index < values.length - strides[0]; index += 1) {
    strides.forEach((stride, axis) => {
      const isInside = values[index] > level;
      if (isInside === values[index + stride] > level) return;
      const [side, other] = [strides[(axis + 1) % 3], strides[(axis + 2) % 3]];
      const [a, b, c, d] = [index, index - side, index - side - other, index - other].map(cell => points[cell]);
      // The front of the surface looks outward.
      if (isInside) indices.push(a, b, c, a, c, d);
      else indices.push(a, c, b, a, d, c);
    });
  }
  const relaxed = relax(positions, indices, relaxing);
  return { positions: relaxed, normals: getNormals(relaxed, indices), indices };
}

/** Cells between the lines on solid bodies. */
const LINE_GAP = 2;

const VERTEX_SHADER = `
  ${VIEW_SHADER}
  uniform vec3 origin;
  attribute vec3 tint;
  varying vec3 vTint;
  varying vec3 vNormal;
  varying vec3 vToViewer;
  varying float vHeight;
  varying float vDistance;
  varying float vStrength;

  void main() {
    vec3 place = position - origin;
    vTint = tint;
    vHeight = position.y;
    vDistance = length(place);
    vNormal = normal;
    vToViewer = cameraPosition - place;
    gl_Position = projectionMatrix * viewMatrix * vec4(place, 1.0);
    vStrength = getStrength(gl_Position.w);
  }
`;

const SHADER_START = `
  uniform float opacity;
  uniform float strength;
  uniform vec2 range;
  uniform float cut;
  varying vec3 vTint;
  varying vec3 vNormal;
  varying vec3 vToViewer;
  varying float vHeight;
  varying float vDistance;
  varying float vStrength;

  void main() {
    if (vDistance < range.x || vDistance > range.y || vHeight > cut) discard;
    vec3 toViewer = normalize(vToViewer);
    vec3 normal = normalize(vNormal);
    float facing = abs(dot(normal, toViewer));
`;

/** Clear in the middle, denser where the skin is seen at an angle. */
const GAS_SHADER = `${SHADER_START}
    float skin = 1.0 - facing;
    gl_FragColor = vec4(vTint, opacity * strength * vStrength * (0.13 + 0.32 * skin * skin * skin));
  }
`;

/**
 * Lit from the upper left of the viewer, so its form shows from every side. Lines run around it at equal
 * heights above the Sun, like on a hiking map, with a brighter one at the height of the Sun.
 */
const SOLID_SHADER = `
${SHADER_START}
    if (dot(normal, toViewer) < 0.0) normal = -normal;
    vec3 seen = normalize((viewMatrix * vec4(normal, 0.0)).xyz);
    float light = 0.5 + 0.5 * dot(seen, normalize(vec3(-0.45, 0.75, 0.55)));
    vec3 color = vTint * (0.38 + 0.74 * light * light);
    float step = fwidth(vHeight);
    #ifdef HAS_LINES
    float line = 1.0 - smoothstep(0.4, 1.4, abs(fract(vHeight / LINE_GAP + 0.5) - 0.5) * LINE_GAP / step);
    color *= 1.0 - 0.34 * line * (1.0 - smoothstep(0.15, 0.5, step / LINE_GAP));
    color = mix(color, vec3(1.0), 0.45 * (1.0 - smoothstep(0.5, 1.6, abs(vHeight) / step)));
    #endif
    float edge = 1.0 - facing;
    color += vTint * 0.35 * edge * edge * edge;
    gl_FragColor = vec4(color, opacity * strength);
  }
`;

function createGeometry({ positions, normals, indices }, { color, tints, grid: { cellSize, radius } }) {
  const geometry = new THREE.BufferGeometry();
  const { r, g, b } = hexToUnitRgb(color ?? '#ffffff');
  geometry.setAttribute('position', new THREE.BufferAttribute(positions.map(value => value * cellSize - radius), 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute('tint', new THREE.BufferAttribute(
    tints ?? Float32Array.from(positions, (_, index) => [r, g, b][index % 3]), 3
  ));
  geometry.setIndex(indices);
  return geometry;
}

function createMesh(geometry, fragmentShader, { grid, origin, strength = 1, cut = Infinity, hasLines = true, renderOrder = 0 }, options = {}) {
  const mesh = trackScreenUniforms(new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    uniforms: {
      ...createScreenUniforms(),
      opacity: { value: 1 },
      strength: { value: strength },
      cut: { value: Math.min(cut, 1e6) },
      origin: { value: new THREE.Vector3(origin.x, origin.y, origin.z) },
      range: { value: new THREE.Vector2(0, 1e6) }
    },
    vertexShader: VERTEX_SHADER,
    fragmentShader,
    defines: { LINE_GAP: (LINE_GAP * grid.cellSize).toFixed(3), ...(hasLines && { HAS_LINES: '' }) },
    extensions: { derivatives: true },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    ...options
  })));
  mesh.renderOrder = renderOrder;
  return mesh;
}

/**
 * @param {Object} surface - From buildSurface().
 * @param {string} [options.color]
 * @param {Float32Array} [options.tints] - Instead of one color: red, green and blue of every corner.
 * @param {Object} options.grid - The VolumeGrid it was made from.
 * @param {{x: number, y: number, z: number}} options.origin - The viewpoint, seen from the Sun.
 * The shown distances from the viewpoint are the uniform `range`.
 */
export function createGasMesh(surface, options) {
  return createMesh(createGeometry(surface, options), GAS_SHADER, options);
}

/**
 * The same for a solid body. Only its nearest side is drawn, however many folds it has. With a `strength`
 * below 1, what lies inside or behind it shines through. Nothing above the height `cut` is shown. Without `hasLines`
 * there are no lines around it.
 */
export function createSolidMesh(surface, options) {
  const geometry = createGeometry(surface, options);
  const group = new THREE.Group();
  // First only the depth, so that the farther sides are not drawn afterwards.
  group.add(createMesh(geometry, SOLID_SHADER, options, { colorWrite: false, depthWrite: true }));
  group.add(createMesh(geometry, SOLID_SHADER, { ...options, renderOrder: options.renderOrder + 0.05 }));
  return group;
}

/**
 * Forgets how near everything is that was drawn before `renderOrder`, so it no longer hides what comes after.
 */
export function createDepthEraser(renderOrder) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
  // Without depthWrite the depth could not be cleared either.
  const eraser = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ transparent: true, colorWrite: false, depthWrite: true }));
  eraser.frustumCulled = false;
  eraser.renderOrder = renderOrder;
  eraser.onAfterRender = renderer => renderer.clearDepth();
  return eraser;
}
