import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  createHologramMaterial, createSolidMaterial, createClayMaterial, createWireframeMaterial,
  applyRenderMode, applyClippingToGroup, computeGeometryMeta,
} from './hologramMaterial.js';
import { computeClipCoordinate, measureDistanceMm, DEFAULT_BUILD_VOLUME } from '../../lib/labGeometry.js';
import { detectOpenEdges } from '../../lib/stlTopology.js';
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

function clearGroup(group) {
  while (group.children.length > 0) {
    const child = group.children[0];
    group.remove(child);
    if (child.geometry) child.geometry.dispose();
    const mats = Array.isArray(child.material) ? child.material : [child.material];
    mats.forEach((m) => m?.dispose?.());
  }
}

function applyMaterialOverride(rootGroup, mat) {
  if (!rootGroup) return;
  rootGroup.traverse((child) => {
    if (child.isMesh) child.material = mat;
  });
}

function buildArmRig() {
  const root = new THREE.Group();
  const baseMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.6, roughness: 0.35 });
  const linkMat = new THREE.MeshStandardMaterial({ color: 0x0e7490, metalness: 0.4, roughness: 0.35, emissive: 0x083344, emissiveIntensity: 0.45 });
  const jointMat = new THREE.MeshStandardMaterial({ color: 0x8b5cf6, metalness: 0.3, roughness: 0.3, emissive: 0x4c1d95, emissiveIntensity: 0.6 });
  const tipMat = new THREE.MeshBasicMaterial({ color: 0x22d3ee });

  const base = new THREE.Mesh(new THREE.CylinderGeometry(18, 22, 10, 24), baseMat);
  base.position.y = 5;
  root.add(base);

  const j1 = new THREE.Group();
  j1.position.set(0, 10, 0);
  const turret = new THREE.Mesh(new THREE.CylinderGeometry(10, 14, 16, 20), linkMat);
  turret.position.y = 8;
  j1.add(turret);
  root.add(j1);

  const j2 = new THREE.Group();
  j2.position.set(0, 16, 0);
  const j2Hub = new THREE.Mesh(new THREE.CylinderGeometry(6, 6, 18, 16), jointMat);
  j2Hub.rotation.x = Math.PI / 2;
  j2.add(j2Hub);
  const upperArm = new THREE.Mesh(new THREE.BoxGeometry(8, 36, 8), linkMat);
  upperArm.position.y = 18;
  j2.add(upperArm);
  j1.add(j2);

  const j3 = new THREE.Group();
  j3.position.set(0, 36, 0);
  const j3Hub = new THREE.Mesh(new THREE.CylinderGeometry(5, 5, 16, 16), jointMat);
  j3Hub.rotation.x = Math.PI / 2;
  j3.add(j3Hub);
  const forearm = new THREE.Mesh(new THREE.BoxGeometry(6, 28, 6), linkMat);
  forearm.position.y = 14;
  j3.add(forearm);
  j2.add(j3);

  const j4 = new THREE.Group();
  j4.position.set(0, 28, 0);
  const wristRoll = new THREE.Mesh(new THREE.CylinderGeometry(4.5, 4.5, 10, 16), linkMat);
  wristRoll.position.y = 5;
  j4.add(wristRoll);
  j3.add(j4);

  const j5 = new THREE.Group();
  j5.position.set(0, 10, 0);
  const j5Hub = new THREE.Mesh(new THREE.CylinderGeometry(4, 4, 12, 16), jointMat);
  j5Hub.rotation.x = Math.PI / 2;
  j5.add(j5Hub);
  const flangeLink = new THREE.Mesh(new THREE.BoxGeometry(5, 10, 5), linkMat);
  flangeLink.position.y = 5;
  j5.add(flangeLink);
  j4.add(j5);

  const j6 = new THREE.Group();
  j6.position.set(0, 10, 0);
  const flange = new THREE.Mesh(new THREE.CylinderGeometry(5.5, 5.5, 4, 16), tipMat);
  flange.position.y = 2;
  j6.add(flange);
  const fingerL = new THREE.Mesh(new THREE.BoxGeometry(1.5, 8, 2), baseMat);
  fingerL.position.set(-3, 7, 0);
  const fingerR = new THREE.Mesh(new THREE.BoxGeometry(1.5, 8, 2), baseMat);
  fingerR.position.set(3, 7, 0);
  j6.add(fingerL, fingerR);
  j5.add(j6);

  return { group: root, joints: { j1, j2, j3, j4, j5, j6 } };
}

