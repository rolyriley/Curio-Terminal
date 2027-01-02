import * as THREE from 'three';

const HOLO_VERT = `
  varying vec3 vNormal;
  varying vec3 vViewPos;
  varying vec3 vWorldPos;
  void main() {
    vNormal = normalize(normalMatrix * normal);
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vViewPos = -mvPos.xyz;
    vWorldPos = (modelMatrix * vec4(position, 1.0)).xyz;
    gl_Position = projectionMatrix * mvPos;
  }
`;

const HOLO_FRAG = `
  uniform float uTime;
  uniform vec3 uColorCore;
  uniform vec3 uColorRim;
  uniform float uClipEnabled;
  uniform vec4 uClipPlane;
  varying vec3 vNormal;
  varying vec3 vViewPos;
  varying vec3 vWorldPos;
  void main() {
    if (uClipEnabled > 0.5 && dot(vWorldPos, uClipPlane.xyz) + uClipPlane.w < 0.0) {
      discard;
    }
    vec3 normal = normalize(vNormal);
    vec3 viewDir = normalize(vViewPos);
    float ndv = abs(dot(normal, viewDir));
    float fresnel = pow(1.0 - ndv, 2.45);
    float sweep = smoothstep(0.92, 1.0, sin(vWorldPos.y * 0.65 - uTime * 2.2));
    float scan = 0.62 + 0.38 * sin(vWorldPos.y * 1.8 - uTime * 3.4);
    float fineLine = 0.88 + 0.12 * sin(vWorldPos.y * 12.0 + uTime * 1.2);
    float rimMix = clamp(fresnel * 1.35 + sweep * 0.25, 0.0, 1.0);
    vec3 col = mix(uColorCore, uColorRim, rimMix);
    col += uColorRim * (sweep * 0.22 + pow(fresnel, 3.0) * 0.45);
    float alpha = clamp((0.14 + fresnel * 0.82) * (0.74 + 0.26 * scan) * fineLine + sweep * 0.12, 0.06, 0.96);
    gl_FragColor = vec4(col, alpha);
  }
`;

export function createHologramMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uColorCore: { value: new THREE.Color('#8b5cf6') },
      uColorRim: { value: new THREE.Color('#22d3ee') },
      uClipEnabled: { value: 0.0 },
      uClipPlane: { value: new THREE.Vector4(0, -1, 0, 0) },
    },
    vertexShader: HOLO_VERT,
    fragmentShader: HOLO_FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
}

export function createSolidMaterial() {
  return new THREE.MeshStandardMaterial({
    color: 0xdbe4f0,
    metalness: 0.24,
    roughness: 0.44,
  });
}

export function createClayMaterial() {
  return new THREE.MeshStandardMaterial({
    color: 0xcfc7bc,
    metalness: 0.03,
    roughness: 0.92,
  });
}

export function createWireframeMaterial() {
  return new THREE.MeshBasicMaterial({
    color: 0x22d3ee,
    wireframe: true,
    transparent: true,
    opacity: 0.82,
  });
}

export function applyRenderMode(rootGroup, mode, originalMaterialsMap, sharedMats) {
  if (!rootGroup) return;
  rootGroup.traverse((child) => {
    if (!child.isMesh) return;
    if (!originalMaterialsMap.has(child.uuid)) {
      originalMaterialsMap.set(child.uuid, child.material);
    }
    if (mode === 'hologram') {
      child.material = sharedMats.hologram;
    } else if (mode === 'wireframe') {
      child.material = sharedMats.wireframe;
    } else if (mode === 'clay' && sharedMats.clay) {
      child.material = sharedMats.clay;
    } else {
      child.material = originalMaterialsMap.get(child.uuid) || sharedMats.solid;
    }
  });
}

