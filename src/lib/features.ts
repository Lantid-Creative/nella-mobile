// Feature switches (Dec 2026).
//
// App v2: the server now reads bill and account photos (POST
// /converse/snap) and transcribes voice (POST /converse/voice), so both are
// on. What either produces is only ever a draft: a snapped bill becomes a
// payment preview for review, and a voice transcript waits as "I heard: …"
// until the customer taps Send. Money still needs a quote and an approval.
// Turning one off again also means removing the CAMERA / RECORD_AUDIO
// permissions, the iOS usage strings, the store copy and data-safety answers.
export const FEATURES = {
  photoPayments: true,
  voiceNotes: true,
} as const;