function findNamedJointNodes(rootGroup) {
  const map = {};
  if (!rootGroup) return map;
  rootGroup.traverse((child) => {
    const m = String(child.name || '').trim().match(/^(?:j|joint)[_-]?([1-6])$/i);
    if (m) map[`j${m[1]}`] = child;
  });
  return map;
}

const DEG2RAD = Math.PI / 180;

export function ThreeViewport({
  model = null,
  buffer = null,
  loadSeq = 0,
  compareModel = null,
  compareBuffer = null,
  compareLoadSeq = 0,
  rev1Visible = true,
  rev2Visible = true,
  rev1Opacity = 0.35,
  rev2Opacity = 0.92,
  replayJoints = null,
  readOnly = false,
  renderMode = 'hologram',
  autoRotate = true,
  gridVisible = true,
  resetCameraTick = 0,
  clipEnabled = false,
  clipAxis = 'y',
  clipPercent = 50,
  envelopeVisible = false,
  buildEnvelope = DEFAULT_BUILD_VOLUME,
  envelopeExceeds = false,
  measureMode = false,
  showOpenEdges = false,
  pinMode = false,
  pins = [],
  onDropPin = null,
  measureClearTick = 0,
}) {
  const hostRef = useRef(null);
  const stateRef = useRef(null);
  const renderModeRef = useRef(renderMode);
  renderModeRef.current = renderMode;
  const clipEnabledRef = useRef(clipEnabled);
  clipEnabledRef.current = clipEnabled;
  const clipAxisRef = useRef(clipAxis);
  clipAxisRef.current = clipAxis;
  const clipPercentRef = useRef(clipPercent);
  clipPercentRef.current = clipPercent;
  const measureModeRef = useRef(measureMode);
  measureModeRef.current = measureMode;
  const pinModeRef = useRef(pinMode);
  pinModeRef.current = pinMode;
  const onDropPinRef = useRef(onDropPin);
  onDropPinRef.current = onDropPin;
  const showOpenEdgesRef = useRef(showOpenEdges);
  showOpenEdgesRef.current = showOpenEdges;
  const modelNameRef = useRef(model?.name || '');
  modelNameRef.current = model?.name || '';
  const modelMetaRef = useRef(model?.meta || null);
  modelMetaRef.current = model?.meta || null;
  const compareActiveRef = useRef(Boolean(compareBuffer));
  compareActiveRef.current = Boolean(compareBuffer);

  const syncClipPlane = (st) => {
    if (!st) return;
    const enabled = Boolean(clipEnabledRef.current);
    const axis = clipAxisRef.current;
    const pct = clipPercentRef.current;
    const bounds = st.modelBounds;
    const cutCoord = bounds ? computeClipCoordinate(axis, pct, bounds) : 0;

    if (axis === 'x') st.clipPlane.set(new THREE.Vector3(-1, 0, 0), cutCoord);
    else if (axis === 'z') st.clipPlane.set(new THREE.Vector3(0, 0, -1), cutCoord);
    else st.clipPlane.set(new THREE.Vector3(0, -1, 0), cutCoord);

    applyClippingToGroup(st.rootGroup, st.sharedMats, st.originalSides, {
      enabled,
      plane: st.clipPlane,
    });
    if (st.compareGroup) {
      applyClippingToGroup(st.compareGroup, st.sharedMats, st.originalSides, {
        enabled,
        plane: st.clipPlane,
      });
    }

    if (enabled && bounds) {
      const size = new THREE.Vector3();
      const center = new THREE.Vector3();
      bounds.getSize(size);
      bounds.getCenter(center);
      const pad = Math.max(4, Math.max(size.x, size.y, size.z) * 0.14);
      const w = axis === 'x' ? size.z + pad : size.x + pad;
      const h = axis === 'y' ? size.z + pad : size.y + pad;

      clearGroup(st.clipVisual);
      const planeGeo = new THREE.PlaneGeometry(Math.max(1, w), Math.max(1, h));
      const fillMat = new THREE.MeshBasicMaterial({
        color: 0x22d3ee,
        transparent: true,
        opacity: 0.08,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const outlineGeo = new THREE.EdgesGeometry(planeGeo);
      const outlineMat = new THREE.LineBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.78 });
      const mesh = new THREE.Mesh(planeGeo, fillMat);
      const line = new THREE.LineSegments(outlineGeo, outlineMat);
      st.clipVisual.add(mesh, line);

      if (axis === 'y') {
        st.clipVisual.rotation.set(-Math.PI / 2, 0, 0);
        st.clipVisual.position.set(center.x, cutCoord, center.z);
      } else if (axis === 'x') {
        st.clipVisual.rotation.set(0, Math.PI / 2, 0);
        st.clipVisual.position.set(cutCoord, center.y, center.z);
      } else {
        st.clipVisual.rotation.set(0, 0, 0);
        st.clipVisual.position.set(center.x, center.y, cutCoord);
      }
      st.clipVisual.visible = true;
      if (!readOnly) labActions.setClipCoordMm(cutCoord);
    } else {
      st.clipVisual.visible = false;
    }
  };

  const rebuildMeasurementVisuals = (st) => {
    clearGroup(st.measureGroup);
    if (!st.measurePoints.length) return;
    const size = new THREE.Vector3();
    if (st.modelBounds) st.modelBounds.getSize(size);
    const maxDim = Math.max(size.x, size.y, size.z, 10);
    const radius = Math.max(0.35, Math.min(4, maxDim * 0.015));

    st.measurePoints.forEach((pt, idx) => {
      const geo = new THREE.SphereGeometry(radius, 14, 14);
      const mat = new THREE.MeshBasicMaterial({
        color: idx === 0 ? 0x22d3ee : 0xeab308,
        depthTest: false,
        transparent: true,
        opacity: 0.95,
      });
      const sphere = new THREE.Mesh(geo, mat);
      sphere.position.copy(pt);
      sphere.renderOrder = 999;
      st.measureGroup.add(sphere);
    });

    if (st.measurePoints.length === 2) {
      const lineGeo = new THREE.BufferGeometry().setFromPoints(st.measurePoints);
      const lineMat = new THREE.LineBasicMaterial({
        color: 0xeab308,
        depthTest: false,
        transparent: true,
        opacity: 0.98,
      });
      const line = new THREE.Line(lineGeo, lineMat);
      line.renderOrder = 999;
      st.measureGroup.add(line);
    }
  };

  // Initialize Three.js scene once
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return undefined;

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true, // Required so canvas.toDataURL captures rendered pixels
    });
    renderer.localClippingEnabled = true;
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

    const clipPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 0);
    const clipVisual = new THREE.Group();
    clipVisual.visible = false;
    scene.add(clipVisual);

    const envelopeGroup = new THREE.Group();
    envelopeGroup.visible = envelopeVisible;
    scene.add(envelopeGroup);

    const measureGroup = new THREE.Group();
    scene.add(measureGroup);

    const openEdgesGroup = new THREE.Group();
    openEdgesGroup.visible = Boolean(showOpenEdgesRef.current);
    scene.add(openEdgesGroup);

    const pinsGroup = new THREE.Group();
    scene.add(pinsGroup);

    const sharedMats = {
      hologram: createHologramMaterial(),
      solid: createSolidMaterial(),
      clay: createClayMaterial(),
      wireframe: createWireframeMaterial(),
      rev1Diff: new THREE.MeshBasicMaterial({
        color: 0xf43f5e,
        wireframe: true,
        transparent: true,
        opacity: rev1Opacity,
      }),
      rev2Diff: new THREE.MeshStandardMaterial({
        color: 0x22d3ee,
        metalness: 0.2,
        roughness: 0.4,
        transparent: rev2Opacity < 0.99,
        opacity: rev2Opacity,
      }),
    };
    const sharedSet = new Set(Object.values(sharedMats));
    const originalMats = new Map();
    const originalSides = new Map();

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
      camera.up.set(0, 1, 0);
      controls.target.set(0, size.y / 2, 0);
      controls.update();

      const gridSpan = Math.max(60, Math.ceil(Math.max(size.x, size.z) * 2.5 / 10) * 10);
      grid.scale.setScalar(gridSpan / 120);
    };

    const st = {
      renderer, scene, camera, controls, grid, sharedMats, sharedSet,
      originalMats, originalSides,
      rootGroup: null,
      compareGroup: null,
      primaryOffset: null,
      armRigGroup: null,
      armJoints: null,
      modelBounds: null,
      clipPlane, clipVisual, envelopeGroup, measureGroup, openEdgesGroup, pinsGroup, measurePoints: [],
      fitCamera,
    };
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

    // 2-Point Distance Ruler & Spatial Pin raycast click handling (ignore OrbitControls drags >= 5px)
    const raycaster = new THREE.Raycaster();
    const pointerDown = { x: 0, y: 0, active: false };

    const onPointerDown = (e) => {
      if (e.button !== 0 || (!measureModeRef.current && !pinModeRef.current) || readOnly) {
        pointerDown.active = false;
        return;
      }
      pointerDown.x = e.clientX;
      pointerDown.y = e.clientY;
      pointerDown.active = true;
    };

    const onPointerUp = (e) => {
      if (!pointerDown.active || (!measureModeRef.current && !pinModeRef.current) || !st.rootGroup || readOnly) return;
      pointerDown.active = false;
      if (Math.hypot(e.clientX - pointerDown.x, e.clientY - pointerDown.y) >= 5) return;

      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const ndc = new THREE.Vector2(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1,
      );
      raycaster.setFromCamera(ndc, camera);
      const hits = raycaster.intersectObject(st.rootGroup, true);
      const validHit = hits.find((h) => (
        !clipEnabledRef.current || st.clipPlane.distanceToPoint(h.point) >= -1e-4
      ));
      if (!validHit) return;

      const round2 = (n) => Math.round(n * 100) / 100;
      const pt = validHit.point.clone();

      if (pinModeRef.current) {
        onDropPinRef.current?.({ x: round2(pt.x), y: round2(pt.y), z: round2(pt.z) });
        return;
      }

      if (st.measurePoints.length >= 2) {
        st.measurePoints = [pt];
      } else {
        st.measurePoints = [...st.measurePoints, pt];
      }
      rebuildMeasurementVisuals(st);

      const plainPts = st.measurePoints.map((v) => ({ x: round2(v.x), y: round2(v.y), z: round2(v.z) }));
      const result = plainPts.length === 2 ? measureDistanceMm(plainPts[0], plainPts[1]) : null;
      labActions.setMeasureState(plainPts, result);
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    const clock = new THREE.Clock();
    let raf = 0;
    const animate = () => {
      raf = requestAnimationFrame(animate);
      sharedMats.hologram.uniforms.uTime.value = clock.getElapsedTime();
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    if (!readOnly) {
      labActions.registerCapture(() => {
        renderer.render(scene, camera);
        return renderer.domElement.toDataURL('image/png');
      });

      labActions.registerTriViewCapture(() => {
        const bounds = st.modelBounds || (st.rootGroup ? new THREE.Box3().setFromObject(st.rootGroup) : null);
        const size = new THREE.Vector3(40, 40, 40);
        const center = new THREE.Vector3(0, 20, 0);
        if (bounds) {
          bounds.getSize(size);
          bounds.getCenter(center);
        }
        const maxDim = Math.max(size.x, size.y, size.z, 1);
        const dist = maxDim * 1.95;

        const panel = 400;
        const headerH = 36;
        const composite = document.createElement('canvas');
        composite.width = panel * 3;
        composite.height = panel + headerH;
        const ctx = composite.getContext('2d');
        if (!ctx) return null;

        ctx.fillStyle = '#09090f';
        ctx.fillRect(0, 0, composite.width, composite.height);

        const savedPos = camera.position.clone();
        const savedQuat = camera.quaternion.clone();
        const savedUp = camera.up.clone();
        const savedAspect = camera.aspect;
        const savedTarget = controls.target.clone();
        const savedAutoRotate = controls.autoRotate;
        const origW = Math.max(1, host.clientWidth);
        const origH = Math.max(1, host.clientHeight);

        const poses = [
          { label: 'ISOMETRIC', pos: new THREE.Vector3(center.x + dist * 0.78, center.y + dist * 0.58, center.z + dist * 0.85), up: new THREE.Vector3(0, 1, 0) },
          { label: 'TOP VIEW', pos: new THREE.Vector3(center.x, center.y + dist * 1.25, center.z + 0.001), up: new THREE.Vector3(0, 0, -1) },
          { label: 'SIDE VIEW', pos: new THREE.Vector3(center.x + dist * 1.25, center.y, center.z), up: new THREE.Vector3(0, 1, 0) },
        ];

        try {
          controls.autoRotate = false;
          renderer.setSize(panel, panel, false);
          camera.aspect = 1;
          camera.updateProjectionMatrix();

          poses.forEach((p, idx) => {
            camera.up.copy(p.up);
            camera.position.copy(p.pos);
            controls.target.copy(center);
            camera.lookAt(center);
            camera.updateMatrixWorld(true);
            renderer.render(scene, camera);

            const xOff = idx * panel;
            ctx.drawImage(renderer.domElement, xOff, headerH, panel, panel);

            ctx.fillStyle = 'rgba(14, 14, 24, 0.96)';
            ctx.fillRect(xOff, 0, panel, headerH);
            ctx.fillStyle = '#22d3ee';
            ctx.font = 'bold 13px "JetBrains Mono", monospace';
            ctx.fillText(p.label, xOff + 14, 23);

            if (idx > 0) {
              ctx.strokeStyle = 'rgba(139, 92, 246, 0.45)';
              ctx.lineWidth = 1;
              ctx.beginPath();
              ctx.moveTo(xOff, 0);
              ctx.lineTo(xOff, composite.height);
              ctx.stroke();
            }
          });

          const m = modelMetaRef.current;
          const footer = m?.dimensions
            ? `${modelNameRef.current || 'Model'}  |  ${m.dimensions.x} × ${m.dimensions.y} × ${m.dimensions.z} mm`
            : modelNameRef.current || 'Tri-View Capture';
          ctx.fillStyle = 'rgba(9, 9, 15, 0.78)';
          ctx.fillRect(0, composite.height - 24, composite.width, 24);
          ctx.fillStyle = '#cbd5e1';
          ctx.font = '11px "JetBrains Mono", monospace';
          ctx.fillText(footer, 14, composite.height - 8);
        } finally {
          camera.position.copy(savedPos);
          camera.quaternion.copy(savedQuat);
          camera.up.copy(savedUp);
          camera.aspect = savedAspect;
          camera.updateProjectionMatrix();
          controls.target.copy(savedTarget);
          controls.autoRotate = savedAutoRotate;
          controls.update();
          renderer.setSize(origW, origH, false);
          renderer.domElement.style.width = '100%';
          renderer.domElement.style.height = '100%';
          renderer.render(scene, camera);
        }

        return composite.toDataURL('image/png');
      });
    }

    return () => {
      if (!readOnly) {
        labActions.registerCapture(null);
        labActions.registerTriViewCapture(null);
      }
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      cancelAnimationFrame(raf);
      ro.disconnect();
      if (st.rootGroup) disposeObjectTree(st.rootGroup, sharedSet);
      if (st.compareGroup) disposeObjectTree(st.compareGroup, sharedSet);
      if (st.armRigGroup) disposeObjectTree(st.armRigGroup, sharedSet);
      clearGroup(clipVisual);
      clearGroup(envelopeGroup);
      clearGroup(measureGroup);
      clearGroup(openEdgesGroup);
      clearGroup(pinsGroup);
      sharedMats.hologram.dispose();
      sharedMats.solid.dispose();
      sharedMats.clay.dispose();
      sharedMats.wireframe.dispose();
      sharedMats.rev1Diff.dispose();
      sharedMats.rev2Diff.dispose();
      grid.geometry.dispose();
      grid.material.dispose();
      controls.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === host) host.removeChild(renderer.domElement);
      stateRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Load primary Rev 1 model buffer whenever active model/buffer/loadSeq changes
  useEffect(() => {
    const st = stateRef.current;
    if (!st) return undefined;

    let cancelled = false;
    const clearCurrent = () => {
      if (st.rootGroup) {
        st.scene.remove(st.rootGroup);
        disposeObjectTree(st.rootGroup, st.sharedSet);
        st.rootGroup = null;
        st.modelBounds = null;
        st.primaryOffset = null;
        st.originalMats.clear();
      }
      st.measurePoints = [];
      clearGroup(st.measureGroup);
      clearGroup(st.openEdgesGroup);
    };

    if (!model || !buffer) {
      clearCurrent();
      return undefined;
    }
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
      const offset = new THREE.Vector3(center.x, box.min.y, center.z);
      st.primaryOffset = offset;
      rawObj.position.sub(offset);

      const wrapper = new THREE.Group();
      wrapper.add(rawObj);
      st.rootGroup = wrapper;
      st.scene.add(wrapper);
      wrapper.updateMatrixWorld(true);
      st.modelBounds = new THREE.Box3().setFromObject(wrapper);

      // Scan triangle edges across meshes for open boundaries / non-manifold holes
      let openEdgeCount = 0;
      let boundaryEdgeCount = 0;
      let nonManifoldEdgeCount = 0;
      const allSegs = [];
      const tmpV = new THREE.Vector3();
      wrapper.traverse((child) => {
        if (!child.isMesh || !child.geometry?.attributes?.position) return;
        const posAttr = child.geometry.attributes.position;
        const worldPos = new Float32Array(posAttr.count * 3);
        for (let vi = 0; vi < posAttr.count; vi += 1) {
          tmpV.fromBufferAttribute(posAttr, vi).applyMatrix4(child.matrixWorld);
          worldPos[vi * 3] = tmpV.x;
          worldPos[vi * 3 + 1] = tmpV.y;
          worldPos[vi * 3 + 2] = tmpV.z;
        }
        const idxArr = child.geometry.index ? child.geometry.index.array : null;
        const res = detectOpenEdges(worldPos, idxArr, 1e-3);
        openEdgeCount += res.openEdgeCount;
        boundaryEdgeCount += res.boundaryEdgeCount;
        nonManifoldEdgeCount += res.nonManifoldEdgeCount;
        if (res.segmentPositions.length > 0) allSegs.push(res.segmentPositions);
      });
      if (allSegs.length > 0) {
        const totalLen = allSegs.reduce((acc, a) => acc + a.length, 0);
        const merged = new Float32Array(totalLen);
        let cursor = 0;
        allSegs.forEach((a) => {
          merged.set(a, cursor);
          cursor += a.length;
        });
        const edgeGeo = new THREE.BufferGeometry();
        edgeGeo.setAttribute('position', new THREE.BufferAttribute(merged, 3));
        const edgeMat = new THREE.LineBasicMaterial({ color: 0xff2bd6, depthTest: false, transparent: true, opacity: 0.95 });
        const edgeLines = new THREE.LineSegments(edgeGeo, edgeMat);
        edgeLines.renderOrder = 998;
        st.openEdgesGroup.add(edgeLines);
      }
      st.openEdgesGroup.visible = Boolean(showOpenEdgesRef.current);

      const enrichedMeta = {
        ...meta,
        openEdgeCount,
        boundaryEdgeCount,
        nonManifoldEdgeCount,
        isWatertight: openEdgeCount === 0,
      };

      applyRenderMode(wrapper, renderModeRef.current, st.originalMats, st.sharedMats);
      if (compareActiveRef.current) {
        applyMaterialOverride(wrapper, st.sharedMats.rev1Diff);
      }
      wrapper.visible = rev1Visible;
      syncClipPlane(st);
      st.fitCamera(wrapper);
      if (!readOnly) labActions.reportComputedMeta(model.id, enrichedMeta);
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
            if (!cancelled && !readOnly) labActions.reportError(`GLTF parse failed: ${err?.message || err}`);
          },
        );
      }
    } catch (err) {
      if (!cancelled && !readOnly) labActions.reportError(`Failed to parse ${model.name}: ${err?.message || err}`);
    }

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model?.id, buffer, loadSeq]);

  // Load Rev 2 comparison overlay aligned on the exact same origin offset
  useEffect(() => {
    const st = stateRef.current;
    if (!st) return undefined;

    let cancelled = false;
    const clearCompareGroup = () => {
      if (st.compareGroup) {
        st.scene.remove(st.compareGroup);
        disposeObjectTree(st.compareGroup, st.sharedSet);
        st.compareGroup = null;
      }
    };

    clearCompareGroup();
    if (!compareModel || !compareBuffer) {
      if (st.rootGroup) {
        applyRenderMode(st.rootGroup, renderModeRef.current, st.originalMats, st.sharedMats);
        st.rootGroup.visible = true;
        syncClipPlane(st);
      }
      return undefined;
    }

    const mountCompare = (rawObj) => {
      if (cancelled || stateRef.current !== st) {
        disposeObjectTree(rawObj, st.sharedSet);
        return;
      }
      clearCompareGroup();
      if (st.primaryOffset) {
        rawObj.position.sub(st.primaryOffset);
      } else {
        const box = new THREE.Box3().setFromObject(rawObj);
        const center = new THREE.Vector3();
        box.getCenter(center);
        rawObj.position.set(-center.x, -box.min.y, -center.z);
      }

      const wrapper = new THREE.Group();
      wrapper.add(rawObj);
      applyMaterialOverride(wrapper, st.sharedMats.rev2Diff);
      wrapper.visible = rev2Visible;
      st.compareGroup = wrapper;
      st.scene.add(wrapper);
      wrapper.updateMatrixWorld(true);

      if (st.rootGroup) {
        // Ensure original mats are cached before overriding with translucent red wireframe
        applyRenderMode(st.rootGroup, renderModeRef.current, st.originalMats, st.sharedMats);
        applyMaterialOverride(st.rootGroup, st.sharedMats.rev1Diff);
        st.rootGroup.visible = rev1Visible;
      } else {
        st.modelBounds = new THREE.Box3().setFromObject(wrapper);
        st.fitCamera(wrapper);
      }
      syncClipPlane(st);
    };

    try {
      if (compareModel.format === 'stl') {
        const loader = new STLLoader();
        const geometry = loader.parse(compareBuffer.slice(0));
        geometry.computeVertexNormals();
        const mesh = new THREE.Mesh(geometry, st.sharedMats.rev2Diff);
        mountCompare(mesh);
      } else {
        const loader = new GLTFLoader();
        loader.parse(
          compareBuffer.slice(0),
          '',
          (gltf) => mountCompare(gltf.scene),
          (err) => {
            if (!cancelled && !readOnly) labActions.reportError(`Compare GLTF parse failed: ${err?.message || err}`);
          },
        );
      }
    } catch (err) {
      if (!cancelled && !readOnly) labActions.reportError(`Failed to parse Rev 2 ${compareModel.name}: ${err?.message || err}`);
    }

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [compareModel?.name, compareBuffer, compareLoadSeq]);

  // Sync Rev 1 / Rev 2 visibility and opacity
  useEffect(() => {
    const st = stateRef.current;
    if (!st) return;
    st.sharedMats.rev1Diff.opacity = rev1Opacity;
    const isTrans = rev2Opacity < 0.99;
    if (st.sharedMats.rev2Diff.transparent !== isTrans) {
      st.sharedMats.rev2Diff.transparent = isTrans;
      st.sharedMats.rev2Diff.needsUpdate = true;
    }
    st.sharedMats.rev2Diff.opacity = rev2Opacity;
    if (st.rootGroup) {
      st.rootGroup.visible = compareBuffer ? Boolean(rev1Visible) : true;
    }
    if (st.compareGroup) {
      st.compareGroup.visible = Boolean(rev2Visible);
    }
  }, [rev1Visible, rev2Visible, rev1Opacity, rev2Opacity, compareBuffer]);

  // Animate 6-DOF joints from Black-Box Telemetry Replay
  useEffect(() => {
    const st = stateRef.current;
    if (!st) return;
    const hasJoints = Boolean(replayJoints && typeof replayJoints === 'object' && Object.keys(replayJoints).length > 0);
    if (!hasJoints) {
      if (st.armRigGroup) st.armRigGroup.visible = false;
      return;
    }

    const named = findNamedJointNodes(st.rootGroup);
    const matchedKeys = Object.keys(named);
    if (matchedKeys.length > 0) {
      if (st.armRigGroup) st.armRigGroup.visible = false;
      matchedKeys.forEach((k) => {
        const deg = Number(replayJoints[k]);
        if (!Number.isFinite(deg)) return;
        const axis = (k === 'j2' || k === 'j3' || k === 'j5') ? 'z' : 'y';
        named[k].rotation[axis] = deg * DEG2RAD;
      });
      return;
    }

    if (!st.armRigGroup) {
      const rig = buildArmRig();
      st.armRigGroup = rig.group;
      st.armJoints = rig.joints;
      st.scene.add(rig.group);
      if (!st.rootGroup && !st.compareGroup) {
        st.fitCamera(rig.group);
      }
    }
    st.armRigGroup.visible = true;
    const axisMap = { j1: 'y', j2: 'z', j3: 'z', j4: 'y', j5: 'z', j6: 'y' };
    Object.entries(axisMap).forEach(([k, axis]) => {
      const deg = Number(replayJoints[k]);
      if (st.armJoints[k] && Number.isFinite(deg)) {
        st.armJoints[k].rotation[axis] = deg * DEG2RAD;
      }
    });
  }, [replayJoints]);

  useEffect(() => {
    const st = stateRef.current;
    if (st?.rootGroup && !compareActiveRef.current) {
      applyRenderMode(st.rootGroup, renderMode, st.originalMats, st.sharedMats);
      syncClipPlane(st);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [renderMode]);

  useEffect(() => {
    syncClipPlane(stateRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clipEnabled, clipAxis, clipPercent]);

  useEffect(() => {
    const st = stateRef.current;
    if (!st) return;
    st.envelopeGroup.visible = envelopeVisible;
    clearGroup(st.envelopeGroup);
    if (!envelopeVisible) return;

    const ex = Math.max(10, Number(buildEnvelope?.x) || DEFAULT_BUILD_VOLUME.x);
    const ey = Math.max(10, Number(buildEnvelope?.y) || DEFAULT_BUILD_VOLUME.y);
    const ez = Math.max(10, Number(buildEnvelope?.z) || DEFAULT_BUILD_VOLUME.z);
    const lineColor = envelopeExceeds ? 0xf43f5e : 0x22d3ee;

    const boxGeo = new THREE.BoxGeometry(ex, ey, ez);
    const edges = new THREE.EdgesGeometry(boxGeo);
    boxGeo.dispose();
    const wire = new THREE.LineSegments(
      edges,
      new THREE.LineBasicMaterial({ color: lineColor, transparent: true, opacity: envelopeExceeds ? 0.85 : 0.45 }),
    );
    wire.position.set(0, ey / 2, 0);
    st.envelopeGroup.add(wire);

    const bedGeo = new THREE.PlaneGeometry(ex, ez);
    const bed = new THREE.Mesh(
      bedGeo,
      new THREE.MeshBasicMaterial({
        color: lineColor,
        transparent: true,
        opacity: envelopeExceeds ? 0.08 : 0.04,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    bed.rotation.x = -Math.PI / 2;
    bed.position.set(0, 0.05, 0);
    st.envelopeGroup.add(bed);
  }, [envelopeVisible, buildEnvelope?.x, buildEnvelope?.y, buildEnvelope?.z, envelopeExceeds]);

  useEffect(() => {
    const st = stateRef.current;
    if (!st || !measureClearTick) return;
    st.measurePoints = [];
    clearGroup(st.measureGroup);
  }, [measureClearTick]);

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
    if (st?.openEdgesGroup) st.openEdgesGroup.visible = Boolean(showOpenEdges);
  }, [showOpenEdges]);

  useEffect(() => {
    const st = stateRef.current;
    if (!st?.pinsGroup) return;
    clearGroup(st.pinsGroup);
    if (!Array.isArray(pins) || pins.length === 0) return;
    const size = new THREE.Vector3(40, 40, 40);
    if (st.modelBounds) st.modelBounds.getSize(size);
    const maxDim = Math.max(size.x, size.y, size.z, 10);
    const radius = Math.max(0.55, Math.min(4.5, maxDim * 0.022));
    pins.forEach((pin) => {
      const geo = new THREE.SphereGeometry(radius, 14, 14);
      const mat = new THREE.MeshBasicMaterial({
        color: 0xe879f9,
        depthTest: false,
        transparent: true,
        opacity: 0.95,
      });
      const sphere = new THREE.Mesh(geo, mat);
      sphere.position.set(Number(pin.x) || 0, Number(pin.y) || 0, Number(pin.z) || 0);
      sphere.renderOrder = 1000;
      st.pinsGroup.add(sphere);
    });
  }, [pins, model?.id, loadSeq]);

  useEffect(() => {
    const st = stateRef.current;
    if (resetCameraTick) {
      const target = st?.rootGroup || st?.compareGroup || st?.armRigGroup;
      if (target) st.fitCamera(target);
    }
  }, [resetCameraTick]);

  return (
    <div
      ref={hostRef}
      className={`w-full h-full ${(measureMode || pinMode) && !readOnly ? 'cursor-crosshair' : ''}`}
    />
  );
}
