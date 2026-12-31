import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  createHologramMaterial, createSolidMaterial, createWireframeMaterial,
  applyRenderMode, computeGeometryMeta,
} from './hologramMaterial.js';
import { labActions } from '../../store/labStore.js';

function disposeObjectTree(obj, sharedSet) {
  obj.traverse((child) => {
    if (child.geometry) child.geometry.dispose();
    const mats = Array.isArray(child.material) ? child.material : [child.material];
    mats.forEach((m) => {
      if (m && !sharedSet.has(m)) m.dispose?.();
    });
  });
}

export function ThreeViewport({ model, buffer, loadSeq, renderMode, autoRotate, gridVisible, resetCameraTick }) {
  const hostRef = useRef(null);
  const stateRef = useRef(null);
  const renderModeRef = useRef(renderMode);
  renderModeRef.current = renderMode;

  // Initialize Three.js scene once
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return undefined;

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true, // Required so canvas.toDataURL captures rendered pixels
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(0x09090f, 1);
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 5000);
    camera.position.set(60, 45, 70);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.autoRotate = autoRotate;
    controls.autoRotateSpeed = 1.4;

    // 3-point Herta studio lighting + soft hemisphere fill for Solid DFM readability
    scene.add(new THREE.HemisphereLight(0xe2e8f0, 0x1e1b4b, 0.35));
    scene.add(new THREE.AmbientLight(0xffffff, 0.55));
    const keyLight = new THREE.DirectionalLight(0xfff7ed, 1.15);
    keyLight.position.set(80, 120, 90);
    scene.add(keyLight);
    const rimCyan = new THREE.DirectionalLight(0x22d3ee, 0.9);
    rimCyan.position.set(-90, 50, -60);
    scene.add(rimCyan);
    const fillViolet = new THREE.DirectionalLight(0x8b5cf6, 0.65);
    fillViolet.position.set(40, -30, -80);
    scene.add(fillViolet);

    const grid = new THREE.GridHelper(120, 24, 0x22d3ee, 0x2e2252);
    grid.material.opacity = 0.35;
    grid.material.transparent = true;
    grid.visible = gridVisible;
    scene.add(grid);

    const sharedMats = {
      hologram: createHologramMaterial(),
      solid: createSolidMaterial(),
      wireframe: createWireframeMaterial(),
    };
    const sharedSet = new Set(Object.values(sharedMats));
    const originalMats = new Map();

    const fitCamera = (root) => {
      const box = new THREE.Box3().setFromObject(root);
      const size = new THREE.Vector3();
      box.getSize(size);
      const maxDim = Math.max(size.x, size.y, size.z, 1);
      const dist = maxDim * 1.9;
      camera.near = Math.max(0.01, maxDim / 500);
      camera.far = Math.max(2000, maxDim * 30);
      camera.updateProjectionMatrix();
      camera.position.set(dist * 0.85, dist * 0.62, dist * 0.95);
      controls.target.set(0, size.y / 2, 0);
      controls.update();

      const gridSpan = Math.max(60, Math.ceil(Math.max(size.x, size.z) * 2.5 / 10) * 10);
      grid.scale.setScalar(gridSpan / 120);
    };

    const st = { renderer, scene, camera, controls, grid, sharedMats, sharedSet, originalMats, rootGroup: null, fitCamera };
    stateRef.current = st;

    const resize = () => {
      const w = Math.max(1, host.clientWidth);
      const h = Math.max(1, host.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(host);

    const clock = new THREE.Clock();
    let raf = 0;
    const animate = () => {
      raf = requestAnimationFrame(animate);
      sharedMats.hologram.uniforms.uTime.value = clock.getElapsedTime();
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    labActions.registerCapture(() => {
      renderer.render(scene, camera);
      return renderer.domElement.toDataURL('image/png');
    });

    return () => {
      labActions.registerCapture(null);
      cancelAnimationFrame(raf);
      ro.disconnect();
      if (st.rootGroup) disposeObjectTree(st.rootGroup, sharedSet);
      sharedMats.hologram.dispose();
      sharedMats.solid.dispose();
      sharedMats.wireframe.dispose();
      grid.geometry.dispose();
      grid.material.dispose();
      controls.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === host) host.removeChild(renderer.domElement);
      stateRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Load model buffer whenever active model/buffer/loadSeq changes
  useEffect(() => {
    const st = stateRef.current;
    if (!st || !model || !buffer) return undefined;

    let cancelled = false;
    const clearCurrent = () => {
      if (st.rootGroup) {
        st.scene.remove(st.rootGroup);
        disposeObjectTree(st.rootGroup, st.sharedSet);
        st.rootGroup = null;
        st.originalMats.clear();
      }
    };
    clearCurrent();

    const mountGroup = (rawObj) => {
      if (cancelled || stateRef.current !== st) {
        disposeObjectTree(rawObj, st.sharedSet);
        return;
      }
      clearCurrent();
      // Measure true 1:1 CAD dimensions (mm) BEFORE shifting to grid origin
      const meta = computeGeometryMeta(rawObj);
      const box = new THREE.Box3().setFromObject(rawObj);
      const center = new THREE.Vector3();
      box.getCenter(center);
      rawObj.position.x -= center.x;
      rawObj.position.z -= center.z;
      rawObj.position.y -= box.min.y;

      const wrapper = new THREE.Group();
      wrapper.add(rawObj);
      st.rootGroup = wrapper;
      st.scene.add(wrapper);
      applyRenderMode(wrapper, renderModeRef.current, st.originalMats, st.sharedMats);
      st.fitCamera(wrapper);
      labActions.reportComputedMeta(model.id, meta);
    };

    try {
      if (model.format === 'stl') {
        const loader = new STLLoader();
        const geometry = loader.parse(buffer.slice(0));
        geometry.computeVertexNormals();
        const mesh = new THREE.Mesh(geometry, st.sharedMats.solid.clone());
        mountGroup(mesh);
      } else {
        const loader = new GLTFLoader();
        loader.parse(
          buffer.slice(0),
          '',
          (gltf) => mountGroup(gltf.scene),
          (err) => {
            if (!cancelled) labActions.reportError(`GLTF parse failed: ${err?.message || err}`);
          },
        );
      }
    } catch (err) {
      if (!cancelled) labActions.reportError(`Failed to parse ${model.name}: ${err?.message || err}`);
    }

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model?.id, buffer, loadSeq]);

  useEffect(() => {
    const st = stateRef.current;
    if (st?.rootGroup) applyRenderMode(st.rootGroup, renderMode, st.originalMats, st.sharedMats);
  }, [renderMode]);

  useEffect(() => {
    const st = stateRef.current;
    if (st) st.controls.autoRotate = autoRotate;
  }, [autoRotate]);

  useEffect(() => {
    const st = stateRef.current;
    if (st) st.grid.visible = gridVisible;
  }, [gridVisible]);

  useEffect(() => {
    const st = stateRef.current;
    if (resetCameraTick && st?.rootGroup) st.fitCamera(st.rootGroup);
  }, [resetCameraTick]);

  return <div ref={hostRef} className="w-full h-full" />;
}
