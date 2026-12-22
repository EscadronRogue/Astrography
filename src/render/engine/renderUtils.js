/**
 * @file Frees the graphics memory of scene objects.
 */

export function disposeMaterial(material) {
  if (!material) return;
  if (Array.isArray(material)) {
    material.forEach(disposeMaterial);
    return;
  }
  for (const value of Object.values(material)) {
    if (value && typeof value === 'object' && typeof value.dispose === 'function' && value !== material) {
      value.dispose();
    }
  }
  if (material.uniforms) {
    Object.values(material.uniforms).forEach(uniform => {
      const value = uniform?.value;
      if (value && typeof value.dispose === 'function') value.dispose();
    });
  }
  material.dispose?.();
}

export function disposeObject3D(obj) {
  if (!obj) return;
  obj.traverse?.(child => {
    child.geometry?.dispose?.();
    disposeMaterial(child.material);
  });
}
