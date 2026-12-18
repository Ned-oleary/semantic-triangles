"use client";

import React, { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import {
  VISUAL_RANDOM_CEILING,
  resolvePyramidVisuals,
  type GuessTriangleBenchmark,
  type PyramidMetrics,
  type SquishMetricKey,
  type Vec3,
} from "@/lib/geometry";

import { getPyramidTierStyle, getSpreadTierStyle } from "./tiers";

export const PYRAMID_COLORS = [
  {
    name: "amber",
    hex: 0xf59e0b,
    stroke: "#f59e0b",
    dot: "bg-amber-400",
    ring: "focus:border-amber-400/80",
  },
  {
    name: "sky",
    hex: 0x38bdf8,
    stroke: "#38bdf8",
    dot: "bg-sky-400",
    ring: "focus:border-sky-400/80",
  },
  {
    name: "rose",
    hex: 0xfb7185,
    stroke: "#fb7185",
    dot: "bg-rose-400",
    ring: "focus:border-rose-400/80",
  },
] as const;

export type StageViewMode = "series" | "guess-triangle";

interface ThreeStageProps {
  mode: StageViewMode;
  /** Active slot index (0, 1, or 2) where the emerald base triangle sits, or 3 when all 3 pyramids are filled */
  activeSlotIndex: number;
  baseWords: [string, string, string];
  baseVertices3D: [Vec3, Vec3, Vec3];
  /** The 0..3 locked-in pyramids standing left-to-right in Slots 0, 1, 2 */
  pyramids: [PyramidMetrics | null, PyramidMetrics | null, PyramidMetrics | null];
  /** Guess triangle in its OWN independent plane when mode === "guess-triangle" */
  guessWords: [string, string, string] | null;
  guessVertices3D: [Vec3, Vec3, Vec3] | null;
  guessBenchmark?: GuessTriangleBenchmark | null;
  /** Active squish metric from Scoring Lab driving live 3D pyramid heights & tiers */
  squishMetric?: SquishMetricKey;
  /** Optional spotlight index (0|1|2) from Dev Inspector */
  spotlightIndex?: number | null;
  /** Incrementing key to re-trigger the 3D unfold rotation animation */
  unfoldTrigger?: number;
  /** Show top-left toggle to switch between 3 Pyramids and Guess Triangle */
  canToggleView?: boolean;
  onToggleViewMode?: (mode: StageViewMode) => void;
}

const SLOT_X: [number, number, number] = [-2.55, 0, 2.55];
const TRI_SCALE = 1.22;
const HEIGHT_SCALE = 1.32;
const RANDOM_LINE_Y = VISUAL_RANDOM_CEILING * HEIGHT_SCALE;
const GUESS_TRI_SCALE = 1.7;
const EMERALD_HEX = 0x10b981;
const VIOLET_HEX = 0xa78bfa;
const CAMERA_FOV_DEG = 38;

function toSlotPos(pt: Vec3, slotX: number, visualHeightOverride?: number): THREE.Vector3 {
  const y =
    visualHeightOverride !== undefined
      ? visualHeightOverride * HEIGHT_SCALE
      : pt[2] * HEIGHT_SCALE;
  return new THREE.Vector3(
    slotX + pt[0] * TRI_SCALE,
    y,
    pt[1] * TRI_SCALE
  );
}

function toGuessPlanePos(pt: Vec3, visualScale = 1): THREE.Vector3 {
  const s = GUESS_TRI_SCALE * visualScale;
  return new THREE.Vector3(pt[0] * s, 0, pt[1] * s);
}

function easeOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - c, 3);
}

function easeInOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

export function formatRankBadge(
  pyr: PyramidMetrics,
  squishMetric: SquishMetricKey = "centroidMaxBlend"
): {
  label: string;
  textClass: string;
  dotClass: string;
  stroke: string;
} {
  const style = getPyramidTierStyle(pyr, squishMetric);
  return {
    label: style.label,
    textClass: style.textClass,
    dotClass: style.dotClass,
    stroke: style.stroke,
  };
}

interface SlotMeshBundle {
  group: THREE.Group;
  padRing: THREE.Mesh;
  padMat: THREE.MeshBasicMaterial;
  baseFillGeo: THREE.BufferGeometry;
  baseFillMat: THREE.MeshBasicMaterial;
  baseEdgeGeo: THREE.BufferGeometry;
  baseEdgeMat: THREE.LineBasicMaterial;
  pyrGroup: THREE.Group;
  facesGeo: THREE.BufferGeometry;
  facesMat: THREE.MeshBasicMaterial;
  edgesGeo: THREE.BufferGeometry;
  edgesMat: THREE.LineBasicMaterial;
  altGeo: THREE.BufferGeometry;
  altMat: THREE.LineDashedMaterial;
  altLine: THREE.Line;
  footRing: THREE.Mesh;
  footMat: THREE.MeshBasicMaterial;
  apexSphere: THREE.Mesh;
  apexMat: THREE.MeshBasicMaterial;
}

