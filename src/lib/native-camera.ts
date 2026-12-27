import { Capacitor } from "@capacitor/core";

export type NativePhoto =
  | { kind: "photo"; file: File; url: string }
  | { kind: "cancelled" }
  | { kind: "denied" }
  | { kind: "failed" };

/** True inside the Android/iOS app, where the phone's own camera and photo picker are used. */
export const hasNativeCamera = () => Capacitor.isNativePlatform();

const DENIED = /permission|denied|not authorized/i;

/** Base64 picture data (no data: prefix) as a Blob. */
export function base64Blob(data: string, type: string): Blob {
  const clean = data.replace(/^data:[^,]*,/, "");
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
}
const CANCEL = /cancel|no image picked|dismiss/i;

/**
 * Open the phone's own camera app (or its photo picker) and hand back the
 * picture as a File. Cancelling is a normal outcome, not an error.
 */
export async function takeNativePhoto(source: "camera" | "library"): Promise<NativePhoto> {
  try {
    const { Camera, CameraResultType, CameraSource } = await import("@capacitor/camera");
    // The picture comes back as data, not a file path: reading the camera's
    // temporary file back through the WebView failed on some phones ("Couldn't
    // get that photo", owner 27 Dec 2026). 1600px is plenty to read a bill.
    const photo = await Camera.getPhoto({
      source: source === "camera" ? CameraSource.Camera : CameraSource.Photos,
      resultType: CameraResultType.Base64,
      quality: 80,
      width: 1600,
      correctOrientation: true,
      saveToGallery: false,
      allowEditing: false,
    });
    const ext = (photo.format || "jpeg").toLowerCase().replace("jpg", "jpeg");
    const type = `image/${ext}`;
    let blob: Blob | null = null;
    if (photo.base64String) blob = base64Blob(photo.base64String, type);
    else if (photo.webPath) blob = await (await fetch(photo.webPath)).blob();
    if (!blob || blob.size < 100) return { kind: "failed" };
    const file = new File([blob], `nella-photo.${ext === "jpeg" ? "jpg" : ext}`, { type });
    return { kind: "photo", file, url: URL.createObjectURL(file) };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (DENIED.test(message)) return { kind: "denied" };
    if (CANCEL.test(message)) return { kind: "cancelled" };
    return { kind: "failed" };
  }
}
