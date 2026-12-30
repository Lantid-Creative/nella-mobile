#!/usr/bin/env node
// Nella's own alert sound (31 Dec 2026): the chime a money-in notification
// plays on iPhone and Android.
//
// Synthesised here, from nothing, so it is ours and can be re-made at any
// time: three soft bell notes climbing a major triad (G5, B5, D6), each with
// a 6 ms attack, a few quiet overtones that die away faster than the note,
// and an exponential tail. About 1.2 s long, peak at -4 dBFS so it never
// clips or sounds harsh on a phone speaker.
//
// Writes the same 16-bit mono 44.1 kHz WAV to:
//   android/app/src/main/res/raw/nella_alert.wav  (the "money in" channel's sound)
//   ios/App/App/nella_alert.wav                   (aps.sound = "nella_alert.wav")
//
// The server names these files (nella src/lib/push-style.ts NELLA_ALERT_*):
// keep the file name if you change the sound.
//
//   node scripts/make-alert-sound.mjs

import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const RATE = 44_100;
const LENGTH_S = 1.2;

/** [start s, frequency Hz, loudness, decay time constant s] */
const NOTES = [
  [0.0, 783.99, 0.8, 0.22], // G5
  [0.12, 987.77, 0.85, 0.24], // B5
  [0.24, 1174.66, 1.0, 0.36], // D6, rings out
];

/** Bell-like partials: [frequency ratio, loudness, decay factor vs the note]. */
const PARTIALS = [
  [1, 1, 1],
  [2, 0.22, 0.55],
  [3, 0.07, 0.35],
  [4.2, 0.03, 0.2],
];

const ATTACK_S = 0.006;
const PEAK = 10 ** (-4 / 20);

export function renderChime() {
  const n = Math.round(RATE * LENGTH_S);
  const out = new Float64Array(n);
  for (const [start, freq, gain, tau] of NOTES) {
    const s0 = Math.round(start * RATE);
    for (let i = s0; i < n; i++) {
      const t = (i - s0) / RATE;
      const attack = t < ATTACK_S ? Math.sin((Math.PI / 2) * (t / ATTACK_S)) : 1;
      let v = 0;
      for (const [ratio, amp, decay] of PARTIALS) {
        v += amp * Math.exp(-t / (tau * decay)) * Math.sin(2 * Math.PI * freq * ratio * t);
      }
      out[i] += gain * attack * v;
    }
  }
  // A short fade to true silence at the very end: no click.
  const fade = Math.round(0.08 * RATE);
  for (let i = 0; i < fade; i++) out[n - 1 - i] *= i / fade;
  let max = 0;
  for (const v of out) max = Math.max(max, Math.abs(v));
  const scale = max ? PEAK / max : 0;
  const pcm = new Int16Array(n);
  for (let i = 0; i < n; i++) pcm[i] = Math.round(out[i] * scale * 32767);
  return pcm;
}

export function wavBytes(pcm) {
  const data = Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  const h = Buffer.alloc(44);
  h.write("RIFF", 0, "ascii");
  h.writeUInt32LE(36 + data.length, 4);
  h.write("WAVE", 8, "ascii");
  h.write("fmt ", 12, "ascii");
  h.writeUInt32LE(16, 16); // PCM header size
  h.writeUInt16LE(1, 20); // PCM
  h.writeUInt16LE(1, 22); // mono
  h.writeUInt32LE(RATE, 24);
  h.writeUInt32LE(RATE * 2, 28); // bytes per second
  h.writeUInt16LE(2, 32); // block align
  h.writeUInt16LE(16, 34); // bits per sample
  h.write("data", 36, "ascii");
  h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

const TARGETS = ["android/app/src/main/res/raw/nella_alert.wav", "ios/App/App/nella_alert.wav"];

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const bytes = wavBytes(renderChime());
  for (const rel of TARGETS) {
    const file = resolve(ROOT, rel);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, bytes);
    console.log(`wrote ${rel} (${bytes.length} bytes, ${LENGTH_S}s)`);
  }
}