function updateMaterialClip(mat, originalSidesMap, enabled, plane) {
  if (!mat) return;
  if (!originalSidesMap.has(mat.uuid)) {
    originalSidesMap.set(mat.uuid, mat.side);
  }
  const prevEnabled = Boolean(mat.clippingPlanes && mat.clippingPlanes.length > 0);
  mat.clippingPlanes = enabled ? [plane] : [];
  mat.clipShadows = enabled;
  mat.side = enabled ? THREE.DoubleSide : originalSidesMap.get(mat.uuid);
  if (prevEnabled !== enabled) mat.needsUpdate = true;
}

export function applyClippingToGroup(rootGroup, sharedMats, originalSidesMap, { enabled, plane }) {
  if (sharedMats?.hologram?.uniforms) {
    sharedMats.hologram.uniforms.uClipEnabled.value = enabled ? 1.0 : 0.0;
    sharedMats.hologram.uniforms.uClipPlane.value.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
  }
  updateMaterialClip(sharedMats?.solid, originalSidesMap, enabled, plane);
  updateMaterialClip(sharedMats?.clay, originalSidesMap, enabled, plane);
  updateMaterialClip(sharedMats?.wireframe, originalSidesMap, enabled, plane);
  if (!rootGroup) return;
  rootGroup.traverse((child) => {
    if (!child.isMesh) return;
    const mats = Array.isArray(child.material) ? child.material : [child.material];
    mats.forEach((mat) => {
      if (mat && mat !== sharedMats?.hologram) {
        updateMaterialClip(mat, originalSidesMap, enabled, plane);
      }
    });
  });
}

export function computeGeometryMeta(rootGroup) {
  rootGroup.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(rootGroup);
  const size = new THREE.Vector3();
  box.getSize(size);

  let triangles = 0;
  let vertices = 0;
  let meshes = 0;
  rootGroup.traverse((child) => {
    if (!child.isMesh || !child.geometry) return;
    meshes += 1;
    const g = child.geometry;
    const posCount = g.attributes?.position?.count || 0;
    vertices += posCount;
    triangles += g.index ? g.index.count / 3 : posCount / 3;
  });

  const round2 = (n) => Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
  return {
    dimensions: { x: round2(size.x), y: round2(size.y), z: round2(size.z) },
    triangles: Math.round(triangles),
    vertices: Math.round(vertices),
    meshes,
  };
}

/**
 * Generates a small binary STL buffer (40×24×18 mm stepped L-bracket artifact)
 * so the Hologram Lab & Herta vision critique can be tested with one click.
 */
export function createCalibrationStlBuffer() {
  const tris = [];
  const addBox = (x0, y0, z0, x1, y1, z1) => {
    const v = [
      [x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0],
      [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1],
    ];
    const faces = [
      [0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7],
      [0, 1, 5], [0, 5, 4], [2, 3, 7], [2, 7, 6],
      [0, 4, 7], [0, 7, 3], [1, 2, 6], [1, 6, 5],
    ];
    faces.forEach(([a, b, c]) => tris.push([v[a], v[b], v[c]]));
  };
  // Base plate (40x4x24 mm) + vertical rib (8x18x24 mm) + stiffening gusset
  addBox(0, 0, 0, 40, 4, 24);
  addBox(0, 4, 0, 8, 22, 24);
  addBox(8, 4, 9, 26, 12, 15);
  addBox(28, 4, 6, 36, 9, 18);

  const buf = new ArrayBuffer(84 + tris.length * 50);
  const dv = new DataView(buf);
  dv.setUint32(80, tris.length, true);
  let off = 84;
  tris.forEach(([a, b, c]) => {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    dv.setFloat32(off, nx / len, true); dv.setFloat32(off + 4, ny / len, true); dv.setFloat32(off + 8, nz / len, true);
    off += 12;
    [a, b, c].forEach((p) => {
      dv.setFloat32(off, p[0], true); dv.setFloat32(off + 4, p[1], true); dv.setFloat32(off + 8, p[2], true);
      off += 12;
    });
    dv.setUint16(off, 0, true);
    off += 2;
  });
  return buf;
}
