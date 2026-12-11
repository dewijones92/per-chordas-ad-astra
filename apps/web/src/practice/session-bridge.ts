import { createContext, useContext } from 'react';

export interface PlayAlongHandle {
  playingLoop: () => boolean;
  pause: () => void;
}

export interface SessionBridge {
  register: (handle: PlayAlongHandle) => () => void;
  passEnded: () => void;
  playbackStopped: () => void;
  itemGone: (path: string) => void;
  unkeptTake: (unkept: boolean) => void;
}

export const NO_BRIDGE: SessionBridge = {
  register: () => () => undefined,
  passEnded: () => undefined,
  playbackStopped: () => undefined,
  itemGone: () => undefined,
  unkeptTake: () => undefined,
};

export const SessionBridgeContext = createContext<SessionBridge>(NO_BRIDGE);

export function useSessionBridge(): SessionBridge {
  return useContext(SessionBridgeContext);
}
