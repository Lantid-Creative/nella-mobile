// Sharing a file (receipt picture, statement PDF) from the native app.
//
// Android's WebView has no Web Share API and ignores blob: downloads, so a
// "Share" button that relied on them did nothing in the installed app. In
// the app the file is written to the app's cache folder and handed to the
// system share sheet (WhatsApp, Gallery, Files…). The browser build keeps
// using the Web Share API / download in cards/parts.tsx.
import { isNativeShell } from "./native";

export type NativeShareResult = "shared" | "cancelled" | "failed";

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const url = String(reader.result ?? "");
      resolve(url.slice(url.indexOf(",") + 1));
    };
    reader.onerror = () => reject(reader.error ?? new Error("read failed"));
    reader.readAsDataURL(blob);
  });
}

/** Null off the native app, so the caller can use the browser path instead. */
export async function shareFileNative(
  blob: Blob,
  filename: string,
  title: string,
): Promise<NativeShareResult | null> {
  if (!isNativeShell()) return null;
  try {
    const [{ Filesystem, Directory }, { Share }] = await Promise.all([
      import("@capacitor/filesystem"),
      import("@capacitor/share"),
    ]);
    const safeName = filename.replace(/[^\w.-]+/g, "-");
    const { uri } = await Filesystem.writeFile({
      path: safeName,
      data: await blobToBase64(blob),
      directory: Directory.Cache,
    });
    try {
      await Share.share({ title, files: [uri], dialogTitle: title });
      return "shared";
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return /cancel/i.test(message) ? "cancelled" : "failed";
    }
  } catch {
    return "failed";
  }
}

/**
 * Share plain text (account details, a payment link) through the system share
 * sheet. Android's WebView has no Web Share API, so without this the app could
 * only copy. Null off the native app.
 */
export async function shareTextNative(
  text: string,
  title?: string,
  url?: string,
): Promise<NativeShareResult | null> {
  if (!isNativeShell()) return null;
  try {
    const { Share } = await import("@capacitor/share");
    await Share.share({
      text,
      ...(title ? { title, dialogTitle: title } : {}),
      ...(url ? { url } : {}),
    });
    return "shared";
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return /cancel/i.test(message) ? "cancelled" : "failed";
  }
}
