import { CLOCK_SAMPLE_EVENT, CLOCK_SAMPLE_TIMEOUT_MS, createClockSampler, secondsLeft } from "@morder/shared";
import { useEffect, useReducer, useState } from "react";
import { hostSocket } from "./socket";

/** Null until this connection has a usable sample. Asked for on connect and on return to the page, never because of a choice. */
export const useClockOffset = () => {
  const [offset, setOffset] = useState<number | null>(null);
  useEffect(() => {
    const { sample, clear } = createClockSampler((reply) => {
      const socketId = hostSocket.id;
      // Socket.IO would queue the question while offline; connecting asks again.
      if (!hostSocket.connected) return;
      hostSocket.timeout(CLOCK_SAMPLE_TIMEOUT_MS).emit(CLOCK_SAMPLE_EVENT, (error, serverNow) => {
        if (hostSocket.id === socketId) reply(error, serverNow);
      });
    }, (clock) => setOffset(clock?.offset ?? null));
    // A sleeping device can stop performance.now(), so returning takes a new sample.
    const onVisibility = () => { if (document.visibilityState === "visible") sample(); };
    hostSocket.on("connect", sample); hostSocket.on("disconnect", clear);
    document.addEventListener("visibilitychange", onVisibility); window.addEventListener("pageshow", sample);
    return () => {
      hostSocket.off("connect", sample); hostSocket.off("disconnect", clear);
      document.removeEventListener("visibilitychange", onVisibility); window.removeEventListener("pageshow", sample);
      clear();
    };
  }, []);
  return offset;
};

export const useCountdown = (deadline: number | undefined, offset: number | null) => {
  const [, refresh] = useReducer((count: number) => count + 1, 0);
  useEffect(() => {
    if (deadline == null || offset === null) return;
    const timer = window.setInterval(refresh, 250);
    return () => window.clearInterval(timer);
  }, [deadline, offset]);
  // Read the clock on every render: a stored time is stale when a deadline follows the untimed discussion.
  return secondsLeft(deadline, offset);
};
