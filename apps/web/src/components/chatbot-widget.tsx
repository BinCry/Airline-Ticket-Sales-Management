"use client";

import { useEffect, useRef, useState } from "react";

import { ChatMessageView } from "@/components/chat-message-view";
import { SupportChatPanel } from "@/components/support-chat-panel";
import { useSupportChat } from "@/components/use-support-chat";
import { AUTH_SESSION_UPDATED_EVENT, loadActiveAuthSession } from "@/lib/auth-session";
import {
  EMPTY_FLIGHT_SLOTS,
  resolveChatIntent,
  type ChatIntent,
  type FlightSlots
} from "@/lib/chat-assistant-intent";
import { buildAssistantReply } from "@/lib/chat-assistant-reply";
import {
  clearConversation,
  loadConversation,
  saveConversation,
  type StoredChatMessage
} from "@/lib/chat-assistant-storage";
import {
  chatbotModeConfig,
  chatbotModeOrder,
  looksLikeWeatherQuestion,
  redactBookingCodes,
  type ChatAuthor,
  type ChatMode,
  type ChatbotApiMessage,
  type ChatbotApiResponse
} from "@/lib/chatbot-shared";
import { getVietnamTodayIso } from "@/lib/public-flight-date";

function createMessage(
  role: ChatAuthor,
  content: string,
  extra: Omit<StoredChatMessage, "content" | "id" | "role"> = {}
): StoredChatMessage {
  return {
    ...extra,
    content,
    id: `${role}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    role
  };
}

function createInitialMessages(mode: ChatMode) {
  return [createMessage("assistant", chatbotModeConfig[mode].welcome)];
}

function createInitialMessagesByMode(): Record<ChatMode, StoredChatMessage[]> {
  return {
    support: createInitialMessages("support"),
    travel: createInitialMessages("travel")
  };
}

// Đã trò chuyện thì cần nói vì sao nội dung biến mất.
function createMessagesAfterSignOut(mode: ChatMode, previousMessages: StoredChatMessage[]) {
  const messages = createInitialMessages(mode);

  if (previousMessages.some((message) => message.role === "user")) {
    messages.push(
      createMessage(
        "assistant",
        "Phiên đăng nhập đã kết thúc nên mình đã xóa cuộc trò chuyện trước để giữ riêng tư cho bạn.",
        { actions: [{ href: "/login", label: "Đăng nhập" }] }
      )
    );
  }

  return messages;
}

const emptySlotsByMode: Record<ChatMode, FlightSlots> = {
  support: EMPTY_FLIGHT_SLOTS,
  travel: EMPTY_FLIGHT_SLOTS
};

const assistantPendingLabels: Record<Exclude<ChatIntent["kind"], "none">, string> = {
  "flight-search": "Đang tìm chuyến bay...",
  "flight-status": "Đang xem tình trạng chuyến...",
  booking: "Đang xem đặt chỗ...",
  staff: "Đang tìm cách liên hệ..."
};

// Trình duyệt chặn lưu trữ có thể báo lỗi ngay khi đọc thuộc tính này.
function getSessionStorage(): Storage | undefined {
  try {
    return window.sessionStorage;
  } catch {
    return undefined;
  }
}

// Câu hỏi về đặt chỗ và câu trả lời của nó chỉ ở trong trình duyệt của khách.
export function buildOutboundMessages(messages: StoredChatMessage[]): ChatbotApiMessage[] {
  return messages
    .filter((message) => !message.isPrivate && !message.pending)
    .map(({ content, role }) => ({ content: redactBookingCodes(content), role }));
}

export function buildPendingLabel(mode: ChatMode, content: string) {
  if (looksLikeWeatherQuestion(content)) {
    return "AI đang kiểm tra thời tiết...";
  }

  return mode === "travel" ? "AI đang gợi ý điểm đến..." : "Trợ lý đang trả lời...";
}

export function resolveRequestMode(mode: ChatMode, content: string): ChatMode {
  if (mode === "travel") {
    return mode;
  }

  return looksLikeWeatherQuestion(content) ? "travel" : mode;
}

function buildFallbackErrorMessage(mode: ChatMode) {
  if (mode === "travel") {
    return "Mình vừa gặp chút trục trặc khi lấy gợi ý AI. Bạn có thể thử lại với ngân sách, số ngày hoặc điểm khởi hành rõ hơn để mình hỗ trợ tiếp.";
  }

  return "Mình vừa gặp chút trục trặc. Bạn có thể hỏi lại về check-in, hành lý, đổi vé hoặc mở trang hỗ trợ để được tiếp tục trợ giúp.";
}

const starterPromptLimit = 2;

// Câu hỏi gần nhất, trừ câu xin gặp nhân viên, để khách khỏi gõ lại.
export function findQuestionForStaff(messages: StoredChatMessage[]): string {
  const questions = messages.filter(
    (message) =>
      message.role === "user" &&
      resolveChatIntent(message.content, EMPTY_FLIGHT_SLOTS, getVietnamTodayIso()).kind !== "staff"
  );

  return questions.at(-1)?.content ?? "";
}

function ResetIcon() {
  return (
    <svg
      aria-hidden="true"
      className="chatbot-icon"
      fill="none"
      viewBox="0 0 24 24"
    >
      <path
        d="M20 6v5h-5"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2"
      />
      <path
        d="M4 18v-5h5"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2"
      />
      <path
        d="M6.1 9a7 7 0 0 1 11.8-2.6L20 8.5"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2"
      />
      <path
        d="M17.9 15a7 7 0 0 1-11.8 2.6L4 15.5"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2"
      />
    </svg>
  );
}

function SendIcon() {
  return (
    <svg
      aria-hidden="true"
      className="chatbot-icon"
      fill="none"
      viewBox="0 0 24 24"
    >
      <path
        d="m21 3-6.8 18-3.6-8.1L3 9.3 21 3Z"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2"
      />
      <path
        d="m10.6 12.9 4.1-4.1"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2"
      />
    </svg>
  );
}

export function ChatbotWidget() {
  const [isOpen, setIsOpen] = useState(false);
  const [isSearchPanelVisible, setIsSearchPanelVisible] = useState(false);
  const [activeMode, setActiveMode] = useState<ChatMode>("support");
  const [isStaffTab, setIsStaffTab] = useState(false);
  const [draftByMode, setDraftByMode] = useState<Record<ChatMode, string>>({
    support: "",
    travel: ""
  });
  const [errorByMode, setErrorByMode] = useState<Record<ChatMode, string>>({
    support: "",
    travel: ""
  });
  const [isPendingByMode, setIsPendingByMode] = useState<Record<ChatMode, boolean>>({
    support: false,
    travel: false
  });
  const [messagesByMode, setMessagesByMode] = useState(createInitialMessagesByMode);
  const [slotsByMode, setSlotsByMode] = useState(emptySlotsByMode);
  // undefined: chưa đọc nội dung đã lưu. null: khách chưa đăng nhập.
  const [userId, setUserId] = useState<number | null | undefined>(undefined);
  const userIdRef = useRef<number | null>(null);
  const conversationVersionRef = useRef(0);
  const conversationRef = useRef<HTMLDivElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const hasOpenedRef = useRef(false);

  const staffChat = useSupportChat(userId, isOpen && isStaffTab);
  const unreadCount = staffChat.conversation?.unreadCount ?? 0;

  useEffect(() => {
    const readUserId = () => loadActiveAuthSession()?.user.id ?? null;
    const currentUserId = readUserId();
    const stored = loadConversation(getSessionStorage(), currentUserId);

    if (stored) {
      setMessagesByMode(stored.messagesByMode);
      setSlotsByMode(stored.slotsByMode);
    }
    userIdRef.current = currentUserId;
    setUserId(currentUserId);

    function handleSessionChange() {
      const previousUserId = userIdRef.current;
      const nextUserId = readUserId();

      if (previousUserId === nextUserId) {
        return;
      }

      userIdRef.current = nextUserId;
      setUserId(nextUserId);

      // Khách vừa đăng nhập thì giữ nội dung; đăng xuất hoặc đổi tài khoản thì xóa.
      if (previousUserId !== null) {
        conversationVersionRef.current += 1;
        clearConversation(getSessionStorage());
        setMessagesByMode((previousState) =>
          nextUserId === null
            ? {
                support: createMessagesAfterSignOut("support", previousState.support),
                travel: createMessagesAfterSignOut("travel", previousState.travel)
              }
            : createInitialMessagesByMode()
        );
        setSlotsByMode(emptySlotsByMode);
        setDraftByMode({ support: "", travel: "" });
        setErrorByMode({ support: "", travel: "" });
        setIsPendingByMode({ support: false, travel: false });
      }
    }

    window.addEventListener(AUTH_SESSION_UPDATED_EVENT, handleSessionChange);
    window.addEventListener("storage", handleSessionChange);
    return () => {
      window.removeEventListener(AUTH_SESSION_UPDATED_EVENT, handleSessionChange);
      window.removeEventListener("storage", handleSessionChange);
    };
  }, []);

  useEffect(() => {
    if (userId !== undefined) {
      saveConversation(getSessionStorage(), userId, { messagesByMode, slotsByMode });
    }
  }, [messagesByMode, slotsByMode, userId]);

  useEffect(() => {
    const mediaQuery = window.matchMedia("(max-width: 820px)");
    const searchPanel = document.querySelector<HTMLElement>(".search-panel");

    if (!searchPanel) {
      return;
    }

    const updateVisibility = () => {
      const rect = searchPanel.getBoundingClientRect();
      setIsSearchPanelVisible(
        mediaQuery.matches && rect.bottom > 0 && rect.top < window.innerHeight
      );
    };

    updateVisibility();
    window.addEventListener("resize", updateVisibility);
    window.addEventListener("scroll", updateVisibility, { passive: true });
    return () => {
      window.removeEventListener("resize", updateVisibility);
      window.removeEventListener("scroll", updateVisibility);
    };
  }, []);

  const activeConfig = chatbotModeConfig[activeMode];
  const activeDraft = draftByMode[activeMode];
  const activeError = errorByMode[activeMode];
  const activeMessages = messagesByMode[activeMode];
  const isPending = isPendingByMode[activeMode];
  const showPromptGrid = !activeMessages.some((message) => message.role === "user");
  const starterPrompts = activeConfig.prompts.slice(0, starterPromptLimit);

  useEffect(() => {
    if (!isOpen) {
      if (hasOpenedRef.current) {
        // Nút có thể ở cuối trang, nên không cuộn theo khi trả tiêu điểm về nút.
        requestAnimationFrame(() => triggerRef.current?.focus({ preventScroll: true }));
      }
      return;
    }

    hasOpenedRef.current = true;
    requestAnimationFrame(() => closeButtonRef.current?.focus());
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setIsOpen(false);
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !conversationRef.current) {
      return;
    }

    const conversationElement = conversationRef.current;
    const messageElements = Array.from(
      conversationElement.querySelectorAll<HTMLElement>(".chat-message")
    );
    const latestMessage = messageElements.at(-1);

    if (!latestMessage) {
      return;
    }

    const conversationRect = conversationElement.getBoundingClientRect();
    const latestMessageRect = latestMessage.getBoundingClientRect();
    const latestMessageOffset =
      latestMessageRect.top - conversationRect.top + conversationElement.scrollTop;

    if (latestMessage.dataset.chatRole === "assistant") {
      conversationElement.scrollTop = Math.max(0, latestMessageOffset - 14);
      return;
    }

    conversationElement.scrollTop = Math.max(
      0,
      latestMessageOffset - conversationElement.clientHeight + latestMessageRect.height + 20
    );
  }, [activeMessages.length, activeMode, isOpen, isPending, isStaffTab]);

  async function submitMessage(rawContent: string) {
    const content = rawContent.trim();

    if (!content || isPending) {
      return;
    }

    const currentMode = activeMode;
    const session = loadActiveAuthSession();
    const conversationVersion = conversationVersionRef.current;
    const intent = resolveChatIntent(content, slotsByMode[currentMode], getVietnamTodayIso());
    const requestMode = resolveRequestMode(currentMode, content);
    const isPrivate = intent.kind === "booking";
    const userMessage = createMessage("user", content, { isPrivate });
    const pendingMessage = createMessage(
      "assistant",
      intent.kind === "none"
        ? buildPendingLabel(requestMode, content)
        : assistantPendingLabels[intent.kind],
      { pending: true }
    );
    const outboundMessages = [...messagesByMode[currentMode], userMessage];

    function replacePendingMessage(message: StoredChatMessage) {
      setMessagesByMode((previousState) => ({
        ...previousState,
        [currentMode]: previousState[currentMode].map((item) =>
          item.id === pendingMessage.id ? message : item
        )
      }));
    }

    setMessagesByMode((previousState) => ({
      ...previousState,
      [currentMode]: [...previousState[currentMode], userMessage, pendingMessage]
    }));
    setDraftByMode((previousState) => ({
      ...previousState,
      [currentMode]: ""
    }));
    setErrorByMode((previousState) => ({
      ...previousState,
      [currentMode]: ""
    }));
    setIsPendingByMode((previousState) => ({
      ...previousState,
      [currentMode]: true
    }));

    // Người dùng đã đổi thì câu trả lời này thuộc về người trước, phải bỏ.
    const isStale = () => conversationVersion !== conversationVersionRef.current;

    try {
      if (intent.kind !== "none") {
        const { reply, slots, ...extra } = await buildAssistantReply(intent, {
          session,
          slots: slotsByMode[currentMode]
        });

        if (!isStale()) {
          setSlotsByMode((previousState) => ({ ...previousState, [currentMode]: slots }));
          replacePendingMessage(createMessage("assistant", reply, extra));
        }
        return;
      }

      const response = await fetch("/api/chatbot", {
        body: JSON.stringify({
          messages: buildOutboundMessages(outboundMessages),
          mode: requestMode
        }),
        headers: {
          "Content-Type": "application/json"
        },
        method: "POST"
      });

      const data = (await response.json()) as ChatbotApiResponse;

      if (!response.ok || !data.reply) {
        throw new Error("Không nhận được phản hồi hợp lệ từ chatbot.");
      }

      if (!isStale()) {
        replacePendingMessage(createMessage("assistant", data.reply, { actions: data.actions }));
      }
    } catch {
      if (isStale()) {
        return;
      }

      setErrorByMode((previousState) => ({
        ...previousState,
        [currentMode]:
          currentMode === "travel"
            ? "Gợi ý du lịch đang chậm. Bạn thử lại sau ít phút nhé."
            : "Mình chưa xử lý được yêu cầu hỗ trợ này. Bạn thử hỏi lại ngắn gọn hơn nhé."
      }));
      replacePendingMessage(
        createMessage("assistant", buildFallbackErrorMessage(currentMode), { isPrivate })
      );
    } finally {
      if (!isStale()) {
        setIsPendingByMode((previousState) => ({
          ...previousState,
          [currentMode]: false
        }));
      }
    }
  }

  // Khách tự quyết định có gửi câu hỏi được điền sẵn hay không.
  function openStaffTab() {
    if (!staffChat.draft && (!staffChat.conversation || staffChat.conversation.status === "CLOSED")) {
      staffChat.setDraft(findQuestionForStaff(activeMessages));
    }
    setIsStaffTab(true);
  }

  // Trên màn hình nhỏ, khung chat che trang vừa mở.
  function closeOnSmallScreen() {
    if (window.matchMedia("(max-width: 820px)").matches) {
      setIsOpen(false);
    }
  }

  function resetConversation(mode: ChatMode) {
    setMessagesByMode((previousState) => ({
      ...previousState,
      [mode]: createInitialMessages(mode)
    }));
    setSlotsByMode((previousState) => ({
      ...previousState,
      [mode]: EMPTY_FLIGHT_SLOTS
    }));
    setDraftByMode((previousState) => ({
      ...previousState,
      [mode]: ""
    }));
    setErrorByMode((previousState) => ({
      ...previousState,
      [mode]: ""
    }));
  }

  return (
    <div
      className={`chatbot-root${
        isSearchPanelVisible && !isOpen ? " chatbot-root-search-context" : ""
      }`}
    >
      {isOpen ? (
        <div
          id="chatbot-panel"
          className="chatbot-panel surface-card"
          role="dialog"
          aria-labelledby="chatbot-title"
          aria-describedby="chatbot-description"
        >
          <div className="chatbot-header">
            <div className="chatbot-header-copy">
              <div className="chatbot-title-row">
                <strong id="chatbot-title">Trợ lý AI Vietnam Airlines</strong>
              </div>
              <p id="chatbot-description">{activeConfig.description}</p>
              <div className="chatbot-mode-switch" role="group" aria-label="Chế độ chatbot">
                {chatbotModeOrder.map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    className={`chatbot-mode-tab${
                      mode === activeMode && !isStaffTab ? " chatbot-mode-tab-active" : ""
                    }`}
                    onClick={() => {
                      setActiveMode(mode);
                      setIsStaffTab(false);
                    }}
                    aria-pressed={mode === activeMode && !isStaffTab}
                    disabled={isPending}
                  >
                    {chatbotModeConfig[mode].label}
                  </button>
                ))}
                <button
                  type="button"
                  className={`chatbot-mode-tab${isStaffTab ? " chatbot-mode-tab-active" : ""}`}
                  onClick={openStaffTab}
                  aria-pressed={isStaffTab}
                >
                  Nhân viên
                  {unreadCount > 0 ? (
                    <span className="support-unread" aria-label={`${unreadCount} tin chưa đọc`}>
                      {unreadCount}
                    </span>
                  ) : null}
                </button>
              </div>
            </div>
            <div className="chatbot-header-actions">
              {isStaffTab ? null : (
                <button
                  type="button"
                  className="icon-button chatbot-header-icon chatbot-reset-button"
                  onClick={() => resetConversation(activeMode)}
                  aria-label="Làm mới đoạn chat"
                  disabled={isPending}
                >
                  <ResetIcon />
                </button>
              )}
              <button
                type="button"
                className="icon-button chatbot-header-icon chatbot-close-button"
                onClick={() => setIsOpen(false)}
                ref={closeButtonRef}
                aria-label="Đóng trợ lý hỗ trợ"
              >
                ×
              </button>
            </div>
          </div>
          {isStaffTab ? (
            <SupportChatPanel chat={staffChat} isSignedIn={Boolean(userId)} />
          ) : (
          <div
            className={`chatbot-body${showPromptGrid ? " chatbot-body-has-starter" : ""}`}
          >
            <div
              ref={conversationRef}
              className="chatbot-conversation"
              role="log"
              aria-live="polite"
              aria-relevant="additions text"
              aria-label="Nội dung cuộc trò chuyện"
            >
              {activeMessages.map((message) => (
                <ChatMessageView
                  key={message.id}
                  disabled={isPending}
                  message={message}
                  onNavigate={closeOnSmallScreen}
                  onOpenStaff={openStaffTab}
                  onPrompt={(prompt) => void submitMessage(prompt)}
                />
              ))}
            </div>
            {showPromptGrid ? (
              <div className="chatbot-starter-panel">
                <div className="chatbot-section-kicker">Gợi ý nhanh</div>
                <div className="chat-prompt-grid">
                  {starterPrompts.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      className="prompt-chip"
                      onClick={() => submitMessage(prompt)}
                      disabled={isPending}
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
            {activeError ? (
              <div className="chatbot-status" role="alert">
                {activeError}
              </div>
            ) : null}
            <form
              className="chatbot-composer"
              onSubmit={(event) => {
                event.preventDefault();
                void submitMessage(activeDraft);
              }}
            >
              <div className="chatbot-input-wrap">
                <textarea
                  value={activeDraft}
                  onChange={(event) =>
                    setDraftByMode((previousState) => ({
                      ...previousState,
                      [activeMode]: event.target.value
                    }))
                  }
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.shiftKey) {
                      event.preventDefault();
                      void submitMessage(activeDraft);
                    }
                  }}
                  className="chatbot-input"
                  placeholder={activeConfig.placeholder}
                  rows={showPromptGrid ? 1 : 2}
                />
                <button
                  type="submit"
                  className="chatbot-send-icon-button"
                  aria-label={activeConfig.submitLabel}
                  disabled={isPending || !activeDraft.trim()}
                >
                  <SendIcon />
                </button>
              </div>
            </form>
          </div>
          )}
        </div>
      ) : null}
      <button
        type="button"
        className="chatbot-button"
        onClick={() => setIsOpen((value) => !value)}
        ref={triggerRef}
        aria-expanded={isOpen}
        aria-controls="chatbot-panel"
        aria-label={
          isOpen
            ? "Đóng trợ lý AI"
            : unreadCount > 0
              ? `Mở trợ lý AI, ${unreadCount} tin chưa đọc từ nhân viên`
              : "Mở trợ lý AI"
        }
      >
        Trợ lý AI
        {unreadCount > 0 ? (
          <span className="support-unread" aria-hidden="true">
            {unreadCount}
          </span>
        ) : null}
      </button>
    </div>
  );
}
