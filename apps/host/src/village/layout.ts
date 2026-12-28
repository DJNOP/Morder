import { clamp, vary } from "./moment";

// The painted scene is always 1920 x 1080; CSS scales the whole stage.
export const W = 1920;
export const H = 1080;
type Rect = [number, number, number, number];

/** Measured bounds in huse.webp: facade, door opening, lit panes, things on the wall, chimney top. */
export const FACADES: { r: Rect; door: Rect; panes: Rect[]; things: Rect[]; chimney: [number, number] }[] = [
  { r: [24, 15, 438, 423], door: [197, 227, 273, 383], panes: [[118, 228, 166, 304], [309, 228, 358, 304], [219, 92, 249, 139], [218, 176, 250, 214]], things: [[98, 338, 156, 414], [306, 318, 398, 414]], chimney: [134, 18] },
  { r: [471, 15, 863, 423], door: [633, 223, 707, 384], panes: [[546, 228, 595, 300], [747, 228, 797, 300]], things: [[509, 342, 564, 414], [559, 388, 586, 416], [752, 356, 836, 414]], chimney: [766, 16] },
  { r: [901, 15, 1314, 424], door: [1075, 225, 1151, 384], panes: [[980, 230, 1032, 309], [1211, 230, 1262, 309], [1099, 94, 1127, 139]], things: [[958, 350, 1022, 414], [1207, 338, 1265, 414]], chimney: [1005, 18] },
  { r: [1353, 15, 1755, 422], door: [1520, 223, 1597, 383], panes: [[1430, 230, 1482, 304], [1636, 230, 1687, 304]], things: [[1405, 338, 1493, 414], [1634, 338, 1689, 414]], chimney: [1655, 18] },
  { r: [22, 454, 429, 867], door: [194, 663, 272, 825], panes: [[105, 670, 159, 746], [309, 670, 363, 746]], things: [[69, 770, 129, 860], [315, 788, 398, 858]], chimney: [118, 458] },
  { r: [467, 459, 866, 867], door: [632, 669, 708, 825], panes: [[535, 668, 586, 740], [753, 668, 803, 740], [656, 539, 684, 579], [655, 624, 684, 667]], things: [[518, 782, 580, 860], [744, 790, 822, 858]], chimney: [787, 462] },
  { r: [901, 454, 1315, 865], door: [1075, 658, 1151, 823], panes: [[982, 668, 1034, 744], [1193, 668, 1244, 744]], things: [[988, 838, 1036, 858]], chimney: [1003, 458] },
  { r: [1353, 455, 1760, 865], door: [1521, 663, 1598, 824], panes: [[1429, 670, 1481, 744], [1640, 670, 1691, 744]], things: [[1393, 798, 1466, 856], [1668, 802, 1712, 856]], chimney: [1671, 458] },
];
/** Eight facades, then the same eight mirrored and repainted: [facade, wall, door]. */
export const HOMES: [number, string | null, string][] = [
  [0, null, "#2f6f73"], [1, null, "#b5482f"], [2, null, "#2f4a78"], [3, null, "#a8322f"],
  [4, null, "#d19a35"], [5, null, "#5f8a5a"], [6, null, "#c9b27c"], [7, null, "#8a3b52"],
  [4, "#7d5c3c", "#5e9aa6"], [5, "#2c7a80", "#dba03c"], [6, "#a8583a", "#2f5548"], [7, "#5c9c80", "#c4553a"],
  [0, "#44648f", "#e0c385"], [1, "#7a628f", "#8fae58"], [2, "#a86a74", "#54407c"], [3, "#d6b04c", "#356a9c"],
];

export interface Place {
  seat: number;
  side: -1 | 1;
  row: number;
  x: number;
  h: number;
  ground: number;
  scale: number;
  left: number;
  top: number;
  door: { x: number; y: number; w: number; h: number };
  /** Where this inhabitant stands when settled. */
  spot: { x: number; y: number };
  sign: { x: number; y: number; w: number; h: number };
}
export interface Town { places: Place[]; centre: number }

