import { useEffect, type RefObject } from "react";

type Listener = { remove: () => Promise<void> | void };

/**
 * Keep chat in the visible viewport, above the keyboard.
 *
 * Browsers shrink `visualViewport` when the keyboard opens, and the chat sizes
 * itself to that. Edge-to-edge Android web views (Capacitor 8, Android 15+)
 * do not: the keyboard covers the page and the viewport keeps its height, so
 * the composer sat under the keyboard and the customer could not see what
 * they typed. In the app the keyboard plugin reports the keyboard's height,
 * and the chat is never taller than the screen minus that height — whichever
 * of the two is smaller wins, so a web view that does resize is not counted
 * twice.
 */
export function useChatViewport(
  conversation: RefObject<HTMLElement | null>,
  followsBottom: RefObject<boolean>,
) {
  useEffect(() => {
    const root = document.documentElement;
    const viewport = window.visualViewport;
    let frame = 0;
    let keyboard = 0; // CSS px reported by the native keyboard, 0 when closed
    let fullHeight = window.innerHeight;
    let disposed = false;
    const listeners: Listener[] = [];

    const update = () => {
      // Do not counteract the customer's pinch-to-zoom accessibility gesture.
      const unzoomed = !viewport || viewport.scale === 1;
      if (keyboard === 0) fullHeight = window.innerHeight;
      const visible = unzoomed && viewport ? viewport.height : window.innerHeight;
      const height = keyboard > 0 ? Math.min(visible, fullHeight - keyboard) : visible;
      root.style.setProperty("--app-height", `${Math.max(0, Math.round(height))}px`);
      root.style.setProperty("--app-top", `${unzoomed && viewport ? viewport.offsetTop : 0}px`);
      const keyboardOpen =
        keyboard > 0 || (unzoomed && !!viewport && window.innerHeight - viewport.height > 120);
      root.toggleAttribute("data-chat-keyboard", keyboardOpen);
      if (followsBottom.current && conversation.current) {
        conversation.current.scrollTop = conversation.current.scrollHeight;
      }
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(update);
    };
    const setKeyboard = (height: number) => {
      keyboard = height > 0 ? height : 0;
      schedule();
    };

    root.setAttribute("data-chat-open", "");
    update();
    viewport?.addEventListener("resize", schedule);
    viewport?.addEventListener("scroll", schedule);
    window.addEventListener("resize", schedule);

    // Native keyboard height (app only; the browser build has no plugin).
    void (async () => {
      const cap = (
        window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }
      ).Capacitor;
      if (!cap?.isNativePlatform?.()) return;
      try {
        const { Keyboard } = await import("@capacitor/keyboard");
        const show = (info: { keyboardHeight: number }) => setKeyboard(info.keyboardHeight);
        const hide = () => setKeyboard(0);
        const handles = await Promise.all([
          Keyboard.addListener("keyboardWillShow", show),
          Keyboard.addListener("keyboardDidShow", show),
          Keyboard.addListener("keyboardWillHide", hide),
          Keyboard.addListener("keyboardDidHide", hide),
        ]);
        if (disposed) handles.forEach((handle) => void handle.remove());
        else listeners.push(...handles);
      } catch {
        /* plugin unavailable: the visual viewport still drives the layout */
      }
    })();

    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      listeners.forEach((handle) => void handle.remove());
      viewport?.removeEventListener("resize", schedule);
      viewport?.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      root.removeAttribute("data-chat-open");
      root.removeAttribute("data-chat-keyboard");
      root.style.removeProperty("--app-height");
      root.style.removeProperty("--app-top");
    };
  }, [conversation, followsBottom]);
}
