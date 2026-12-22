import { Capacitor } from "@capacitor/core";

export type NativePhoto =
  | { kind: "photo"; file: File; url: string }
  | { kind: "cancelled" }
  | { kind: "denied" }
  | { kind: "failed" };

/** True inside the Android/iOS app, where the phone's own camera and photo picker are used. */
export const hasNativeCamera = () => Capacitor.isNativePlatform();

const DENIED = /permission|denied|not authorized/i;
const CANCEL = /cancel|no image picked|dismiss/i;

/**
 * Open the phone's own camera app (or its photo picker) and hand back the
 * picture as a File. Cancelling is a normal outcome, not an error.
 */
export async function takeNativePhoto(source: "camera" | "library"): Promise<NativePhoto> {
  try {
    const { Camera, CameraResultType, CameraSource } = await import("@capacitor/camera");
    const photo = await Camera.getPhoto({
      source: source === "camera" ? CameraSource.Camera : CameraSource.Photos,
      resultType: CameraResultType.Uri,
      quality: 85,
      width: 2000,
      correctOrientation: true,
      saveToGallery: false,
      allowEditing: false,
    });
    if (!photo.webPath) return { kind: "failed" };
    const blob = await (await fetch(photo.webPath)).blob();
    const ext = photo.format || "jpeg";
    const type = blob.type.startsWith("image/") ? blob.type : `image/${ext}`;
    const file = new File([blob], `nella-photo.${ext}`, { type });
    return { kind: "photo", file, url: URL.createObjectURL(file) };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (DENIED.test(message)) return { kind: "denied" };
    if (CANCEL.test(message)) return { kind: "cancelled" };
    return { kind: "failed" };
  }
}
