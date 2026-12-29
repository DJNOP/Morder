import { CLOTHING_COLOURS, FIGURE_COUNT, type ClothingColour, type PlayerAppearance } from "@morder/shared";
import { useEffect, useRef, useState } from "react";

const colourNames: Record<ClothingColour, string> = {
  blue: "Blå", teal: "Havgrøn", green: "Grøn", yellow: "Gul", red: "Rød", plum: "Blomme", cream: "Creme",
};
const choices: (ClothingColour | null)[] = [null, ...(Object.keys(CLOTHING_COLOURS) as ClothingColour[])];
const nameOf = (colour: ClothingColour | null) => (colour ? colourNames[colour] : "Eget tøj");

/** The player's own townsperson, exactly as the shared screen draws it. Every tap is saved by the server. */
export const AppearancePicker = ({ saved, pending, locked, onChange }: {
  saved: PlayerAppearance;
  /** Sent, but not yet acknowledged. */
  pending: PlayerAppearance | null;
  locked: boolean;
  onChange: (next: PlayerAppearance) => void;
}) => {
  const shown = pending ?? saved;
  const { figure, colour } = shown;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    // The painter and its two picture sheets are fetched only here, after joining.
    void import("../../host/src/village/preview")
      .then(({ drawPreview }) => { if (active && canvasRef.current) return drawPreview(canvasRef.current, { figure, colour }); })
      .then(() => { if (active) setFailed(false); }, () => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [figure, colour]);
  const step = (by: number) => onChange({ figure: (figure + by + FIGURE_COUNT) % FIGURE_COUNT, colour });
  return (
    <section className="appearance" aria-label="Din figur">
      <div className="figure-row">
        <button type="button" className="secondary-button" aria-label="Forrige figur" disabled={locked} onClick={() => step(-1)}>‹</button>
        <canvas ref={canvasRef} width={300} height={400} role="img" aria-label={`Figur ${figure + 1} af ${FIGURE_COUNT}, ${nameOf(colour)}`} />
        <button type="button" className="secondary-button" aria-label="Næste figur" disabled={locked} onClick={() => step(1)}>›</button>
      </div>
      {failed ? <p className="photo-status">Figuren kan ikke vises her. Valget virker stadig.</p> : null}
      <div className="swatches" role="group" aria-label="Tøjets farve">
        {choices.map((choice) => (
          <button type="button" key={choice ?? "own"} className="swatch" aria-label={nameOf(choice)} aria-pressed={choice === colour} disabled={locked}
            style={choice ? { background: CLOTHING_COLOURS[choice] } : undefined} onClick={() => onChange({ figure, colour: choice })}>
            {choice === colour ? <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 13 10 19 20 6" /></svg> : null}
          </button>
        ))}
      </div>
      <p className="photo-status" role="status">{pending ? "Gemmer …" : `Tøj: ${nameOf(colour)}`}</p>
    </section>
  );
};
