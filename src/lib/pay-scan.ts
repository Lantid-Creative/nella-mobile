// Scan to pay (28 Dec 2026): point the camera at a Nella pay-link QR code and
// the usual pay-a-request flow opens for it (money-requests.ts) — who is
// asking, how much, then the approval sheet. Scanning alone never pays.
//
// Same scanner as the ticket check-in on the business side: the phone's own
// camera app takes one picture (native-camera.ts, the camera permission the
// app already has) and the QR code is read from it on the phone — by the
// WebView's BarcodeDetector where it exists (Android), otherwise by a small
// decoder loaded on demand (iPhone). The picture is not kept or sent anywhere.

import { parseRequestCode } from "./money-requests";
import { hasNativeCamera, takeNativePhoto } from "./native-camera";

export const NOT_A_PAY_CODE = "This isn’t a Nella payment code.";

/**
 * The request code in what a QR code holds, or null. Strict: only a Nella
 * pay link — https://usenella.com/r/CODE (what the app's own QR encodes) or
 * the app link creative.lantid.nella://r/CODE / …://pay?code=CODE. A bare
 * code, another site, another path, http:, or a link with a username, port
 * or extra text is refused, so a stranger's QR can never start anything else.
 */
export function payCodeFromScan(raw: string): string | null {
  if (typeof raw !== "string") return null;
  const text = raw.trim();
  if (!text || text.length > 200 || /\s/.test(text)) return null;
  if (!/^(?:https:\/\/|creative\.lantid\.nella:)/i.test(text)) return null;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (url.username || url.password || url.port) return null;
  return parseRequestCode(text);
}

type Detector = { detect: (image: ImageBitmapSource) => Promise<{ rawValue?: string }[]> };

function nativeDetector(): Detector | null {
  const Ctor = (
    globalThis as unknown as {
      BarcodeDetector?: new (options: { formats: string[] }) => Detector;
    }
  ).BarcodeDetector;
  if (!Ctor) return null;
  try {
    return new Ctor({ formats: ["qr_code"] });
  } catch {
    return null;
  }
}

/** Read the QR code in a picture, or "" when there is none. On-device only. */
export async function readQr(file: Blob): Promise<string> {
  const bitmap = await createImageBitmap(file);
  try {
    const detector = nativeDetector();
    if (detector) {
      const found = await detector.detect(bitmap);
      const value = found[0]?.rawValue?.trim();
      if (value) return value;
    }
    // No BarcodeDetector (iPhone), or it saw nothing: decode the pixels.
    const scale = Math.min(1, 1200 / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return "";
    context.drawImage(bitmap, 0, 0, width, height);
    const pixels = context.getImageData(0, 0, width, height);
    const { default: jsQR } = await import("jsqr");
    return jsQR(pixels.data, width, height)?.data?.trim() ?? "";
  } finally {
    bitmap.close?.();
  }
}

export type ScanResult =
  | { kind: "code"; code: string }
  | { kind: "not_nella" }
  | { kind: "no_qr" }
  | { kind: "denied" }
  | { kind: "cancelled" }
  | { kind: "failed" };

/** Scan to pay is offered in the installed app only (the browser build hides it). */
export const canScanToPay = (): boolean => hasNativeCamera();

/** Take one picture with the phone's camera and read a Nella pay code from it. */
export async function scanPayCode(): Promise<ScanResult> {
  const photo = await takeNativePhoto("camera");
  if (photo.kind !== "photo") return { kind: photo.kind };
  try {
    const value = await readQr(photo.file);
    if (!value) return { kind: "no_qr" };
    const code = payCodeFromScan(value);
    return code ? { kind: "code", code } : { kind: "not_nella" };
  } catch {
    return { kind: "failed" };
  } finally {
    URL.revokeObjectURL(photo.url);
  }
}