function createSlotBundle(scene: THREE.Scene, colorHex: number): SlotMeshBundle {
  const group = new THREE.Group();
  scene.add(group);

  // Faint ground pad ring showing empty slot position
  const padGeo = new THREE.RingGeometry(0.76, 0.79, 48);
  padGeo.rotateX(-Math.PI / 2);
  const padMat = new THREE.MeshBasicMaterial({
    color: 0x3f3f46,
    transparent: true,
    opacity: 0.35,
    side: THREE.DoubleSide,
  });
  const padRing = new THREE.Mesh(padGeo, padMat);
  padRing.position.y = -0.004;
  group.add(padRing);

  // Planted base triangle (stays in slot after pyramid is built)
  const baseFillGeo = new THREE.BufferGeometry();
  baseFillGeo.setAttribute(
    "position",
    new THREE.BufferAttribute(new Float32Array(9), 3)
  );
  const baseFillMat = new THREE.MeshBasicMaterial({
    color: EMERALD_HEX,
    transparent: true,
    opacity: 0.1,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  group.add(new THREE.Mesh(baseFillGeo, baseFillMat));

  const baseEdgeGeo = new THREE.BufferGeometry();
  baseEdgeGeo.setAttribute(
    "position",
    new THREE.BufferAttribute(new Float32Array(12), 3)
  );
  const baseEdgeMat = new THREE.LineBasicMaterial({
    color: EMERALD_HEX,
    transparent: true,
    opacity: 0.55,
  });
  group.add(new THREE.Line(baseEdgeGeo, baseEdgeMat));

  // Pyramid mesh bundle
  const pyrGroup = new THREE.Group();
  pyrGroup.visible = false;
  group.add(pyrGroup);

  const facesGeo = new THREE.BufferGeometry();
  facesGeo.setAttribute(
    "position",
    new THREE.BufferAttribute(new Float32Array(27), 3)
  );
  const facesMat = new THREE.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: 0.17,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  pyrGroup.add(new THREE.Mesh(facesGeo, facesMat));

  const edgesGeo = new THREE.BufferGeometry();
  edgesGeo.setAttribute(
    "position",
    new THREE.BufferAttribute(new Float32Array(18), 3)
  );
  const edgesMat = new THREE.LineBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: 0.9,
  });
  pyrGroup.add(new THREE.LineSegments(edgesGeo, edgesMat));

  const altGeo = new THREE.BufferGeometry();
  altGeo.setAttribute(
    "position",
    new THREE.BufferAttribute(new Float32Array(6), 3)
  );
  const altMat = new THREE.LineDashedMaterial({
    color: colorHex,
    dashSize: 0.07,
    gapSize: 0.05,
    transparent: true,
    opacity: 0.9,
  });
  const altLine = new THREE.Line(altGeo, altMat);
  pyrGroup.add(altLine);

  const footGeo = new THREE.RingGeometry(0.03, 0.05, 24);
  footGeo.rotateX(-Math.PI / 2);
  const footMat = new THREE.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: 0.75,
    side: THREE.DoubleSide,
  });
  const footRing = new THREE.Mesh(footGeo, footMat);
  pyrGroup.add(footRing);

  const apexGeo = new THREE.SphereGeometry(0.078, 24, 24);
  const apexMat = new THREE.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: 1,
  });
  const apexSphere = new THREE.Mesh(apexGeo, apexMat);
  pyrGroup.add(apexSphere);

  return {
    group,
    padRing,
    padMat,
    baseFillGeo,
    baseFillMat,
    baseEdgeGeo,
    baseEdgeMat,
    pyrGroup,
    facesGeo,
    facesMat,
    edgesGeo,
    edgesMat,
    altGeo,
    altMat,
    altLine,
    footRing,
    footMat,
    apexSphere,
    apexMat,
  };
}

