import { clamp, vary } from "./moment";

// The painted scene is always 1920 x 1080; CSS scales the whole stage.
export const W = 1920;
export const H = 1080;
type Rect = [number, number, number, number];

/** Measured bounds in huse.webp (sheet 0) and huse2.webp (sheet 1): facade, door opening, lit panes, chimney top. */
export interface Facade { sheet: 0 | 1; r: Rect; door: Rect; panes: Rect[]; chimney: [number, number] | null; colour: string }
/**
 * Sixteen different houses, one per seat. None is mirrored, so the painted light falls the same way on all.
 * Wide and narrow ones are mixed, so four always fit side by side. The two tallest stand in back rows.
 */
export const FACADES: Facade[] = [
  { sheet: 1, r: [1403, 13, 1724, 418], door: [1535, 277, 1591, 388], panes: [[1535, 97, 1594, 180], [1473, 277, 1504, 326], [1623, 277, 1655, 329]], chimney: [1655, 14], colour: "#2f5548" },
  { sheet: 0, r: [24, 15, 438, 423], door: [197, 227, 273, 383], panes: [[118, 228, 166, 304], [309, 228, 358, 304], [219, 92, 249, 139], [218, 176, 250, 214]], chimney: [134, 18], colour: "#2f6f73" },
  { sheet: 1, r: [864, 496, 1363, 862], door: [1085, 701, 1147, 830], panes: [[998, 588, 1030, 632], [1212, 588, 1244, 632], [950, 705, 1007, 750], [1226, 705, 1283, 750]], chimney: [1113, 497], colour: "#5e9aa6" },
  { sheet: 0, r: [471, 15, 863, 423], door: [633, 223, 707, 384], panes: [[546, 228, 595, 300], [747, 228, 797, 300]], chimney: [766, 16], colour: "#b5482f" },
  { sheet: 0, r: [901, 15, 1314, 424], door: [1075, 225, 1151, 384], panes: [[980, 230, 1032, 309], [1211, 230, 1262, 309], [1099, 94, 1127, 139]], chimney: [1005, 18], colour: "#2f4a78" },
  { sheet: 1, r: [526, 17, 861, 418], door: [666, 243, 731, 385], panes: [[592, 250, 633, 310], [767, 250, 810, 310], [770, 110, 802, 152]], chimney: [583, 18], colour: "#dba03c" },
  { sheet: 1, r: [15, 70, 527, 419], door: [217, 264, 281, 386], panes: [[133, 270, 190, 330], [315, 270, 370, 330]], chimney: [140, 71], colour: "#356a9c" },
  { sheet: 0, r: [1353, 15, 1755, 422], door: [1520, 223, 1597, 383], panes: [[1430, 230, 1482, 304], [1636, 230, 1687, 304]], chimney: [1655, 18], colour: "#a8322f" },
  { sheet: 0, r: [22, 454, 429, 867], door: [194, 663, 272, 825], panes: [[105, 670, 159, 746], [309, 670, 363, 746]], chimney: [118, 458], colour: "#d19a35" },
  { sheet: 1, r: [1381, 454, 1756, 862], door: [1493, 710, 1553, 831], panes: [[1621, 712, 1664, 768]], chimney: null, colour: "#e0c385" },
  { sheet: 0, r: [467, 459, 866, 867], door: [632, 669, 708, 825], panes: [[535, 668, 586, 740], [753, 668, 803, 740], [656, 539, 684, 579], [655, 624, 684, 667]], chimney: [787, 462], colour: "#5f8a5a" },
  { sheet: 1, r: [11, 482, 498, 862], door: [223, 700, 291, 829], panes: [[102, 697, 156, 750], [367, 697, 420, 750]], chimney: [406, 483], colour: "#c4553a" },
  { sheet: 1, r: [511, 486, 856, 862], door: [640, 697, 705, 830], panes: [[569, 695, 607, 750], [776, 628, 798, 672], [794, 740, 816, 780]], chimney: [583, 488], colour: "#54407c" },
  { sheet: 0, r: [901, 454, 1315, 865], door: [1075, 658, 1151, 823], panes: [[982, 668, 1034, 744], [1193, 668, 1244, 744]], chimney: [1003, 458], colour: "#c9b27c" },
  { sheet: 1, r: [892, 78, 1347, 419], door: [1023, 263, 1078, 387], panes: [[958, 257, 993, 308], [1106, 257, 1140, 308]], chimney: [1068, 80], colour: "#8fae58" },
  { sheet: 0, r: [1353, 455, 1760, 865], door: [1521, 663, 1598, 824], panes: [[1429, 670, 1481, 744], [1640, 670, 1691, 744]], chimney: [1671, 458], colour: "#8a3b52" },
];

export interface Place {
  seat: number;
  side: -1 | 1;
  row: number;
  x: number;
  /** Nominal house height. The door is always DOOR of it, whatever shape the facade has. */
  h: number;
  ground: number;
  scale: number;
  left: number;
  top: number;
  door: { x: number; y: number; w: number; h: number };
  /** Where this inhabitant stands when settled. */
  spot: { x: number; y: number };
  photo: { x: number; y: number; size: number };
  sign: { x: number; y: number; w: number; h: number };
}
export interface Town { places: Place[] }

