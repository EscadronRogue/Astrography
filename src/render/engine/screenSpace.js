/**
 * @file Screen-space helpers shared by the star, line and label layers.
 */
import * as THREE from '../../vendor/three.js';

/** Uniforms every screen-space material needs. Values are refreshed right before each draw. */
export function createScreenUniforms() {
  return {
    viewport: { value: new THREE.Vector2(1, 1) },
    pixelRatio: { value: 1 }
  };
}

/** Keeps the screen uniforms of a mesh in step with whichever renderer draws it (screen or export). */
export function trackScreenUniforms(mesh) {
  mesh.onBeforeRender = (renderer, scene, camera, geometry, material) => {
    renderer.getDrawingBufferSize(material.uniforms.viewport.value);
    material.uniforms.pixelRatio.value = renderer.getPixelRatio();
    // ShaderMaterial uniforms are uploaded once per material and frame unless told otherwise.
    material.uniformsNeedUpdate = true;
  };
  mesh.frustumCulled = false;
  mesh.raycast = () => {};
  return mesh;
}

const _matrix = new THREE.Matrix4();

/**
 * Returns a function that projects scene coordinates to CSS pixels.
 * `out.depth` is the distance along the view axis; `out.scale` is the number of
 * pixels per scene unit at that depth. Returns false behind the camera.
 */
export function createProjector(camera, width, height) {
  camera.updateMatrixWorld();
  _matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse.copy(camera.matrixWorld).invert());
  const e = Float64Array.from(_matrix.elements);
  const pixelsPerUnit = camera.projectionMatrix.elements[5] * height / 2;

  return function project(x, y, z, out) {
    const w = e[3] * x + e[7] * y + e[11] * z + e[15];
    if (w <= 0) return false;
    out.x = ((e[0] * x + e[4] * y + e[8] * z + e[12]) / w + 1) * width / 2;
    out.y = (1 - (e[1] * x + e[5] * y + e[9] * z + e[13]) / w) * height / 2;
    out.depth = w;
    out.scale = pixelsPerUnit / w;
    return true;
  };
}
