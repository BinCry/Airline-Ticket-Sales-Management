"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { ApiClientError, resolveApiClientErrorMessage } from "@/lib/api-client";
import { loadActiveAuthSession } from "@/lib/auth-session";
import { SUPPORT_CHAT_EVENT } from "@/lib/realtime-stream";
import {
  closeMyConversation,
  fetchMyConversation,
  fetchMyMessages,
  markMyMessagesRead,
  sendMyMessage,
  startMyConversation,
  SUPPORT_CHAT_REFRESH_MS,
  type CustomerConversation,
  type SupportMessage
} from "@/lib/support-chat-api";
import {
  createMessageIdKeeper,
  fetchNewMessages,
  mergeSupportMessages
} from "@/lib/support-chat-messages";

const CUSTOMER_PERMISSION = "customer.self_service";
const SEND_ERROR = "Chưa gửi được tin nhắn. Bạn thử lại nhé.";

interface SupportChatState {
  conversation: CustomerConversation | null;
  draft: string;
  error: string;
  isBusy: boolean;
  messages: SupportMessage[];
  status: "loading" | "ready" | "unavailable";
}

const initialState: SupportChatState = {
  conversation: null,
  draft: "",
  error: "",
  isBusy: false,
  messages: [],
  status: "loading"
};

function readAccessToken(): string | null {
  const session = loadActiveAuthSession();
  return session?.user.permissions.includes(CUSTOMER_PERMISSION) ? session.accessToken : null;
}

/**
 * Trạng thái chat với nhân viên của khách đang đăng nhập.
 * isViewing là true khi khách đang mở tab Nhân viên.
 */
