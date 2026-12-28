import type { PlayerAppearance } from "@morder/shared";
import folkAUrl from "./assets/folkA.webp";
import folkBUrl from "./assets/folkB.webp";
import { drawFigure, loadImage, prepareFigures, type FigureArt } from "./figure";
import { DOOR, type Place } from "./layout";
import type { Moment } from "./moment";
import { poseFigure } from "./pose";

let art: Promise<FigureArt> | undefined;

/** One townsperson at rest, drawn by the same painter as on the shared screen. Used by the phone. */
export const drawPreview = async (canvas: HTMLCanvasElement, appearance: PlayerAppearance) => {
  const ctx = canvas.getContext("2d")!;
  art ??= Promise.all([folkAUrl, folkBUrl].map(loadImage)).then(([folkA, folkB]) => prepareFigures({ folkA: folkA!, folkB: folkB! }, ctx));
  const ready = await art.catch((error: unknown) => { art = undefined; throw error; });
  // A body is 0.346 of the house height out on the square. The rest is room for a hat.
  const h = (canvas.height * 0.82) / 0.346;
  const place: Place = {
    seat: 0, side: -1, row: 0, x: 0, h, ground: 0, scale: 1, left: 0, top: -h, door: { x: -h * 0.09, y: -h * DOOR, w: h * 0.18, h: h * DOOR },
    spot: { x: 0, y: h * 0.25 }, photo: { x: 0, y: 0, size: 0 }, sign: { x: 0, y: 0, w: 0, h: 0 },
  };
  const moment: Moment = { key: "preview", kind: "discussion", round: 1, seats: [{ id: "preview", alive: true }], outcome: null, focus: null, fromDark: false, day: 60, morningEnds: null };
  const pose = poseFigure(place, moment, 0, null, undefined, true);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.translate(canvas.width / 2 - pose.x, canvas.height * 0.94 - pose.y);
  drawFigure(ctx, ready, pose, pose.x + 400, appearance);
};