/** The door is the yardstick of the whole picture: two metres, and the same share of every nominal house. */
export const DOOR = 0.389;
/** One gentle depth for houses, people and paving. build-harbour.mjs lays the paving with the same number. */
export const depthAt = (y: number) => (y + 2400) / (900 + 2400);
const BOTTOM = 1066;
const EDGE = 12;
const YARD = 0.9; // in doors: room for the inhabitant between the wall and the name
const doorOf = ({ door }: Facade) => door[3] - door[1];
const wide = (facade: Facade) => (facade.r[2] - facade.r[0]) / doorOf(facade);
const tall = (facade: Facade) => (facade.door[3] - facade.r[1]) / doorOf(facade);
const signHeight = (d: number) => clamp(d * 0.72, 50, 72);

/** Torvet: two neighbourhoods around an open middle. The seat number alone decides the home. */
export const layoutTown = (n: number): Town => {
  const left = Math.ceil(n / 2);
  const rows = left > 2 ? 2 : 1;
  const columns = rows === 2 ? Math.ceil(left / 2) : left;
  const centre = [0, 520, 400, 190, 84][columns]!;
  const lane = (W - 2 * EDGE - centre) / 2;
  const blocks = ([[-1, 0, left], [1, left, n - left]] as const).flatMap(([side, first, count]) => {
    const back = Math.min(columns, count);
    return [
      { side, row: 0, seats: Array.from({ length: back }, (_, i) => first + i) },
      { side, row: 1, seats: Array.from({ length: count - back }, (_, i) => first + back + i) },
    ].filter(({ seats }) => seats.length > 0);
  });
  const highest = (row: number) => Math.max(...blocks.filter((block) => block.row === row).flatMap(({ seats }) => seats.map((seat) => tall(FACADES[seat % FACADES.length]!))));

  /** All homes with a door of `size` pixels at the depth y = 900, or nothing if they do not fit. */
  const attempt = (size: number): Place[] | null => {
    const lot = (d: number) => YARD * d + 6 + signHeight(d);
    const nearest = BOTTOM - lot(size);
    const farthest = rows === 2 ? nearest - (highest(1) + 0.08) * size - lot(size * 0.92) : nearest;
    const spare = farthest - (rows === 2 ? 505 : 620);
    if (spare < 0) return null;
    const arc = Math.min(90, spare * 0.75);
    const places: Place[] = [];
    for (const { side, row, seats } of blocks) {
      // Seats run left to right. On both sides the outer homes stand a little closer to us.
      const line = side < 0 ? [...seats].reverse() : seats;
      const lift = rows === 2 && row === 1 ? 0 : arc;
      const homes = line.map((seat, j) => {
        const facade = FACADES[seat % FACADES.length]!;
        const out = line.length > 1 ? j / (line.length - 1) : 0.5;
        const ground = (row === 0 ? farthest : nearest) - lift * (1 - out ** 1.25);
        const d = size * depthAt(ground);
        return { seat, facade, ground, d, w: wide(facade) * d };
      });
      const total = homes.reduce((sum, { w }) => sum + w, 0);
      const gap = Math.min(size * 0.7, (lane - total) / homes.length);
      if (gap < 4) return null;
      // A short front row keeps to the outside, so the middle stays open.
      let from = centre / 2 + (row === 1 ? lane - total - gap * homes.length : (lane - total - gap * homes.length) / 2);
      for (const { seat, facade, ground, d, w } of homes) {
        const { r, door } = facade;
        const scale = d / doorOf(facade);
        const x = W / 2 + side * (from + (gap + w) / 2);
        from += w + gap;
        const homeLeft = x - w / 2;
        // The doorstep is painted below the opening; the house stands where the step meets the paving.
        const homeTop = ground - (r[3] - r[1]) * scale;
        const opening = { x: homeLeft + (door[0] - r[0]) * scale, y: homeTop + (door[1] - r[1]) * scale, w: (door[2] - door[0]) * scale, h: d };
        const frame = d * 0.62;
        const signW = Math.min(w + gap - 8, d * 3.2);
        places.push({
          seat, side, row, x, h: d / DOOR, ground, scale, left: homeLeft, top: homeTop, door: opening,
          // Beside the door towards the middle, never in a straight line.
          spot: { x: opening.x + opening.w / 2 - side * d * (0.3 + 0.3 * vary(seat, 4)), y: ground + d * (0.5 + 0.22 * vary(seat, 5)) },
          photo: { x: opening.x + (opening.w - frame) / 2, y: opening.y - d * 0.17 - frame, size: frame },
          sign: { x: x - signW / 2, y: ground + d * YARD + 6, w: signW, h: signHeight(d) },
        });
      }
    }
    return places.sort((a, b) => a.seat - b.seat);
  };
  for (let size = 128; size > 40; size -= 1) {
    const places = attempt(size);
    if (places) return { places };
  }
  throw new Error(`No room for ${n} homes.`);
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
