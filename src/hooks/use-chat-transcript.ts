import { useCallback, useRef, useState } from "react";
import { loadChat, saveChat, type Card, type ChatMsg } from "@/lib/chat-store";
import type { usePendingReply } from "@/hooks/use-chat-behavior";

const uid = () => crypto.randomUUID();

/**
 * The conversation: what is on screen, what is saved on the phone (see
 * chat-store for what is kept), and Nella's delayed replies.
 */
export function useChatTranscript(
  phone: string | undefined,
  reply: ReturnType<typeof usePendingReply>,
  onSaveFailed: () => void,
) {
  const [msgs, setMsgs] = useState<ChatMsg[]>([]);
  const msgsRef = useRef<ChatMsg[]>([]);

  const load = useCallback((forPhone: string) => {
    const m = loadChat(forPhone);
    msgsRef.current = m;
    setMsgs(m);
  }, []);
  const commit = (next: ChatMsg[]) => {
    msgsRef.current = next;
    setMsgs(next);
    if (phone && !saveChat(phone, next)) onSaveFailed();
  };
  // No pretend typing: an answer is shown as soon as there is one. Only a
  // purely local answer may pass a short pause (LOCAL_REPLY_MS).
  const nellaSays = (parts: Omit<ChatMsg, "id" | "at" | "role">[], delay = 0) => {
    reply.schedule(() => {
      commit([
        ...msgsRef.current,
        ...parts.map((p) => ({ ...p, id: uid(), role: "nella" as const, at: Date.now() })),
      ]);
    }, delay);
  };
  const patch = (id: string, fn: (m: ChatMsg) => ChatMsg) =>
    commit(msgsRef.current.map((m) => (m.id === id ? fn(m) : m)));
  const say = (text: string, card?: Card) => nellaSays([card ? { text, card } : { text }]);
  /** Money answers: shown now, never written to the device. */
  const sayPrivately = (text: string) => nellaSays([{ text, ephemeral: true }]);

  return { msgs, msgsRef, load, commit, nellaSays, patch, say, sayPrivately };
}
