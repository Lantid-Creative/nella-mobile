import { useEffect } from "react";
import { initBackButton, isNativeShell, syncSystemBars } from "@/lib/native";

/**
 * Wires the native shell: the Android back button, the system bars that
 * follow the app theme, and room for the keyboard. Does nothing in the browser.
 *
 * Keyboard: edge-to-edge Android web views are not resized by the keyboard,
 * so a field low on the page (sign-in, sign-up) would sit under it. While the
 * keyboard is up the page gets that much room at the bottom
 * (`--keyboard-inset`, see styles.css) and the focused field is scrolled into
 * view. The chat sizes itself (use-chat-viewport.ts).
 */
export function useNativeShell() {
  useEffect(() => {
    if (!isNativeShell()) return;

    void initBackButton();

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
        const shown = (info: { keyboardHeight: number }) => {
          root.style.setProperty("--keyboard-inset", `${Math.max(0, info.keyboardHeight)}px`);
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
