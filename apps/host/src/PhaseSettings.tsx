import { PHASE_SECONDS_LIMITS, type PhaseSeconds } from "@morder/shared";

/** Whole seconds as people say them: 45 or 1:30. */
export const clockText = (seconds: number) =>
  seconds < 60 ? `${seconds}` : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
const spoken = (seconds: number) => (seconds < 60 ? `${seconds} sek.` : `${clockText(seconds)} min.`);

const rows = [
  { phase: "night", name: "Nattevagt", step: 5, help: "Alle vælger et hus på telefonen." },
  { phase: "discussion", name: "Snak", step: 30, help: "Afstemningen åbner selv, når tiden er gået." },
  { phase: "voting", name: "Afstemning", step: 5, help: "Alle stemmer på telefonen." },
] as const;
const TIMED_DISCUSSION = 180;

/** The host's one place for time. Every change is checked and stored by the server before it is shown. */
export const PhaseSettings = ({ value, busy, onChange }: { value: PhaseSeconds; busy: boolean; onChange: (next: PhaseSeconds) => void }) => (
  <details className="phase-settings">
    <summary>
      <strong>Tider</strong>
      <span>Nattevagt {spoken(value.night)} · Snak {value.discussion == null ? "uden tidsgrænse" : spoken(value.discussion)} · Afstemning {spoken(value.voting)}</span>
    </summary>
    <label className="phase-switch">
      <input type="checkbox" checked={value.discussion != null} disabled={busy}
        onChange={(event) => onChange({ ...value, discussion: event.target.checked ? TIMED_DISCUSSION : null })} />
      <span><strong>Tidsgrænse for snakken</strong><small>Uden grænse starter I selv afstemningen.</small></span>
    </label>
    {rows.map(({ phase, name, step, help }) => {
      const seconds = value[phase];
      if (seconds == null) return null;
      const { min, max } = PHASE_SECONDS_LIMITS[phase];
      const move = (by: number) => onChange({ ...value, [phase]: Math.min(max, Math.max(min, seconds + by)) });
      return (
        <div className="role-control" key={phase}>
          <div className="phase-name"><strong>{name}</strong><small>{help}</small></div>
          <div>
            <button type="button" aria-label={`${name}: kortere`} disabled={busy || seconds <= min} onClick={() => move(-step)}>−</button>
            <span className="phase-value" role="status">{spoken(seconds)}</span>
            <button type="button" aria-label={`${name}: længere`} disabled={busy || seconds >= max} onClick={() => move(step)}>+</button>
          </div>
        </div>
      );
    })}
  </details>
);
