import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  X,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Move,
  RotateCw,
  Grid3x3,
  Box,
} from 'lucide-react';
import { rotateCadToWebGLPositions } from '../utils/quotePricing';

function hasWebGLSupport() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  try {
    const testCanvas = document.createElement('canvas');
    return Boolean(
      testCanvas.getContext('webgl2') ||
        testCanvas.getContext('webgl') ||
        testCanvas.getContext('experimental-webgl')
    );
  } catch {
    return false;
  }
}

/**
 * Builds a centered, Y-up Three.js BufferGeometry seated flush at Y = 0 and normalized to a ~2.2 unit max span.
 */
function buildNormalizedBufferGeometry(meshPositions) {
  const geometry = new THREE.BufferGeometry();
  if (!meshPositions || meshPositions.length < 9) {
    return { geometry, heightUnits: 1.5, maxDim: 2 };
  }

  geometry.setAttribute(
    'position',
    new THREE.BufferAttribute(new Float32Array(meshPositions), 3)
  );
  geometry.computeBoundingBox();

  const box = geometry.boundingBox;
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const maxSpan = Math.max(0.001, size.x, size.y, size.z);
  const scale = 2.2 / maxSpan;

  geometry.translate(-center.x, -box.min.y, -center.z);
  geometry.scale(scale, scale, scale);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();

  const scaledBox = geometry.boundingBox;
  return {
    geometry,
    heightUnits: Math.max(0.1, scaledBox.max.y),
    scaleToUnits: scale,
    rawSizeMm: { x: size.x, y: size.z, z: size.y },
    maxDim: 2.2,
  };
}

function getSolidMaterialOptions(colorHex, wireframe) {
  const hex = (colorHex || '#18181B').toLowerCase();
  const isVeryDark = hex === '#18181b' || hex === '#1e293b';
  const isVeryLight = hex === '#fafafa' || hex === '#f8fafc';
  let roughness = 0.4;
  if (isVeryDark) {
    roughness = 0.36;
  } else if (isVeryLight) {
    roughness = 0.48;
  }

  return {
    color: new THREE.Color(hex),
    roughness,
    metalness: isVeryDark ? 0.14 : 0.06,
    wireframe: Boolean(wireframe),
    side: THREE.DoubleSide,
  };
}

