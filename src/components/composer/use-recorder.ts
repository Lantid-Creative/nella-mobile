import { useCallback, useEffect, useRef, useState } from "react";

// The composer's microphone (app v2). Records with MediaRecorder and samples
// the input level for the live waveform. Leaving the app, unmounting or a
// lost microphone always stops the tracks; nothing is uploaded from here.

export const MAX_RECORDING_S = 60;
export const MIN_RECORDING_MS = 600;
const BARS = 28;

export type Recording = { blob: Blob; seconds: number };

export function useRecorder(onInterrupted: (message: string) => void) {
  const [seconds, setSeconds] = useState(0);
  const [levels, setLevels] = useState<number[]>(() => Array(BARS).fill(0.08));
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const audio = useRef<AudioContext | null>(null);
  const chunks = useRef<Blob[]>([]);
  const startedAt = useRef(0);
  const frame = useRef(0);
  const tick = useRef<number | null>(null);
  const generation = useRef(0);
  const interrupted = useRef(onInterrupted);
  interrupted.current = onInterrupted;

  const teardown = useCallback(() => {
    cancelAnimationFrame(frame.current);
    if (tick.current !== null) window.clearInterval(tick.current);
    tick.current = null;
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    void audio.current?.close().catch(() => {});
    audio.current = null;
    recorder.current = null;
    setLevels(Array(BARS).fill(0.08));
  }, []);

  /** Open the microphone and record. Resolves false (with a message) when it can't. */
  const start = useCallback(async (): Promise<{ ok: true } | { ok: false; message: string }> => {
    const token = ++generation.current;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined")
      return {
        ok: false,
        message: "Voice isn’t available on this device. Type your message instead.",
      };
    let media: MediaStream;
    try {
      media = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
      });
    } catch {
      return {
        ok: false,
        message:
          "Nella needs the microphone for voice. Allow it in your phone’s settings, then hold to talk.",
      };
    }
    if (token !== generation.current || document.hidden) {
      media.getTracks().forEach((track) => track.stop());
      return { ok: false, message: "" };
    }
    stream.current = media;
    const mimeType = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm", "audio/ogg"].find(
      (type) => MediaRecorder.isTypeSupported?.(type),
    );
    const active = new MediaRecorder(media, mimeType ? { mimeType } : undefined);
    recorder.current = active;
    chunks.current = [];
    active.ondataavailable = (event) => {
      if (event.data.size) chunks.current.push(event.data);
    };
    media.getAudioTracks().forEach((track) =>
      track.addEventListener("ended", () => {
        if (recorder.current === active) {
          generation.current++;
          teardown();
          interrupted.current("The microphone stopped. Hold to talk again.");
        }
      }),
    );
    try {
      const Ctx =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (Ctx) {
        const context = new Ctx();
        audio.current = context;
        const analyser = context.createAnalyser();
        analyser.fftSize = 512;
        context.createMediaStreamSource(media).connect(analyser);
        const data = new Uint8Array(analyser.fftSize);
        let last = 0;
        const sample = (now: number) => {
          frame.current = requestAnimationFrame(sample);
          if (now - last < 70) return;
          last = now;
          analyser.getByteTimeDomainData(data);
          let sum = 0;
          for (const v of data) sum += ((v - 128) / 128) ** 2;
          const rms = Math.sqrt(sum / data.length);
          const level = Math.min(1, Math.max(0.08, rms * 4));
          setLevels((prev) => [...prev.slice(1), level]);
        };
        frame.current = requestAnimationFrame(sample);
      }
    } catch {
      /* no waveform: recording still works */
    }
    startedAt.current = Date.now();
    setSeconds(0);
    tick.current = window.setInterval(() => {
      const elapsed = (Date.now() - startedAt.current) / 1000;
      setSeconds(Math.floor(elapsed));
    }, 250);
    active.start(250);
    return { ok: true };
  }, [teardown]);

  /** Stop and hand back the audio; null when too short or nothing was captured. */
  const stop = useCallback((): Promise<Recording | null> => {
    const active = recorder.current;
    const token = generation.current;
    if (!active || active.state === "inactive") {
      generation.current++;
      teardown();
      return Promise.resolve(null);
    }
    const elapsed = Date.now() - startedAt.current;
    return new Promise((resolve) => {
      active.onstop = () => {
        const blob = new Blob(chunks.current, { type: active.mimeType || "audio/webm" });
        teardown();
        if (token !== generation.current || elapsed < MIN_RECORDING_MS || !blob.size) {
          resolve(null);
          return;
        }
        resolve({ blob, seconds: Math.max(1, Math.round(elapsed / 1000)) });
      };
      try {
        active.stop();
      } catch {
        teardown();
        resolve(null);
      }
    });
  }, [teardown]);

  const discard = useCallback(() => {
    generation.current++;
    const active = recorder.current;
    if (active && active.state !== "inactive") {
      active.onstop = null;
      try {
        active.stop();
      } catch {
        /* already stopped */
      }
    }
    chunks.current = [];
    teardown();
  }, [teardown]);

  useEffect(() => () => discard(), [discard]);

  return { seconds, levels, start, stop, discard };
}