export function useSupportChat(userId: number | null | undefined, isViewing: boolean) {
  const [state, setState] = useState(initialState);
  // Tăng khi đổi tài khoản, để kết quả của người trước bị bỏ.
  const versionRef = useRef(0);
  const conversationIdRef = useRef<number | null>(null);
  // Chỉ tiến theo tin đã tải; tin tự gửi có thể có mã lớn hơn tin chưa nhận.
  const cursorRef = useRef(0);
  const isViewingRef = useRef(isViewing);
  const refreshRef = useRef({ isRunning: false, needsRerun: false });
  const messageIdsRef = useRef(createMessageIdKeeper());

  const patch = useCallback((version: number, next: Partial<SupportChatState>) => {
    if (version === versionRef.current) {
      setState((current) => ({ ...current, ...next }));
    }
  }, []);

  const showConversation = useCallback((conversation: CustomerConversation | null) => {
    const nextId = conversation?.id ?? null;
    const isSame = conversationIdRef.current === nextId;

    if (!isSame) {
      conversationIdRef.current = nextId;
      cursorRef.current = 0;
    }
    setState((current) => ({
      ...current,
      conversation,
      messages: isSame ? current.messages : [],
      status: "ready"
    }));
  }, []);

  const refresh = useCallback(async () => {
    const run = refreshRef.current;

    if (run.isRunning) {
      run.needsRerun = true;
      return;
    }
    run.isRunning = true;

    try {
      do {
        run.needsRerun = false;
        const version = versionRef.current;
        const accessToken = readAccessToken();

        if (!accessToken) {
          patch(version, { status: "unavailable" });
          continue;
        }

        try {
          const conversation = (await fetchMyConversation(accessToken)) ?? null;
          if (version !== versionRef.current) {
            continue;
          }
          showConversation(conversation);

          if (!conversation || !isViewingRef.current) {
            continue;
          }

          const incoming = await fetchNewMessages(
            (afterId) => fetchMyMessages(accessToken, afterId),
            cursorRef.current
          );
          if (version !== versionRef.current || conversationIdRef.current !== conversation.id) {
            continue;
          }
          cursorRef.current = incoming.at(-1)?.id ?? cursorRef.current;
          setState((current) => ({
            ...current,
            messages: mergeSupportMessages(current.messages, incoming)
          }));

          if (conversation.unreadCount > 0 && document.visibilityState === "visible") {
            await markMyMessagesRead(accessToken, cursorRef.current);
            patch(version, { conversation: { ...conversation, unreadCount: 0 } });
          }
        } catch {
          // Đã có nội dung thì giữ nguyên và thử lại ở lượt sau.
          if (version === versionRef.current) {
            setState((current) =>
              current.status === "ready" ? current : { ...current, status: "unavailable" }
            );
          }
        }
      } while (run.needsRerun);
    } finally {
      run.isRunning = false;
    }
  }, [patch, showConversation]);

  useEffect(() => {
    versionRef.current += 1;
    conversationIdRef.current = null;
    cursorRef.current = 0;
    messageIdsRef.current.clear();
    setState(initialState);

    if (userId && readAccessToken()) {
      void refresh();
    } else if (userId) {
      setState({ ...initialState, status: "unavailable" });
    }
  }, [refresh, userId]);

  useEffect(() => {
    isViewingRef.current = isViewing;

    if (!userId || !readAccessToken()) {
      return;
    }

    const handleChange = () => void refresh();
    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        void refresh();
      }
    };
    window.addEventListener(SUPPORT_CHAT_EVENT, handleChange);
    document.addEventListener("visibilitychange", handleVisibility);

    let timer: ReturnType<typeof setInterval> | undefined;
    if (isViewing) {
      void refresh();
      timer = setInterval(handleChange, SUPPORT_CHAT_REFRESH_MS);
    }

    return () => {
      window.removeEventListener(SUPPORT_CHAT_EVENT, handleChange);
      document.removeEventListener("visibilitychange", handleVisibility);
      clearInterval(timer);
    };
  }, [isViewing, refresh, userId]);

  const setDraft = useCallback((draft: string) => {
    setState((current) => ({ ...current, draft }));
  }, []);

  /** Chạy một thao tác; lỗi thì giữ nội dung đang gõ và tải lại trạng thái thật. */
  const perform = useCallback(
    async (action: (accessToken: string) => Promise<() => void>) => {
      const version = versionRef.current;
      const accessToken = readAccessToken();

      if (!accessToken) {
        patch(version, { error: "Phiên đăng nhập đã hết hạn. Bạn đăng nhập lại nhé." });
        return;
      }

      patch(version, { error: "", isBusy: true });
      try {
        const applyResult = await action(accessToken);
        if (version === versionRef.current) {
          applyResult();
        }
      } catch (error) {
        patch(version, {
          error:
            error instanceof ApiClientError
              ? resolveApiClientErrorMessage(error, SEND_ERROR)
              : SEND_ERROR
        });
      } finally {
        patch(version, { isBusy: false });
        void refresh();
      }
    },
    [patch, refresh]
  );

  const start = useCallback(
    (bookingCode: string) =>
      perform(async (accessToken) => {
        const message = state.draft.trim();
        const code = bookingCode.trim();
        const conversation = await startMyConversation(accessToken, {
          bookingCode: code || null,
          clientMessageId: messageIdsRef.current.idFor(message),
          message
        });
        return () => {
          messageIdsRef.current.clear();
          showConversation(conversation);
          setDraft("");
        };
      }),
    [perform, setDraft, showConversation, state.draft]
  );

  const send = useCallback(
    () =>
      perform(async (accessToken) => {
        const body = state.draft.trim();
        const message = await sendMyMessage(accessToken, body, messageIdsRef.current.idFor(body));
        return () => {
          messageIdsRef.current.clear();
          setState((current) => ({
            ...current,
            draft: "",
            messages: mergeSupportMessages(current.messages, [message])
          }));
        };
      }),
    [perform, state.draft]
  );

  const close = useCallback(
    () =>
      perform(async (accessToken) => {
        const conversation = await closeMyConversation(accessToken);
        return () => showConversation(conversation);
      }),
    [perform, showConversation]
  );

  return { ...state, close, refresh, send, setDraft, start };
}

export type SupportChat = ReturnType<typeof useSupportChat>;
