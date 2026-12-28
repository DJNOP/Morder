import type { RoomQueryResult } from "@morder/shared";

const STORAGE_KEY = "morder:player-session:v1";

export interface StoredPlayerSession {
  roomCode: string;
  reconnectToken: string;
}

export const readStoredSession = (): StoredPlayerSession | null => {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const value = JSON.parse(raw) as Partial<StoredPlayerSession>;
    if (
      typeof value.roomCode !== "string" ||
      typeof value.reconnectToken !== "string" ||
      value.reconnectToken.length < 20
    ) {
      window.localStorage.removeItem(STORAGE_KEY);
      return null;
    }
    return {
      roomCode: value.roomCode,
      reconnectToken: value.reconnectToken,
    };
  } catch {
    return null;
  }
};

export const storeSession = (session: StoredPlayerSession) => {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  } catch {
    // The live page session still works if storage is unavailable.
  }
};

/** A join link for another room, or a broken one, must never resume the stored room. */
export const sessionToResume = (
  query: RoomQueryResult,
  stored: StoredPlayerSession | null,
) =>
  query.status === "missing" ||
  (query.status === "valid" && query.roomCode === stored?.roomCode)
    ? stored
    : null;

/** Clears only the given session; another tab may have stored a newer one. */
export const clearStoredSession = (session: StoredPlayerSession) => {
  try {
    const stored = readStoredSession();
    if (
      stored?.roomCode === session.roomCode &&
      stored.reconnectToken === session.reconnectToken
    ) {
      window.localStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // Nothing else is required when storage is unavailable.
  }
};
