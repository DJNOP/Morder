import { CLOCK_SAMPLE_EVENT, CLOCK_SAMPLE_TIMEOUT_MS, createClockSampler, privateTimeLeft, secondsLeft, type ClockSample } from "@morder/shared";
import { useEffect, useReducer, useState } from "react";
import { playerSocket } from "./socket";

/** Null until this connection has a usable sample. Asked for on connect and on return to the page, never because of a choice. */
export const useServerClock = () => {
  const [clock, setClock] = useState<ClockSample | null>(null);
  useEffect(() => {
    const { sample, clear } = createClockSampler((reply) => {
      const socketId = playerSocket.id;
      // Socket.IO would queue the question while offline; connecting asks again.
      if (!playerSocket.connected) return;
      playerSocket.timeout(CLOCK_SAMPLE_TIMEOUT_MS).emit(CLOCK_SAMPLE_EVENT, (error, serverNow) => {
        if (playerSocket.id === socketId) reply(error, serverNow);
      });
    }, setClock);
    // A sleeping device can stop performance.now(), so the sample is dropped on hiding and taken again on return.
    const onVisibility = () => (document.visibilityState === "hidden" ? clear() : sample());
    playerSocket.on("connect", sample); playerSocket.on("disconnect", clear);
    document.addEventListener("visibilitychange", onVisibility); window.addEventListener("pageshow", sample);
    return () => {
      playerSocket.off("connect", sample); playerSocket.off("disconnect", clear);
      document.removeEventListener("visibilitychange", onVisibility); window.removeEventListener("pageshow", sample);
      clear();
    };
  }, []);
  return clock;
};

export const useCountdown = (deadline: number | undefined, offset: number | null) => {
  const [, refresh] = useReducer((count: number) => count + 1, 0);
  useEffect(() => {
    if (deadline == null || offset === null) return;
    const interval = window.setInterval(refresh, 250);
    const expiry = window.setTimeout(refresh, Math.max(0, Math.ceil(deadline - offset - performance.now())));
    return () => { window.clearInterval(interval); window.clearTimeout(expiry); };
  }, [deadline, offset]);
  return secondsLeft(deadline, offset);
};

/**
 * True from the earliest moment the server can have passed the deadline, which may be just before the countdown ends.
 * It stays true: a later clock sample must not bring a night view back. No sample means unknown, not expired.
 */
export const useExpired = (deadline: number | undefined, clock: ClockSample | null) => {
  const [expired, setExpired] = useState(false);
  // Read the clock on every render, so a view that opens late is already expired.
  if (!expired && privateTimeLeft(deadline, clock) === 0) setExpired(true);
  useEffect(() => {
    const left = privateTimeLeft(deadline, clock);
    if (left === null) return;
    const timer = window.setTimeout(() => setExpired(true), left);
    return () => window.clearTimeout(timer);
  }, [deadline, clock]);
  return expired;
};
