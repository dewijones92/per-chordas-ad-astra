export const RAW_MICROPHONE: MediaStreamConstraints = {
  audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
};

export interface MicrophoneHandlers {
  onOpen(stream: MediaStream): () => void;
  onReady?(): void;
  onRefused(message: string): void;
}

export function stopStream(stream: MediaStream): void {
  stream.getTracks().forEach((t) => {
    t.stop();
  });
}

export function openMicrophone(label: string, handlers: MicrophoneHandlers): () => void {
  let closed = false;
  let teardown: (() => void) | null = null;
  let pending: Promise<MediaStream>;
  try {
    pending = navigator.mediaDevices.getUserMedia(RAW_MICROPHONE);
  } catch (e) {
    pending = Promise.reject(e instanceof Error ? e : new Error(String(e)));
  }
  pending
    .then((stream) => {
      if (closed) {
        stopStream(stream);
        console.info(`dewidebug ${label} stopped before the microphone opened; released it`);
        return;
      }
      let release: () => void;
      try {
        release = handlers.onOpen(stream);
      } catch (e) {
        stopStream(stream);
        throw e;
      }
      teardown = () => {
        release();
        stopStream(stream);
      };
      handlers.onReady?.();
    })
    .catch((e: unknown) => {
      const message = e instanceof Error ? e.message : String(e);
      console.warn(`dewidebug ${label} microphone refused`, { message });
      handlers.onRefused(message);
    });
  return () => {
    if (closed) return;
    closed = true;
    teardown?.();
    teardown = null;
  };
}
