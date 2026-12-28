import { useEffect } from "react";
import { initBackButton, isNativeShell, syncSystemBars } from "@/lib/native";
import { BACK_EVENT, handleBack } from "@/lib/back-stack";
import { setSecureScreen } from "@/lib/secure-screen";

/**
 * Wires the native shell: the Android back button, the system bars that
 * follow the app theme, and room for the keyboard. Does nothing in the browser.
 *
 * Keyboard: edge-to-edge Android web views are not resized by the keyboard,
 * so a field low on the page (sign-in, sign-up) would sit under it. While the
 * keyboard is up the page gets that much room at the bottom
 * (`--keyboard-inset`, see styles.css) and the focused field is scrolled into
 * view. The chat sizes itself (use-chat-viewport.ts).
 *
 * On iPhone the keyboard plugin shrinks the web view itself (resize "native"
 * in capacitor.config.ts), so the page needs no extra room there: adding it
 * would leave an empty band above the keyboard.
 */
export function useNativeShell() {
  // One back press on demand (UI tests, dev tools): the same path as the
  // hardware button, minus leaving the app.
  useEffect(() => {
    const back = () => {
      const index = (window.history.state as { __TSR_index?: number } | null)?.__TSR_index ?? 0;
      handleBack(index > 0, () => {});
    };
    window.addEventListener(BACK_EVENT, back);
    // iOS WebKit only applies :active (the pressed look in styles.css) when
    // the page listens for touches.
    const touch = () => {};
    document.addEventListener("touchstart", touch, { passive: true });
    return () => {
      window.removeEventListener(BACK_EVENT, back);
      document.removeEventListener("touchstart", touch);
    };
  }, []);

  useEffect(() => {
    if (!isNativeShell()) return;

    void initBackButton();
    // Privacy screen on from the first frame: Android already starts with
    // FLAG_SECURE (MainActivity), but on iPhone the app-switcher cover only
    // exists once the plugin is enabled — before, the snapshot showed the
    // chat, balances and account numbers until a card was revealed.
    void setSecureScreen(true);

    const applyBars = () => {
      const dark = document.documentElement.classList.contains("dark");
      void syncSystemBars(dark);
    };

    applyBars();

    const root = document.documentElement;
    let disposed = false;
    const handles: { remove: () => Promise<void> | void }[] = [];
    void import("@capacitor/keyboard")
      .then(async ({ Keyboard }) => {
        const ios =
          (
            window as unknown as { Capacitor?: { getPlatform?: () => string } }
          ).Capacitor?.getPlatform?.() === "ios";
        const shown = (info: { keyboardHeight: number }) => {
          if (!ios) {
            root.style.setProperty("--keyboard-inset", `${Math.max(0, info.keyboardHeight)}px`);
          }
          root.setAttribute("data-keyboard", "");
          if (root.hasAttribute("data-chat-open")) return;
          requestAnimationFrame(() => {
            const field = document.activeElement;
            if (field instanceof HTMLElement && field !== document.body) {
              field.scrollIntoView({ block: "center", behavior: "smooth" });
            }
          });
        };
        const hidden = () => {
          root.style.removeProperty("--keyboard-inset");
          root.removeAttribute("data-keyboard");
        };
        const added = await Promise.all([
          Keyboard.addListener("keyboardDidShow", shown),
          Keyboard.addListener("keyboardWillHide", hidden),
        ]);
        if (disposed) added.forEach((handle) => void handle.remove());
        else handles.push(...added);
      })
      .catch(() => {
        /* no keyboard plugin: nothing to adjust */
      });
    // The theme module announces every change with this event.
    window.addEventListener("nella-theme", applyBars);
    return () => {
      disposed = true;
      handles.forEach((handle) => void handle.remove());
      window.removeEventListener("nella-theme", applyBars);
    };
  }, []);
}
