import type { Vec2, Vec3 } from "@/lib/geometry";

export type Triangle = [Vec2, Vec2, Vec2];

export const clamp = (n: number, a: number, b: number) =>
  Math.min(b, Math.max(a, n));

export const mix = (a: Vec2, b: Vec2, t: number): Vec2 => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
];

/** Evenly spaced strokes across a triangle, as one SVG path. */
export function lines(a: Vec2, b: Vec2, c: Vec2, count: number, fanPower?: number) {
  let path = "";
  for (let i = 1; i < count; i++) {
    const t = i / count;
    // In the review fans, concentrate the strands toward each corner.
    // This leaves the center open for the verdict without masking any lines.
    const start = mix(a, b, fanPower ? t ** fanPower : t);
    const end = fanPower ? mix(c, b, (1 - t) ** fanPower) : mix(a, c, t);
    path += `M${start[0].toFixed(1)} ${start[1].toFixed(1)}L${end[0].toFixed(1)} ${end[1].toFixed(1)}`;
  }
  return path;
}

/** A round's guess triangle drawn around (cx, cy), its furthest corner `scale * radius` out. */
export function spreadShape(
  vertices: [Vec3, Vec3, Vec3],
  scale: number,
  radius: number,
  cy: number,
  cx = 600,
): Triangle {
  const factor =
    (scale * radius) / Math.max(0.01, ...vertices.map(([x, y]) => Math.hypot(x, y)));
  return vertices.map(([x, y]) => [cx + x * factor, cy - y * factor]) as Triangle;
}

/**
 * Lay a triangle out flat from its three side lengths, longest side along the
 * bottom. Side i joins corners i and i+1. Returns the corners in their original
 * order, fitted inside a box and centered on `cx`, with the base on `baseY`.
 */
export function flatTriangle(
  edges: [number, number, number],
  box: { width: number; height: number; cx: number; baseY: number },
): Triangle {
  const k = edges.indexOf(Math.max(...edges));
  const length = edges[k];
  const fromLeft = edges[(k + 2) % 3];
  const fromRight = edges[(k + 1) % 3];
  const x = (fromLeft ** 2 - fromRight ** 2 + length ** 2) / (2 * length);
  const y = Math.sqrt(Math.max(0, fromLeft ** 2 - x ** 2));
  const scale = Math.min(box.width / length, box.height / Math.max(y, 0.001));
  const left = box.cx - (scale * length) / 2;
  const points: Triangle = [[0, 0], [0, 0], [0, 0]];
  points[k] = [left, box.baseY];
  points[(k + 1) % 3] = [left + scale * length, box.baseY];
  points[(k + 2) % 3] = [left + scale * x, box.baseY - scale * y];
  return points;
}
