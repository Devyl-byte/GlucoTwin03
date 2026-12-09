import * as THREE from 'three';

import type { BodyLayer } from './organs';

// An elliptical teaching window on the anterior body wall, in atlas metres.
// These same parameters determine whether the surface intercepts a pointer.
const windowCenterY = 1.085;
const windowRadiusY = .23;
const windowRadiusX = .161;
const anteriorLimit = -.006;
const skew = .105;

/** A static, neutral cavity tone from the atlas surface itself. */
export function shadeAtlasFolds(geometry: THREE.BufferGeometry) {
  const index = geometry.index;
  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  if (!index || !normal || geometry.hasAttribute('color')) return;
  const curvature = new Float32Array(position.count);
  const edges = new Uint32Array(position.count);
  for (let t = 0; t < index.count; t += 3) {
    for (let side = 0; side < 3; side++) {
      const a = index.getX(t + side), b = index.getX(t + (side + 1) % 3);
      const x = position.getX(b) - position.getX(a);
      const y = position.getY(b) - position.getY(a);
      const z = position.getZ(b) - position.getZ(a);
      const length = Math.hypot(x, y, z);
      if (!length) continue;
      curvature[a] += (x*normal.getX(a) + y*normal.getY(a) + z*normal.getZ(a)) / length;
      curvature[b] -= (x*normal.getX(b) + y*normal.getY(b) + z*normal.getZ(b)) / length;
      edges[a]++; edges[b]++;
    }
  }
  const colors = new Uint8Array(3 * position.count);
  for (let i = 0; i < position.count; i++) {
    const crease = THREE.MathUtils.clamp(2.4 * curvature[i] / Math.max(1, edges[i]), 0, .33);
    colors.fill(Math.round(255 * (1 - crease)), 3*i, 3*i+3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3, true));
}

export function inCutawayWindow(point: THREE.Vector3) {
  const y = (point.y - windowCenterY) / windowRadiusY;
  const x = (point.x + skew * (point.y - windowCenterY)) / windowRadiusX;
  return point.z > anteriorLimit && x*x + y*y < 1;
}

export function createAtlasSurface() {
  const open = { value: 1 };
  const material = new THREE.MeshStandardMaterial({
    color: '#94afaa', roughness: .49, metalness: .055, vertexColors: true,
  });
  material.onBeforeCompile = shader => {
    shader.uniforms.openWindow = open;
    shader.vertexShader = 'varying vec3 atlasPoint;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\natlasPoint = position;'
    );
    shader.fragmentShader = 'uniform float openWindow; varying vec3 atlasPoint;\n' + shader.fragmentShader.replace(
      '#include <color_fragment>', `#include <color_fragment>
      float dy = atlasPoint.y - ${windowCenterY};
      vec2 ellipse = vec2((atlasPoint.x + ${skew} * dy) / ${windowRadiusX}, dy / ${windowRadiusY});
      float radius = length(ellipse);
      if (openWindow > .5 && atlasPoint.z > ${anteriorLimit}) {
        if (radius < 1.) discard;
        float lip = 1. - smoothstep(1., 1.026, radius);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.33,.23,.17), .6 * lip);
      }`
    );
  };
  return { material, setLayer(layer: BodyLayer) { open.value = layer === 'cutaway' ? 1 : 0; } };
}