const TOP = 258;
const BOTTOM = 1066;
const EDGE = 12;
const signHeight = (h: number) => clamp(h * 0.3, 58, 76);
const YARD = 0.44;
const lotHeight = (h: number) => h * (1 + YARD) + 6 + signHeight(h);

/** Torvet: two neighbourhoods around an open middle. The seat number alone decides the home. */
export const layoutTown = (n: number): Town => {
  const left = Math.ceil(n / 2);
  const rows = left > 2 ? 2 : 1;
  const columns = rows === 2 ? Math.ceil(left / 2) : left;
  const centre = [0, 560, 520, 400, 330][columns]!;
  const lane = (W - 2 * EDGE - centre) / 2;
  let h = Math.min(400, (lane / columns - 6) / 1.02);
  while (lotHeight(h) * rows > BOTTOM - TOP - 60) h -= 1;
  const pitch = Math.min(lane / columns, h * 1.14);
  const spare = BOTTOM - TOP - lotHeight(h) * rows;
  const arc = Math.min(150, spare * 0.8);
  const places: Place[] = [];
  for (const [side, count] of [[-1, left], [1, n - left]] as const) {
    const back = Math.min(columns, count);
    const start = centre / 2 + (lane - columns * pitch) / 2;
    for (let i = 0; i < count; i += 1) {
      const row = i < back ? 0 : 1;
      const inRow = row ? count - back : back;
      const nth = row ? i - back : i;
      // j = 0 is closest to the middle; a short front row fills from the outside, so the middle stays open.
      const j = side < 0 ? back - 1 - nth : nth + (back - inRow);
      const seat = places.length;
      const x = W / 2 + side * (start + (j + 0.5) * pitch);
      const top = TOP + (spare - arc) * (row ? 1 : 0.3) + row * lotHeight(h) + arc * (back > 1 ? (j / (back - 1)) ** 1.25 : 0.5);
      const { r, door } = FACADES[HOMES[seat % HOMES.length]![0]]!;
      const mirrored = HOMES[seat % HOMES.length]![1] !== null;
      const scale = h / 411;
      const width = (r[2] - r[0]) * scale;
      const ground = top + h;
      const doorLeft = mirrored ? r[2] - door[2] : door[0] - r[0];
      const homeTop = ground - (r[3] - r[1]) * scale;
      const homeLeft = x - width / 2;
      const opening = { x: homeLeft + doorLeft * scale, y: homeTop + (door[1] - r[1]) * scale, w: (door[2] - door[0]) * scale, h: (door[3] - door[1]) * scale };
      const signW = pitch - 8;
      places.push({
        seat, side, row, x, h, ground, scale, left: homeLeft, top: homeTop, door: opening,
        // Beside the door towards the middle, never in a straight line.
        spot: { x: opening.x + opening.w / 2 - side * h * (0.12 + 0.13 * vary(seat, 4)), y: ground + h * (0.31 + 0.09 * vary(seat, 5)) },
        sign: { x: x - signW / 2, y: ground + h * YARD + 6, w: signW, h: signHeight(h) },
      });
    }
  }
  return { places, centre };
};

/** Whole name on at most two lines. Returns the lines and the font size that fits the sign. */
export const fitName = (name: string, width: number, height: number, measure: (text: string) => number) => {
  const size = (lines: string[]) => Math.min((height * 0.94) / (lines.length * 1.04), width / Math.max(...lines.map(measure)));
  const letters = [...name];
  let best = { lines: [name], size: Math.min(size([name]), height * 0.56) };
  let bestScore = best.size;
  letters.forEach((letter, i) => {
    if (i === 0 || letters[i - 1] === " ") return;
    const atSpace = letter === " ";
    const lines = [letters.slice(0, atSpace ? i + 1 : i).join(""), letters.slice(atSpace ? i + 1 : i).join("")];
    const fitted = size([lines[0]!.trimEnd(), lines[1]!]);
    // Splitting inside a word must buy clearly larger letters than a break at a space.
    const score = fitted * (atSpace ? 1 : 0.75);
    if (score > bestScore) { best = { lines, size: fitted }; bestScore = score; }
  });
  return best;
};