export function ThreeStage({
  mode,
  activeSlotIndex,
  baseWords,
  baseVertices3D,
  pyramids,
  guessWords,
  guessVertices3D,
  guessBenchmark = null,
  squishMetric = "centroidMaxBlend",
  spotlightIndex = null,
  unfoldTrigger = 0,
  canToggleView = false,
  onToggleViewMode,
}: ThreeStageProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const labelRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const [cameraPreset, setCameraPreset] = useState<"iso" | "side" | "top">(
    "iso"
  );

  // Fixed-scale horizontal camera state so heights across all 3 slots are 100% directly comparable!
  const cameraStateRef = useRef({
    yaw: 0.08,
    pitch: 0.28,
    targetYaw: 0.08,
    targetPitch: 0.28,
    radius: 7.4,
    targetRadius: 7.4,
    lookAt: new THREE.Vector3(-0.45, 0.72, 0),
    targetLookAt: new THREE.Vector3(-0.45, 0.72, 0),
    dragging: false,
    startX: 0,
    startY: 0,
    startYaw: 0,
    startPitch: 0,
  });

  // Track slide animation of the active emerald base triangle + per-slot rise times
  const animRef = useRef({
    mode,
    activeSlotIndex,
    baseWords,
    baseVertices3D,
    pyramids,
    guessWords,
    guessVertices3D,
    guessBenchmark,
    squishMetric,
    spotlightIndex,
    riseStartTimes: [0, 0, 0] as [number, number, number],
    currentVisualHeights: [0, 0, 0] as [number, number, number],
    lastPyrWords: ["", "", ""] as [string, string, string],
    slideFromX: SLOT_X[0],
    slideToX: SLOT_X[0],
    slideStartTime: 0,
    unfoldStartTime: 0,
    lastUnfoldTrigger: 0,
    unfoldStartPositions: [
      new THREE.Vector3(SLOT_X[0], 0.9, 0),
      new THREE.Vector3(SLOT_X[1], 0.9, 0),
      new THREE.Vector3(SLOT_X[2], 0.9, 0),
    ] as [THREE.Vector3, THREE.Vector3, THREE.Vector3],
  });

  useEffect(() => {
    const now = performance.now();
    const prev = animRef.current;

    const nextRiseTimes: [number, number, number] = [...prev.riseStartTimes];
    const nextWords: [string, string, string] = ["", "", ""];
    for (let i = 0; i < 3; i++) {
      const w = pyramids[i]?.word ?? "";
      nextWords[i] = w;
      if (w && w !== prev.lastPyrWords[i]) {
        nextRiseTimes[i] = now;
      }
    }

    const clampedPrevSlot = Math.max(0, Math.min(2, prev.activeSlotIndex));
    const clampedNextSlot = Math.max(0, Math.min(2, activeSlotIndex));
    let slideFromX = prev.slideFromX;
    let slideToX = prev.slideToX;
    let slideStartTime = prev.slideStartTime;

    if (clampedNextSlot !== clampedPrevSlot) {
      slideFromX = SLOT_X[clampedPrevSlot];
      slideToX = SLOT_X[clampedNextSlot];
      slideStartTime = now;
    } else if (prev.mode === "guess-triangle" && mode === "series") {
      // Coming back from unfolded Guess Triangle into Round N+1 Slot 0!
      slideFromX = 0;
      slideToX = SLOT_X[clampedNextSlot];
      slideStartTime = now;
    }

    const unfoldTriggered =
      mode === "guess-triangle" &&
      (prev.mode !== "guess-triangle" ||
        prev.lastUnfoldTrigger !== unfoldTrigger);

    // Capture exact 3D peak positions from Slots 0, 1, 2 to animate lifting into the Guess Triangle!
    const unfoldStartPositions: [THREE.Vector3, THREE.Vector3, THREE.Vector3] =
      [0, 1, 2].map((i) => {
        const pyr = pyramids[i];
        const vh = pyr
          ? resolvePyramidVisuals(pyr, squishMetric).visualHeight
          : 0.8;
        const apexPt = pyr ? pyr.apex3D : ([0, 0, 0.8] as Vec3);
        return toSlotPos(apexPt, SLOT_X[i], vh);
      }) as [THREE.Vector3, THREE.Vector3, THREE.Vector3];

    const nextCurrentHeights: [number, number, number] = [
      ...prev.currentVisualHeights,
    ];
    for (let i = 0; i < 3; i++) {
      if (!pyramids[i] || nextWords[i] !== prev.lastPyrWords[i]) {
        nextCurrentHeights[i] = 0;
      }
    }

    animRef.current = {
      mode,
      activeSlotIndex,
      baseWords,
      baseVertices3D,
      pyramids,
      guessWords,
      guessVertices3D,
      guessBenchmark,
      squishMetric,
      spotlightIndex,
      riseStartTimes: nextRiseTimes,
      currentVisualHeights: nextCurrentHeights,
      lastPyrWords: nextWords,
      slideFromX,
      slideToX,
      slideStartTime,
      unfoldStartTime: unfoldTriggered ? now : prev.unfoldStartTime,
      lastUnfoldTrigger: unfoldTrigger,
      unfoldStartPositions: unfoldTriggered
        ? unfoldStartPositions
        : prev.unfoldStartPositions,
    };

    const cam = cameraStateRef.current;
    if (mode === "guess-triangle") {
      cam.targetLookAt.set(0, 0.05, 0);
      cam.targetRadius = 4.65;
      cam.targetPitch = 0.78;
      if (unfoldTriggered) {
        cam.targetYaw = 0.55 + Math.PI * 0.65;
      }
    } else {
      // Fixed-scale horizontal view so all 3 slots stay directly comparable!
      const panX =
        spotlightIndex !== null
          ? SLOT_X[spotlightIndex] * 0.45
          : activeSlotIndex === 0
            ? -0.42
            : activeSlotIndex === 1
              ? 0
              : activeSlotIndex === 2
                ? 0.42
                : 0;
      cam.targetLookAt.set(panX, 0.72, 0);
      cam.targetRadius = 7.45;
      if (prev.mode === "guess-triangle") {
        cam.targetYaw = 0.08;
        cam.targetPitch = 0.28;
      }
    }
  }, [
    mode,
    activeSlotIndex,
    baseWords,
    baseVertices3D,
    pyramids,
    guessWords,
    guessVertices3D,
    guessBenchmark,
    squishMetric,
    spotlightIndex,
    unfoldTrigger,
  ]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    const width = container.clientWidth || 720;
    const height = container.clientHeight || 410;
    const camera = new THREE.PerspectiveCamera(
      CAMERA_FOV_DEG,
      width / height,
      0.1,
      80
    );

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: "high-performance",
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.setClearColor(0x000000, 0);
    container.appendChild(renderer.domElement);

    // Subtle ground baseline connecting all 3 slots horizontally
    const trackGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-4.1, -0.008, 0),
      new THREE.Vector3(4.1, -0.008, 0),
    ]);
    const trackMat = new THREE.LineBasicMaterial({
      color: 0x27272a,
      transparent: true,
      opacity: 0.65,
    });
    const trackLine = new THREE.Line(trackGeo, trackMat);
    scene.add(trackLine);

    // Subtle dashed "cold" ceiling line across all 3 slots!
    const randomLineGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-3.95, RANDOM_LINE_Y, 0),
      new THREE.Vector3(3.95, RANDOM_LINE_Y, 0),
    ]);
    const randomLineMat = new THREE.LineDashedMaterial({
      color: 0xf43f5e,
      dashSize: 0.14,
      gapSize: 0.1,
      transparent: true,
      opacity: 0.36,
    });
    const randomLine = new THREE.Line(randomLineGeo, randomLineMat);
    randomLine.computeLineDistances();
    scene.add(randomLine);

    // 3 Persistent Left-to-Right Slot Bundles
    const slots = [0, 1, 2].map((i) =>
      createSlotBundle(scene, PYRAMID_COLORS[i].hex)
    );

    // Sliding Active Emerald Base Triangle (moves from Slot 0 -> Slot 1 -> Slot 2!)
    const activeBaseGroup = new THREE.Group();
    scene.add(activeBaseGroup);

    const activeFillGeo = new THREE.BufferGeometry();
    activeFillGeo.setAttribute(
      "position",
      new THREE.BufferAttribute(new Float32Array(9), 3)
    );
    const activeFillMat = new THREE.MeshBasicMaterial({
      color: EMERALD_HEX,
      transparent: true,
      opacity: 0.16,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    activeBaseGroup.add(new THREE.Mesh(activeFillGeo, activeFillMat));

    const activeEdgeGeo = new THREE.BufferGeometry();
    activeEdgeGeo.setAttribute(
      "position",
      new THREE.BufferAttribute(new Float32Array(12), 3)
    );
    const activeEdgeMat = new THREE.LineBasicMaterial({
      color: EMERALD_HEX,
      transparent: true,
      opacity: 0.96,
    });
    activeBaseGroup.add(new THREE.Line(activeEdgeGeo, activeEdgeMat));

    const sphereGeo = new THREE.SphereGeometry(0.062, 20, 20);
    const activeVertMats = [0, 1, 2].map(
      () =>
        new THREE.MeshBasicMaterial({
          color: EMERALD_HEX,
          transparent: true,
          opacity: 1,
        })
    );
    const activeVertSpheres = activeVertMats.map((m) => {
      const s = new THREE.Mesh(sphereGeo, m);
      activeBaseGroup.add(s);
      return s;
    });

    // Unfolded Guess Triangle Group (its OWN exact plane!)
    const guessTriGroup = new THREE.Group();
    guessTriGroup.visible = false;
    scene.add(guessTriGroup);

    const guessGrid = new THREE.PolarGridHelper(
      2.4,
      8,
      4,
      48,
      0x27272a,
      0x18181b
    );
    guessGrid.position.y = -0.008;
    guessTriGroup.add(guessGrid);

    // Subtle dashed "typical" local-median reference ring on y = -0.003
    const refRingPts: THREE.Vector3[] = [];
    const ringSegs = 64;
    for (let s = 0; s <= ringSegs; s++) {
      const a = (s / ringSegs) * Math.PI * 2;
      refRingPts.push(new THREE.Vector3(Math.cos(a), -0.003, Math.sin(a)));
    }
    const typicalRingGeo = new THREE.BufferGeometry().setFromPoints(refRingPts);
    const typicalRingMat = new THREE.LineDashedMaterial({
      color: 0x71717a,
      dashSize: 0.09,
      gapSize: 0.07,
      transparent: true,
      opacity: 0.55,
    });
    const typicalRing = new THREE.Line(typicalRingGeo, typicalRingMat);
    typicalRing.computeLineDistances();
    guessTriGroup.add(typicalRing);

    const guessFillGeo = new THREE.BufferGeometry();
    guessFillGeo.setAttribute(
      "position",
      new THREE.BufferAttribute(new Float32Array(9), 3)
    );
    const guessFillMat = new THREE.MeshBasicMaterial({
      color: VIOLET_HEX,
      transparent: true,
      opacity: 0.15,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    guessTriGroup.add(new THREE.Mesh(guessFillGeo, guessFillMat));

    const guessEdgeGeo = new THREE.BufferGeometry();
    guessEdgeGeo.setAttribute(
      "position",
      new THREE.BufferAttribute(new Float32Array(12), 3)
    );
    const guessEdgeMat = new THREE.LineBasicMaterial({
      color: VIOLET_HEX,
      transparent: true,
      opacity: 0.95,
    });
    guessTriGroup.add(new THREE.Line(guessEdgeGeo, guessEdgeMat));

    const guessVertMats = [0, 1, 2].map(
      () => new THREE.MeshBasicMaterial({ color: VIOLET_HEX })
    );
    const guessVertSpheres = guessVertMats.map((mat) => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.08, 24, 24), mat);
      guessTriGroup.add(m);
      return m;
    });

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(280, entry.contentRect.width);
        const h = Math.max(260, entry.contentRect.height);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      }
    });
    resizeObserver.observe(container);

    const projVec = new THREE.Vector3();
    let rafId = 0;

    const placeLabel = (
      id: string,
      worldPos: THREE.Vector3,
      offsetY = 0,
      opacity = 1
    ) => {
      const el = labelRefs.current[id];
      if (!el) return;
      projVec.copy(worldPos).project(camera);
      const w = renderer.domElement.clientWidth;
      const h = renderer.domElement.clientHeight;
      const sx = (projVec.x * 0.5 + 0.5) * w;
      const sy = (-projVec.y * 0.5 + 0.5) * h + offsetY;
      el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -50%)`;
      el.style.opacity = projVec.z < 1 ? String(Math.max(0, opacity)) : "0";
    };

    const animate = (now: number) => {
      rafId = requestAnimationFrame(animate);

      const props = animRef.current;
      const cam = cameraStateRef.current;

      if (!cam.dragging && props.mode === "guess-triangle") {
        cam.targetYaw += 0.0014;
      }

      cam.yaw += (cam.targetYaw - cam.yaw) * 0.085;
      cam.pitch += (cam.targetPitch - cam.pitch) * 0.085;
      cam.radius += (cam.targetRadius - cam.radius) * 0.085;
      cam.lookAt.lerp(cam.targetLookAt, 0.085);

      camera.position.set(
        cam.lookAt.x + cam.radius * Math.cos(cam.pitch) * Math.sin(cam.yaw),
        cam.lookAt.y + cam.radius * Math.sin(cam.pitch),
        cam.lookAt.z + cam.radius * Math.cos(cam.pitch) * Math.cos(cam.yaw)
      );
      camera.lookAt(cam.lookAt);

      if (props.mode === "guess-triangle" && props.guessVertices3D) {
        // Hide series elements, unfold 3 peaks into their OWN exact independent plane!
        trackLine.visible = false;
        randomLine.visible = false;
        activeBaseGroup.visible = false;
        slots.forEach((s) => {
          s.group.visible = false;
        });
        guessTriGroup.visible = true;

        const t = easeInOutCubic((now - props.unfoldStartTime) / 950);
        const visualScale = props.guessBenchmark?.visualScale ?? 1.0;
        const spreadStyle = getSpreadTierStyle(props.guessBenchmark);
        const targetVerts = props.guessVertices3D.map((v) =>
          toGuessPlanePos(v, visualScale)
        );

        // Size the "typical" dashed reference ring to the circumradius of an equilateral
        // triangle with area = localMedianArea (at visualScale = 1.0)
        const medArea = props.guessBenchmark?.localMedianArea ?? 0.67;
        const typicalCircumradius =
          Math.sqrt((medArea * 4) / (3 * Math.sqrt(3))) * GUESS_TRI_SCALE;
        typicalRing.scale.set(typicalCircumradius, 1, typicalCircumradius);
        typicalRingMat.opacity = 0.5 * t;
        placeLabel(
          "typical-ring",
          new THREE.Vector3(0, 0, typicalCircumradius),
          14,
          0.7 * t
        );

        const fillArr = guessFillGeo.attributes.position.array as Float32Array;
        const edgeArr = guessEdgeGeo.attributes.position.array as Float32Array;
        const currVerts: THREE.Vector3[] = [];

        for (let i = 0; i < 3; i++) {
          const v = new THREE.Vector3().lerpVectors(
            props.unfoldStartPositions[i],
            targetVerts[i],
            t
          );
          // Graceful arc while unfolding from the 3 slots
          v.y += Math.sin(t * Math.PI) * 0.35;
          currVerts.push(v);

          fillArr[i * 3] = v.x;
          fillArr[i * 3 + 1] = v.y;
          fillArr[i * 3 + 2] = v.z;
          edgeArr[i * 3] = v.x;
          edgeArr[i * 3 + 1] = v.y;
          edgeArr[i * 3 + 2] = v.z;
          guessVertSpheres[i].position.copy(v);
          guessVertMats[i].color.setHex(
            getPyramidTierStyle(props.pyramids[i], props.squishMetric).hex
          );
          placeLabel(`guess-v-${i}`, v, -24, Math.min(1, t * 1.4));
        }
        edgeArr[9] = currVerts[0].x;
        edgeArr[10] = currVerts[0].y;
        edgeArr[11] = currVerts[0].z;
        guessFillGeo.attributes.position.needsUpdate = true;
        guessEdgeGeo.attributes.position.needsUpdate = true;
        guessFillMat.color.setHex(spreadStyle.hex);
        guessEdgeMat.color.setHex(spreadStyle.hex);
        guessFillMat.opacity = 0.16 * t;
        guessEdgeMat.opacity = 0.95 * t;

        placeLabel("guess-verdict", new THREE.Vector3(0, 0.02, 0), 0, t);
      } else {
        // Unified Left-to-Right 3-Slot Series Mode
        trackLine.visible = true;
        randomLine.visible = true;
        guessTriGroup.visible = false;

        placeLabel(
          "random-line",
          new THREE.Vector3(-3.88, RANDOM_LINE_Y, 0),
          -10,
          0.75
        );
        placeLabel(
          "flat-line",
          new THREE.Vector3(-3.88, 0.02, 0),
          -10,
          0.65
        );

        // Compute sliding X position of the active emerald base triangle
        const slideT = easeInOutCubic((now - props.slideStartTime) / 650);
        const currentSlideX =
          props.slideFromX + (props.slideToX - props.slideFromX) * slideT;

        const showActiveBase = props.activeSlotIndex < 3;
        activeBaseGroup.visible = showActiveBase;
        if (showActiveBase) {
          const verts = props.baseVertices3D.map((v) =>
            toSlotPos(v, currentSlideX, 0)
          );
          const fArr = activeFillGeo.attributes.position.array as Float32Array;
          const eArr = activeEdgeGeo.attributes.position.array as Float32Array;
          for (let i = 0; i < 3; i++) {
            fArr[i * 3] = verts[i].x;
            fArr[i * 3 + 1] = 0.004;
            fArr[i * 3 + 2] = verts[i].z;
            eArr[i * 3] = verts[i].x;
            eArr[i * 3 + 1] = 0.005;
            eArr[i * 3 + 2] = verts[i].z;
            activeVertSpheres[i].position.set(verts[i].x, 0.005, verts[i].z);
            placeLabel(`base-v-${i}`, verts[i], 20, 1);
          }
          eArr[9] = verts[0].x;
          eArr[10] = 0.005;
          eArr[11] = verts[0].z;
          activeFillGeo.attributes.position.needsUpdate = true;
          activeEdgeGeo.attributes.position.needsUpdate = true;
        }

        // Update each of the 3 persistent left-to-right slots
        for (let i = 0; i < 3; i++) {
          const slot = slots[i];
          slot.group.visible = true;
          const sx = SLOT_X[i];
          const pyr = props.pyramids[i];
          const isDimmed =
            props.spotlightIndex !== null && props.spotlightIndex !== i;
          const dimMul = isDimmed ? 0.25 : 1;

          slot.padRing.position.set(sx, -0.004, 0);
          slot.padMat.opacity = pyr ? 0.14 : i === props.activeSlotIndex ? 0.45 : 0.28;

          if (pyr) {
            slot.pyrGroup.visible = true;
            const rise = easeOutCubic((now - props.riseStartTimes[i]) / 520);
            const baseVerts = props.baseVertices3D.map((v) =>
              toSlotPos(v, sx, 0)
            );

            // Planted base triangle under this completed pyramid
            const bfArr = slot.baseFillGeo.attributes.position
              .array as Float32Array;
            const beArr = slot.baseEdgeGeo.attributes.position
              .array as Float32Array;
            for (let b = 0; b < 3; b++) {
              bfArr[b * 3] = baseVerts[b].x;
              bfArr[b * 3 + 1] = 0.002;
              bfArr[b * 3 + 2] = baseVerts[b].z;
              beArr[b * 3] = baseVerts[b].x;
              beArr[b * 3 + 1] = 0.003;
              beArr[b * 3 + 2] = baseVerts[b].z;
            }
            beArr[9] = baseVerts[0].x;
            beArr[10] = 0.003;
            beArr[11] = baseVerts[0].z;
            slot.baseFillGeo.attributes.position.needsUpdate = true;
            slot.baseEdgeGeo.attributes.position.needsUpdate = true;
            slot.baseFillMat.opacity = 0.11 * dimMul;
            slot.baseEdgeMat.opacity = 0.55 * dimMul;

            const visuals = resolvePyramidVisuals(pyr, props.squishMetric);
            const targetVisualHeight = visuals.visualHeight * rise;
            if (rise < 0.99) {
              props.currentVisualHeights[i] = targetVisualHeight;
            } else {
              // Smoothly morph pyramid heights whenever the dev switches squishMetric!
              props.currentVisualHeights[i] +=
                (targetVisualHeight - props.currentVisualHeights[i]) * 0.14;
            }
            const foot = toSlotPos(pyr.foot3D, sx, 0);
            const apex = toSlotPos(
              pyr.apex3D,
              sx,
              props.currentVisualHeights[i]
            );

            // Lateral faces
            const fArr = slot.facesGeo.attributes.position
              .array as Float32Array;
            const pairs: Array<[number, number]> = [
              [0, 1],
              [1, 2],
              [2, 0],
            ];
            pairs.forEach(([a, b], pIdx) => {
              const off = pIdx * 9;
              fArr[off] = apex.x;
              fArr[off + 1] = apex.y;
              fArr[off + 2] = apex.z;
              fArr[off + 3] = baseVerts[a].x;
              fArr[off + 4] = baseVerts[a].y;
              fArr[off + 5] = baseVerts[a].z;
              fArr[off + 6] = baseVerts[b].x;
              fArr[off + 7] = baseVerts[b].y;
              fArr[off + 8] = baseVerts[b].z;
            });
            slot.facesGeo.attributes.position.needsUpdate = true;

            // Lateral edges
            const eArr = slot.edgesGeo.attributes.position
              .array as Float32Array;
            for (let b = 0; b < 3; b++) {
              const off = b * 6;
              eArr[off] = apex.x;
              eArr[off + 1] = apex.y;
              eArr[off + 2] = apex.z;
              eArr[off + 3] = baseVerts[b].x;
              eArr[off + 4] = baseVerts[b].y;
              eArr[off + 5] = baseVerts[b].z;
            }
            slot.edgesGeo.attributes.position.needsUpdate = true;

            // Altitude drop-line
            const aArr = slot.altGeo.attributes.position.array as Float32Array;
            aArr[0] = apex.x;
            aArr[1] = apex.y;
            aArr[2] = apex.z;
            aArr[3] = foot.x;
            aArr[4] = foot.y;
            aArr[5] = foot.z;
            slot.altGeo.attributes.position.needsUpdate = true;
            slot.altLine.computeLineDistances();

            slot.footRing.position.set(foot.x, 0.004, foot.z);
            slot.apexSphere.position.copy(apex);

            // Color the pyramid dynamically by its normative quality tier!
            const tierHex = getPyramidTierStyle(pyr, props.squishMetric).hex;
            slot.facesMat.color.setHex(tierHex);
            slot.edgesMat.color.setHex(tierHex);
            slot.altMat.color.setHex(tierHex);
            slot.footMat.color.setHex(tierHex);
            slot.apexMat.color.setHex(tierHex);

            slot.facesMat.opacity = 0.2 * rise * dimMul;
            slot.edgesMat.opacity = 0.92 * dimMul;
            slot.altMat.opacity = 0.9 * dimMul;
            slot.footMat.opacity = 0.78 * dimMul;
            slot.apexMat.opacity = dimMul;

            placeLabel(`pyr-${i}`, apex, -28, rise * dimMul);
          } else {
            slot.pyrGroup.visible = false;
            slot.baseFillMat.opacity = 0;
            slot.baseEdgeMat.opacity = 0;
          }
        }
      }

      renderer.render(scene, camera);
    };

    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      trackGeo.dispose();
      trackMat.dispose();
      randomLineGeo.dispose();
      randomLineMat.dispose();
      sphereGeo.dispose();
      activeFillGeo.dispose();
      activeFillMat.dispose();
      activeEdgeGeo.dispose();
      activeEdgeMat.dispose();
      activeVertMats.forEach((m) => m.dispose());
      guessFillGeo.dispose();
      guessFillMat.dispose();
      guessEdgeGeo.dispose();
      guessEdgeMat.dispose();
      typicalRingGeo.dispose();
      typicalRingMat.dispose();
      guessVertMats.forEach((m) => m.dispose());
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const cam = cameraStateRef.current;
    cam.dragging = true;
    cam.startX = e.clientX;
    cam.startY = e.clientY;
    cam.startYaw = cam.targetYaw;
    cam.startPitch = cam.targetPitch;
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const cam = cameraStateRef.current;
    if (!cam.dragging) return;
    const dx = e.clientX - cam.startX;
    const dy = e.clientY - cam.startY;
    cam.targetYaw = cam.startYaw - dx * 0.008;
    cam.targetPitch = Math.max(
      0.06,
      Math.min(1.42, cam.startPitch + dy * 0.007)
    );
  };

  const handlePointerUp = () => {
    cameraStateRef.current.dragging = false;
  };

  const spreadStyle = getSpreadTierStyle(guessBenchmark);

  return (
    <div className="relative h-[380px] sm:h-[430px] w-full select-none overflow-hidden">
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            mode === "guess-triangle"
              ? `radial-gradient(circle at 50% 54%, ${spreadStyle.glowRgba}, transparent 58%)`
              : "radial-gradient(circle at 50% 62%, rgba(16, 185, 129, 0.09), transparent 62%)",
        }}
      />

      {/* Top-left view toggle once all 3 guesses are complete (3 Pyramids vs Guess △) */}
      {canToggleView && onToggleViewMode && (
        <div className="absolute left-3 top-3 z-20 flex items-center gap-1 rounded-full border border-zinc-800/90 bg-zinc-950/80 p-1 backdrop-blur-sm">
          <button
            type="button"
            title="3 Pyramids"
            onClick={() => onToggleViewMode("series")}
            className={`flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[11px] font-medium transition ${
              mode === "series"
                ? "bg-zinc-800 text-white"
                : "text-zinc-500 hover:text-zinc-200"
            }`}
          >
            <svg
              viewBox="0 0 22 14"
              className="h-3 w-4.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
            >
              <polygon points="4,3 7,12 1,12" strokeLinejoin="round" />
              <polygon points="11,5 14,12 8,12" strokeLinejoin="round" />
              <polygon points="18,2 21,12 15,12" strokeLinejoin="round" />
            </svg>
          </button>
          <button
            type="button"
            title="Guess Triangle"
            onClick={() => onToggleViewMode("guess-triangle")}
            className={`flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[11px] font-medium transition ${
              mode === "guess-triangle"
                ? "bg-violet-500/25 text-violet-200"
                : "text-zinc-500 hover:text-zinc-200"
            }`}
          >
            <svg
              viewBox="0 0 16 16"
              className="h-3.5 w-3.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
            >
              <polygon points="8,2 14.5,13.5 1.5,13.5" strokeLinejoin="round" />
            </svg>
          </button>
        </div>
      )}

      {/* Minimal floating icon-only camera presets */}
      <div className="absolute right-3 top-3 z-20 flex items-center gap-1 rounded-full border border-zinc-800/90 bg-zinc-950/80 p-1 backdrop-blur-sm">
        <button
          type="button"
          title="3D View"
          aria-label="3D view"
          onClick={() => {
            cameraStateRef.current.targetYaw = mode === "series" ? 0.08 : 0.6;
            cameraStateRef.current.targetPitch = mode === "series" ? 0.28 : 0.55;
            setCameraPreset("iso");
          }}
          className={`flex h-7 w-7 items-center justify-center rounded-full transition ${
            cameraPreset === "iso"
              ? "bg-zinc-800 text-white"
              : "text-zinc-500 hover:text-zinc-200"
          }`}
        >
          <svg
            viewBox="0 0 20 20"
            className="h-3.5 w-3.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
          >
            <polygon points="10 2.5 17 15 3 15" strokeLinejoin="round" />
            <line x1="10" y1="2.5" x2="10" y2="11.5" />
            <line x1="3" y1="15" x2="10" y2="11.5" />
            <line x1="17" y1="15" x2="10" y2="11.5" />
          </svg>
        </button>

        <button
          type="button"
          title="Side Height View"
          aria-label="Side height view"
          onClick={() => {
            cameraStateRef.current.targetYaw = 0;
            cameraStateRef.current.targetPitch = 0.08;
            setCameraPreset("side");
          }}
          className={`flex h-7 w-7 items-center justify-center rounded-full transition ${
            cameraPreset === "side"
              ? "bg-zinc-800 text-white"
              : "text-zinc-500 hover:text-zinc-200"
          }`}
        >
          <svg
            viewBox="0 0 20 20"
            className="h-3.5 w-3.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
          >
            <line x1="3" y1="15.5" x2="17" y2="15.5" />
            <line x1="10" y1="4.5" x2="10" y2="15.5" strokeDasharray="2 2" />
            <circle cx="10" cy="4.5" r="2" fill="currentColor" stroke="none" />
          </svg>
        </button>

        <button
          type="button"
          title="Top View"
          aria-label="Top view"
          onClick={() => {
            cameraStateRef.current.targetYaw = 0;
            cameraStateRef.current.targetPitch = 1.4;
            setCameraPreset("top");
          }}
          className={`flex h-7 w-7 items-center justify-center rounded-full transition ${
            cameraPreset === "top"
              ? "bg-zinc-800 text-white"
              : "text-zinc-500 hover:text-zinc-200"
          }`}
        >
          <svg
            viewBox="0 0 20 20"
            className="h-3.5 w-3.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
          >
            <polygon points="10 3 16.5 15.5 3.5 15.5" strokeLinejoin="round" />
            <circle
              cx="10"
              cy="11.5"
              r="1.5"
              fill="currentColor"
              stroke="none"
            />
          </svg>
        </button>
      </div>

      {/* WebGL Canvas */}
      <div
        ref={containerRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className="h-full w-full cursor-grab active:cursor-grabbing"
      />

      {/* Projected HTML Labels */}
      <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
        {mode === "series" && (
          <>
            {/* Quiet normative vertical scale markers: cold (ceiling) & flat (ground) */}
            <div
              ref={(el) => {
                labelRefs.current["random-line"] = el;
              }}
              className="absolute left-0 top-0 font-mono text-[10px] uppercase tracking-widest text-rose-400/75"
            >
              cold
            </div>
            <div
              ref={(el) => {
                labelRefs.current["flat-line"] = el;
              }}
              className="absolute left-0 top-0 font-mono text-[10px] uppercase tracking-widest text-emerald-400/70"
            >
              flat
            </div>

            {/* Active sliding base triangle vertex pills */}
            {activeSlotIndex < 3 &&
              baseWords.map((word, i) => (
                <div
                  key={`base-${i}-${word}`}
                  ref={(el) => {
                    labelRefs.current[`base-v-${i}`] = el;
                  }}
                  className="absolute left-0 top-0 rounded-full border border-emerald-500/50 bg-zinc-950/90 px-2.5 py-0.5 text-[11px] font-semibold tracking-wide text-emerald-100 shadow-lg backdrop-blur-xs"
                >
                  {word}
                </div>
              ))}

            {/* Planted pyramid peak labels + normative quality badge */}
            {pyramids.map((pyr, i) => {
              if (!pyr) return null;
              const badge = formatRankBadge(pyr, squishMetric);
              return (
                <div
                  key={`pyr-${i}-${pyr.word}`}
                  ref={(el) => {
                    labelRefs.current[`pyr-${i}`] = el;
                  }}
                  className="absolute left-0 top-0 flex flex-col items-center gap-0.5"
                >
                  <div
                    style={{ borderColor: badge.stroke }}
                    className="rounded-full border bg-zinc-950/95 px-3 py-0.5 text-xs font-semibold tracking-wide text-white shadow-lg"
                  >
                    {pyr.word}
                  </div>
                  <span
                    className={`font-mono text-[10px] font-semibold tracking-wide ${badge.textClass}`}
                  >
                    {badge.label}
                  </span>
                </div>
              );
            })}
          </>
        )}

        {mode === "guess-triangle" && guessWords && (
          <>
            {/* Quiet "typical" local-neighborhood ring marker */}
            <div
              ref={(el) => {
                labelRefs.current["typical-ring"] = el;
              }}
              className="absolute left-0 top-0 font-mono text-[10px] uppercase tracking-widest text-zinc-500"
            >
              typical
            </div>

            {/* Centered normative spread verdict inside the unfolded Guess Triangle */}
            <div
              ref={(el) => {
                labelRefs.current["guess-verdict"] = el;
              }}
              className={`absolute left-0 top-0 rounded-full border border-zinc-800/80 bg-zinc-950/85 px-3 py-0.5 font-mono text-[11px] font-semibold tracking-wide backdrop-blur-xs ${spreadStyle.textClass}`}
            >
              {spreadStyle.label}
            </div>

            {guessWords.map((word, i) => {
              const style = getPyramidTierStyle(pyramids[i], squishMetric);
              return (
                <div
                  key={`guess-${i}-${word}`}
                  ref={(el) => {
                    labelRefs.current[`guess-v-${i}`] = el;
                  }}
                  style={{ borderColor: style.stroke }}
                  className="absolute left-0 top-0 rounded-full border bg-zinc-950/95 px-3 py-0.5 text-xs font-semibold tracking-wide text-white shadow-lg"
                >
                  {word}
                </div>
              );
            })}
          </>
        )}
      </div>
    </div>
  );
}