export function MeshPreviewCanvas({
  meshPositions,
  colorHex = '#18181B',
  wireframe = false,
  interactive = false,
  autoRotate = false,
  showBuildPlate = true,
  showBuildVolumeBox = false,
  buildVolumeMm = { x: 220, y: 220, z: 250 },
  modelDimsMm = null,
  cameraState,
  onCameraChange,
  className = '',
}) {
  const containerRef = useRef(null);
  const sceneRefs = useRef(null);
  const dragRef = useRef({ active: false, mode: 'rotate', lastX: 0, lastY: 0 });
  const internalCamRef = useRef({
    yaw: 0.68,
    pitch: 0.42,
    distance: 4.1,
    panX: 0,
    panY: 0,
    interactionMode: 'rotate',
  });

  const activeCam = cameraState || internalCamRef.current;

  const updateThreeCamera = (cam) => {
    const refs = sceneRefs.current;
    if (!refs) return;
    const { camera, targetOffset, centerY } = refs;

    const cosP = Math.cos(cam.pitch);
    const sinP = Math.sin(cam.pitch);
    const sinY = Math.sin(cam.yaw);
    const cosY = Math.cos(cam.yaw);

    const target = new THREE.Vector3(
      targetOffset.x + cam.panX,
      centerY + cam.panY,
      targetOffset.z
    );

    camera.position.set(
      target.x + cam.distance * cosP * sinY,
      target.y + cam.distance * sinP,
      target.z + cam.distance * cosP * cosY
    );
    camera.lookAt(target);
  };

  useEffect(() => {
    const container = containerRef.current;
    if (!container || !hasWebGLSupport()) return undefined;

    const width = Math.max(140, container.clientWidth || 320);
    const height = Math.max(110, container.clientHeight || 220);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#FAFAFA');

    const camera = new THREE.PerspectiveCamera(40, width / height, 0.05, 100);
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const hemiLight = new THREE.HemisphereLight('#FFFFFF', '#CBD5E1', 1.15);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight('#FFFFFF', 1.35);
    keyLight.position.set(4, 7, 5);
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight('#E4E4E7', 0.75);
    fillLight.position.set(-5, 3, -4);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight('#FFFFFF', 0.55);
    rimLight.position.set(0, -4, 3);
    scene.add(rimLight);

    if (showBuildPlate) {
      const grid = new THREE.GridHelper(3.6, 12, '#D4D4D8', '#E4E4E7');
      grid.position.y = 0;
      scene.add(grid);

      const bedGeo = new THREE.PlaneGeometry(3.6, 3.6);
      const bedMat = new THREE.MeshBasicMaterial({
        color: '#F4F4F5',
        transparent: true,
        opacity: 0.55,
        side: THREE.DoubleSide,
      });
      const bed = new THREE.Mesh(bedGeo, bedMat);
      bed.rotation.x = -Math.PI / 2;
      bed.position.y = -0.002;
      scene.add(bed);
    }

    const { geometry, heightUnits, scaleToUnits } = buildNormalizedBufferGeometry(meshPositions);
    const centerY = heightUnits * 0.45;

    if (showBuildVolumeBox && buildVolumeMm && scaleToUnits) {
      const bvW = buildVolumeMm.x * scaleToUnits;
      const bvD = buildVolumeMm.y * scaleToUnits;
      const bvH = buildVolumeMm.z * scaleToUnits;
      const fits =
        !modelDimsMm ||
        (modelDimsMm.xMm <= buildVolumeMm.x &&
          modelDimsMm.yMm <= buildVolumeMm.y &&
          modelDimsMm.zMm <= buildVolumeMm.z);
      const boxGeo = new THREE.BoxGeometry(bvW, bvH, bvD);
      const edges = new THREE.EdgesGeometry(boxGeo);
      const edgeMat = new THREE.LineBasicMaterial({
        color: fits ? '#FC5E00' : '#DC2626',
        transparent: true,
        opacity: fits ? 0.35 : 0.7,
      });
      const wire = new THREE.LineSegments(edges, edgeMat);
      wire.position.set(0, bvH / 2, 0);
      scene.add(wire);
      boxGeo.dispose();
    }

    const solidMat = new THREE.MeshStandardMaterial(getSolidMaterialOptions(colorHex, wireframe));
    const solidMesh = new THREE.Mesh(geometry, solidMat);
    scene.add(solidMesh);

    sceneRefs.current = {
      scene,
      camera,
      renderer,
      geometry,
      solidMat,
      heightUnits,
      centerY,
      targetOffset: new THREE.Vector3(0, 0, 0),
    };

    updateThreeCamera(cameraState || internalCamRef.current);

    const handleResize = () => {
      if (!container || !sceneRefs.current) return;
      const w = Math.max(140, container.clientWidth);
      const h = Math.max(110, container.clientHeight);
      sceneRefs.current.camera.aspect = w / h;
      sceneRefs.current.camera.updateProjectionMatrix();
      sceneRefs.current.renderer.setSize(w, h);
      sceneRefs.current.renderer.render(sceneRefs.current.scene, sceneRefs.current.camera);
    };

    const resizeObserver =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(handleResize) : null;
    resizeObserver?.observe(container);

    let rafId = null;
    let lastTime = performance.now();

    const animate = (now) => {
      if (!sceneRefs.current) return;
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      if (autoRotate && !interactive) {
        internalCamRef.current = {
          ...internalCamRef.current,
          yaw: internalCamRef.current.yaw + dt * 0.6,
        };
        updateThreeCamera(internalCamRef.current);
      }

      sceneRefs.current.renderer.render(sceneRefs.current.scene, sceneRefs.current.camera);
      rafId = requestAnimationFrame(animate);
    };

    rafId = requestAnimationFrame(animate);

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      geometry.dispose();
      solidMat.dispose();
      renderer.dispose();
      if (renderer.domElement && renderer.domElement.parentNode === container) {
        renderer.domElement.remove();
      }
      sceneRefs.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meshPositions, showBuildPlate, showBuildVolumeBox, autoRotate, interactive]);

  useEffect(() => {
    const refs = sceneRefs.current;
    if (!refs) return;
    const opts = getSolidMaterialOptions(colorHex, wireframe);
    refs.solidMat.color.copy(opts.color);
    refs.solidMat.roughness = opts.roughness;
    refs.solidMat.metalness = opts.metalness;
    refs.solidMat.wireframe = opts.wireframe;
    refs.solidMat.needsUpdate = true;
  }, [colorHex, wireframe]);

  useEffect(() => {
    updateThreeCamera(activeCam);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCam.yaw, activeCam.pitch, activeCam.distance, activeCam.panX, activeCam.panY]);

  const handlePointerDown = (e) => {
    if (!interactive) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const isPan = e.shiftKey || e.button === 2 || activeCam.interactionMode === 'pan';
    dragRef.current = {
      active: true,
      mode: isPan ? 'pan' : 'rotate',
      lastX: e.clientX,
      lastY: e.clientY,
    };
  };

  const handlePointerMove = (e) => {
    if (!interactive || !dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.lastX;
    const dy = e.clientY - dragRef.current.lastY;
    dragRef.current.lastX = e.clientX;
    dragRef.current.lastY = e.clientY;

    const cam = cameraState || internalCamRef.current;
    const next =
      dragRef.current.mode === 'pan'
        ? {
            ...cam,
            panX: cam.panX - dx * 0.004 * cam.distance,
            panY: cam.panY + dy * 0.004 * cam.distance,
          }
        : {
            ...cam,
            yaw: cam.yaw - dx * 0.01,
            pitch: Math.max(-1.45, Math.min(1.45, cam.pitch + dy * 0.01)),
          };

    if (onCameraChange) {
      onCameraChange(next);
    } else {
      internalCamRef.current = next;
      updateThreeCamera(next);
    }
  };

  const handlePointerUp = () => {
    dragRef.current.active = false;
  };

  const handleWheel = (e) => {
    if (!interactive) return;
    e.preventDefault();
    const cam = cameraState || internalCamRef.current;
    const factor = e.deltaY < 0 ? 0.9 : 1.1;
    const next = {
      ...cam,
      distance: Math.min(10, Math.max(1.4, cam.distance * factor)),
    };
    if (onCameraChange) {
      onCameraChange(next);
    } else {
      internalCamRef.current = next;
      updateThreeCamera(next);
    }
  };

  return (
    <div
      ref={containerRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onWheel={handleWheel}
      onContextMenu={(e) => interactive && e.preventDefault()}
      style={{ touchAction: interactive ? 'none' : 'auto' }}
      className={`h-full w-full overflow-hidden ${
        interactive ? 'cursor-grab active:cursor-grabbing' : ''
      } ${className}`}
    />
  );
}

export function MeshInspectorModal({
  open,
  onClose,
  fileName,
  meshPositions,
  rawCadPositions,
  rotationMatrix = null,
  dimensions,
  unitWeightGrams,
  buildVolumeMm = { x: 220, y: 220, z: 250 },
  color,
}) {
  const [wireframe, setWireframe] = useState(false);
  const [showBuildVolumeBox, setShowBuildVolumeBox] = useState(true);
  const [camera, setCamera] = useState({
    yaw: 0.68,
    pitch: 0.42,
    distance: 4.1,
    panX: 0,
    panY: 0,
    interactionMode: 'rotate',
  });

  const activeMeshPositions = useMemo(() => {
    if (!rawCadPositions || rawCadPositions.length < 9) {
      return meshPositions;
    }
    return rotateCadToWebGLPositions(rawCadPositions, rotationMatrix);
  }, [rawCadPositions, meshPositions, rotationMatrix]);

  const displayedDims = {
    lengthMm: dimensions?.xMm ?? dimensions?.lengthMm,
    widthMm: dimensions?.yMm ?? dimensions?.widthMm,
    heightMm: dimensions?.zMm ?? dimensions?.heightMm,
  };

  useEffect(() => {
    if (!open) return undefined;
    const handleKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;

  const resetCamera = () => {
    setCamera({
      yaw: 0.68,
      pitch: 0.42,
      distance: 4.1,
      panX: 0,
      panY: 0,
      interactionMode: 'rotate',
    });
  };

  return (
    <dialog
      open
      aria-modal="true"
      aria-label={`3D Model Inspector for ${fileName}`}
      className="fixed inset-0 z-50 m-0 flex h-full w-full max-w-none max-h-none items-center justify-center border-0 bg-slate-900/55 backdrop-blur-sm p-3 sm:p-6"
    >
      <div className="w-full max-w-4xl overflow-hidden rounded-xl bg-white border border-slate-200 shadow-2xl">
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-3.5 sm:px-6">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="truncate font-mono text-sm font-bold text-slate-900 sm:text-base">
                {fileName}
              </h3>
              <span className="inline-flex items-center gap-1.5 rounded bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700 border border-slate-200">
                <span
                  className="h-2.5 w-2.5 rounded-full border border-slate-300"
                  style={{ backgroundColor: color?.hex || '#18181B' }}
                />
                <span>{color?.name || 'Pitch Black'}</span>
              </span>
            </div>
            <p className="mt-1 font-mono text-xs text-slate-500 tabular-nums">
              {displayedDims.lengthMm} × {displayedDims.widthMm} × {displayedDims.heightMm} mm ·{' '}
              {unitWeightGrams ? `${unitWeightGrams} g` : 'Loading'}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close 3D Inspector"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:border-slate-900 hover:text-slate-900"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="relative h-[300px] sm:h-[430px] w-full bg-slate-50">
          <MeshPreviewCanvas
            meshPositions={activeMeshPositions}
            colorHex={color?.hex || '#18181B'}
            wireframe={wireframe}
            interactive
            showBuildPlate
            showBuildVolumeBox={showBuildVolumeBox}
            buildVolumeMm={buildVolumeMm}
            modelDimsMm={{
              xMm: Number(displayedDims.lengthMm || 0),
              yMm: Number(displayedDims.widthMm || 0),
              zMm: Number(displayedDims.heightMm || 0),
            }}
            cameraState={camera}
            onCameraChange={setCamera}
            className="h-full w-full"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-4 py-3 sm:px-6">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setCamera((c) => ({ ...c, interactionMode: 'rotate' }))}
              className={`min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold ${
                camera.interactionMode === 'rotate'
                  ? 'border-orange-600 bg-orange-600 text-white'
                  : 'border-slate-300 bg-white text-slate-700 hover:border-slate-900'
              }`}
            >
              <RotateCw className="h-3.5 w-3.5" />
              <span>Rotate 360</span>
            </button>

            <button
              type="button"
              onClick={() => setCamera((c) => ({ ...c, interactionMode: 'pan' }))}
              className={`min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold ${
                camera.interactionMode === 'pan'
                  ? 'border-orange-600 bg-orange-600 text-white'
                  : 'border-slate-300 bg-white text-slate-700 hover:border-slate-900'
              }`}
            >
              <Move className="h-3.5 w-3.5" />
              <span>Pan</span>
            </button>

            <button
              type="button"
              onClick={() => setWireframe((w) => !w)}
              className={`min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold ${
                wireframe
                  ? 'border-orange-600 bg-orange-50 text-orange-700'
                  : 'border-slate-300 bg-white text-slate-700 hover:border-slate-900'
              }`}
            >
              <Grid3x3 className="h-3.5 w-3.5" />
              <span>{wireframe ? 'Solid View' : 'Wireframe'}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowBuildVolumeBox((v) => !v)}
              className={`min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold ${
                showBuildVolumeBox
                  ? 'border-orange-600 bg-orange-50 text-orange-700'
                  : 'border-slate-300 bg-white text-slate-700 hover:border-slate-900'
              }`}
            >
              <Box className="h-3.5 w-3.5" />
              <span>Build Volume</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                setCamera((c) => ({ ...c, distance: Math.max(1.4, c.distance * 0.85) }))
              }
              aria-label="Zoom In"
              className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:border-slate-900"
            >
              <ZoomIn className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() =>
                setCamera((c) => ({ ...c, distance: Math.min(10, c.distance * 1.18) }))
              }
              aria-label="Zoom Out"
              className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:border-slate-900"
            >
              <ZoomOut className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={resetCamera}
              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:border-slate-900"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset</span>
            </button>
          </div>
        </div>
      </div>
    </dialog>
  );
}
