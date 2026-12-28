/** A slower reply says too little about the server's time, so it is asked for again. */
export const CLOCK_SAMPLE_TIMEOUT_MS = 3_000;
/** The pause before asking again after a missing or unusable reply. */
export const CLOCK_RETRY_MS = 1_000;

/** What to add to `performance.now()` to get the server's time. The device's wall clock is never used. */
export interface ClockSample {
  /** For the visible countdown. Half the round trip is the best guess for the way back. */
  offset: number;
  /**
   * For closing private views. The server cannot have read its clock before it was asked, so its time is
   * never ahead of this. A private view may close up to one round trip early, but not late.
   */
  latestOffset: number;
}

/** Null when the reply is not a time, or its round trip is impossible or too slow. */
export const clockSample = (serverNow: number, sentAt: number, receivedAt: number): ClockSample | null => {
  const roundTrip = receivedAt - sentAt;
  if (!Number.isFinite(serverNow) || !(roundTrip >= 0 && roundTrip <= CLOCK_SAMPLE_TIMEOUT_MS)) return null;
  return { offset: serverNow - (sentAt + receivedAt) / 2, latestOffset: serverNow - sentAt };
};

/** Null without a deadline or a usable clock sample. Zero means expired. */
export const secondsLeft = (deadline: number | undefined, offset: number | null) =>
  deadline == null || offset === null ? null : Math.max(0, Math.ceil((deadline - offset - performance.now()) / 1000));

/** Milliseconds a private view may stay open. Null, not zero, without a deadline or a usable clock sample. */
export const privateTimeLeft = (deadline: number | undefined, clock: ClockSample | null) =>
  deadline == null || clock === null ? null : Math.max(0, deadline - clock.latestOffset - performance.now());

/**
 * Only the newest question may set the sample. Starting a new one, or losing the connection, forgets the old
 * sample at once. `ask` sends one question and must report an error when no answer arrives in time.
 */
export const createClockSampler = (
  ask: (reply: (error: Error | null, serverNow: number) => void) => void,
  onSample: (clock: ClockSample | null) => void,
) => {
  let latest = 0;
  let retry: ReturnType<typeof setTimeout> | undefined;
  const clear = () => { latest += 1; clearTimeout(retry); onSample(null); };
  const sample = () => {
    clear();
    const order = latest;
    const sentAt = performance.now();
    ask((error, serverNow) => {
      if (order !== latest) return;
      latest += 1; // One reply per question.
      const clock = error ? null : clockSample(serverNow, sentAt, performance.now());
      if (clock) onSample(clock);
      else retry = setTimeout(sample, CLOCK_RETRY_MS);
    });
  };
  return { sample, clear };
};
