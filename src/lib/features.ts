// Feature switches (Dec 2026).
//
// Photo ("Snap to pay") and voice-note requests never left the device: the
// server cannot read a bill photo or transcribe audio yet. Their entry points
// are hidden and the app no longer asks for camera or microphone permission.
// The code stays so they can return once the backend supports them — turning
// one back on also means restoring the CAMERA / RECORD_AUDIO permissions, the
// iOS usage strings, the store descriptions and the data-safety answers.
export const FEATURES = {
  photoPayments: false,
  voiceNotes: false,
} as const;
