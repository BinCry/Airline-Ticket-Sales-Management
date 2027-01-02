"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import Link from "next/link";

import { SectionHeading } from "@/components/section-heading";
import { SupportMessageList } from "@/components/support-message-list";
import { resolveApiClientErrorMessage } from "@/lib/api-client";
import { loadActiveAuthSession } from "@/lib/auth-session";
import { formatDateTime } from "@/lib/format";
import { SUPPORT_CHAT_EVENT, type SupportChatEventDetail } from "@/lib/realtime-stream";
import {
  claimStaffConversation,
  closeStaffConversation,
  fetchStaffConversation,
  fetchStaffConversations,
  fetchStaffMessages,
  markStaffMessagesRead,
  releaseStaffConversation,
  sendStaffMessage,
  SUPPORT_CHAT_REFRESH_MS,
  SUPPORT_MESSAGE_MAX_LENGTH,
  type StaffConversation,
  type StaffConversationPage,
  type StaffConversationView,
  type SupportMessage
} from "@/lib/support-chat-api";
import {
  createMessageIdKeeper,
  fetchNewMessages,
  mergeSupportMessages
} from "@/lib/support-chat-messages";
import { pushToast } from "@/lib/toast";

const LOAD_ERROR = "Chưa tải được cuộc trò chuyện. Bạn thử lại sau ít phút nhé.";

const emptyTexts: Record<StaffConversationView, string> = {
  waiting: "Không có khách nào đang chờ.",
  mine: "Bạn chưa nhận cuộc trò chuyện nào.",
  all: "Không có cuộc trò chuyện nào đang mở.",
  closed: "Chưa có cuộc trò chuyện nào đã đóng."
};

const closedTexts = {
  CUSTOMER: "Khách đã kết thúc",
  STAFF: "Nhân viên đã kết thúc",
  SYSTEM: "Tự đóng sau 24 giờ không có tin"
};

const readToken = () => loadActiveAuthSession()?.accessToken ?? null;

function buildStatusLabel(conversation: StaffConversation): string {
  if (conversation.status === "CLOSED") {
    return conversation.closedBy ? closedTexts[conversation.closedBy] : "Đã đóng";
  }
  if (conversation.status === "WAITING") {
    return "Đang chờ nhận";
  }
  return conversation.assignedToMe
    ? "Bạn đang nhận"
    : `${conversation.staffName ?? "Nhân viên khác"} đang nhận`;
}

export function BackofficeSupportChat() {
  const [view, setView] = useState<StaffConversationView>("waiting");
  const [page, setPage] = useState(0);
  const [list, setList] = useState<StaffConversationPage | null>(null);
  const [listError, setListError] = useState("");
  const [selected, setSelected] = useState<StaffConversation | null>(null);
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [drafts, setDrafts] = useState<Record<number, string>>({});
  const [error, setError] = useState("");
  const [isBusy, setIsBusy] = useState(false);
  const selectedIdRef = useRef<number | null>(null);
  const cursorRef = useRef(0);
  const deskRef = useRef<HTMLDivElement | null>(null);
  const listRequestRef = useRef(0);
  // Thao tác bắt đầu ở tab trước vẫn phải tải lại đúng tab đang xem.
  const queryRef = useRef({ page, view });
  const messageIdsRef = useRef(createMessageIdKeeper());

  const refreshList = useCallback(async () => {
    const accessToken = readToken();
    const requestId = ++listRequestRef.current;
    const { page, view } = queryRef.current;

    if (!accessToken) {
      return;
    }

    try {
      const nextList = await fetchStaffConversations(accessToken, view, page);
      if (requestId !== listRequestRef.current) {
        return;
      }
      // Trang cuối có thể vừa hết cuộc sau khi có người nhận.
      if (nextList.items.length === 0 && page > 0) {
        setPage(Math.max(0, nextList.totalPages - 1));
        return;
      }
      setList(nextList);
      setListError("");
    } catch (requestError) {
      if (requestId === listRequestRef.current) {
        setListError(resolveApiClientErrorMessage(requestError, LOAD_ERROR));
      }
    }
  }, []);

  const refreshSelected = useCallback(async () => {
    const accessToken = readToken();
    const id = selectedIdRef.current;
    const isCurrent = () => selectedIdRef.current === id;

    if (!accessToken || id === null) {
      return;
    }

    const conversation = await fetchStaffConversation(accessToken, id);
    const incoming = await fetchNewMessages(
      (afterId) => fetchStaffMessages(accessToken, id, afterId),
      cursorRef.current
    );
    if (!isCurrent()) {
      return;
    }

    cursorRef.current = Math.max(cursorRef.current, incoming.at(-1)?.id ?? 0);
    setSelected(conversation);
    setMessages((current) => mergeSupportMessages(current, incoming));

    if (
      conversation.assignedToMe &&
      conversation.unreadCount > 0 &&
      document.visibilityState === "visible"
    ) {
      await markStaffMessagesRead(accessToken, id, cursorRef.current);
    }
  }, []);

  // Đọc xong mới tải danh sách, để số tin chưa đọc đúng ngay.
  const refreshAll = useCallback(async () => {
    try {
      await refreshSelected();
    } catch {
      // Giữ nội dung đang có; lượt sau sẽ thử lại.
    }
    await refreshList();
  }, [refreshList, refreshSelected]);

  useEffect(() => {
    queryRef.current = { page, view };
    void refreshList();
  }, [page, refreshList, view]);

  useEffect(() => {
    function handleEvent(event: Event) {
      const detail = (event as CustomEvent<SupportChatEventDetail | undefined>).detail;
      event.preventDefault();
      void refreshAll();

      if (detail?.kind === "MESSAGE" && detail.conversationId !== selectedIdRef.current) {
        pushToast({
          title: "Tin nhắn mới",
          message: "Có khách hàng vừa nhắn tin.",
          tone: "info"
        });
      }
    }
    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        void refreshAll();
      }
    };

    window.addEventListener(SUPPORT_CHAT_EVENT, handleEvent);
    document.addEventListener("visibilitychange", handleVisibility);
    const timer = setInterval(() => void refreshAll(), SUPPORT_CHAT_REFRESH_MS);
    return () => {
      window.removeEventListener(SUPPORT_CHAT_EVENT, handleEvent);
      document.removeEventListener("visibilitychange", handleVisibility);
      clearInterval(timer);
    };
  }, [refreshAll]);

  // Màn hình hẹp thay danh sách bằng cuộc vừa mở, nên đưa phần này về đầu màn hình.
  const selectedId = selected?.id;
  useEffect(() => {
    if (selectedId && window.matchMedia("(max-width: 900px)").matches) {
      deskRef.current?.scrollIntoView({ block: "start" });
    }
  }, [selectedId]);

  function select(conversation: StaffConversation | null) {
    selectedIdRef.current = conversation?.id ?? null;
    cursorRef.current = 0;
    messageIdsRef.current.clear();
    setSelected(conversation);
    setMessages([]);
    setError("");

    if (conversation) {
      refreshSelected()
        .then(refreshList)
        .catch((requestError: unknown) => {
          if (selectedIdRef.current === conversation.id) {
            setError(resolveApiClientErrorMessage(requestError, LOAD_ERROR));
          }
        });
    }
  }

  function changeView(nextView: StaffConversationView) {
    setView(nextView);
    setPage(0);
    setList((current) => (current ? { ...current, items: [], totalPages: 0 } : current));
  }

  async function perform(action: (accessToken: string, id: number) => Promise<void>) {
    const accessToken = readToken();
    const id = selectedIdRef.current;

    if (id === null || isBusy) {
      return;
    }
    if (!accessToken) {
      setError("Phiên đăng nhập đã hết hạn. Bạn đăng nhập lại nhé.");
      return;
    }

    setIsBusy(true);
    setError("");
    try {
      await action(accessToken, id);
    } catch (requestError) {
      if (selectedIdRef.current === id) {
        setError(resolveApiClientErrorMessage(requestError, "Chưa thực hiện được. Bạn thử lại nhé."));
      }
    } finally {
      setIsBusy(false);
      // Lỗi thường do trạng thái vừa đổi ở nơi khác, nên luôn tải lại.
      void refreshAll();
    }
  }

  const applyConversation = (conversation: StaffConversation) => {
    if (selectedIdRef.current === conversation.id) {
      setSelected(conversation);
    }
  };

  const claim = (takeover: boolean) =>
    perform(async (accessToken, id) => {
      if (
        takeover &&
        !window.confirm(
          `${selected?.staffName ?? "Nhân viên khác"} đang nhận cuộc này. Bạn muốn nhận thay?`
        )
      ) {
        return;
      }
      applyConversation(await claimStaffConversation(accessToken, id, takeover));
      changeView("mine");
    });

  const release = () =>
    perform(async (accessToken, id) => {
      applyConversation(await releaseStaffConversation(accessToken, id));
    });

  const close = () =>
    perform(async (accessToken, id) => {
      if (window.confirm("Kết thúc cuộc trò chuyện này? Khách sẽ phải mở cuộc mới để nhắn tiếp.")) {
        applyConversation(await closeStaffConversation(accessToken, id));
      }
    });

  const draft = selected ? (drafts[selected.id] ?? "") : "";

  const send = () => {
    const body = draft.trim();

    if (!body) {
      return;
    }
    void perform(async (accessToken, id) => {
      const message = await sendStaffMessage(accessToken, id, body, messageIdsRef.current.idFor(body));
      setDrafts((current) => ({ ...current, [id]: "" }));
      if (selectedIdRef.current === id) {
        messageIdsRef.current.clear();
        setMessages((current) => mergeSupportMessages(current, [message]));
      }
    });
  };

  const views: { count?: number; key: StaffConversationView; label: string }[] = [
    { key: "waiting", label: "Chờ nhận", count: list?.waitingCount },
    { key: "mine", label: "Của tôi", count: list?.mineCount },
    { key: "all", label: "Đang mở" },
    { key: "closed", label: "Đã đóng" }
  ];

  return (
    <section className="section support-chat-section">
      <div className="container">
        <SectionHeading
          eyebrow="Chăm sóc khách hàng"
          title="Trò chuyện với khách"
          description="Nhận cuộc đang chờ rồi trả lời khách ngay tại đây."
          level={1}
        />

        <div ref={deskRef} className={`support-desk${selected ? " support-desk-open" : ""}`}>
          <div className="support-desk-list">
            <div className="support-view-switch" role="group" aria-label="Lọc cuộc trò chuyện">
              {views.map(({ count, key, label }) => (
                <button
                  key={key}
                  type="button"
                  className="support-section-button"
                  aria-pressed={view === key}
                  onClick={() => changeView(key)}
                >
                  {label}
                  {count === undefined ? null : ` (${count})`}
                </button>
              ))}
            </div>

            {listError ? (
              <div className="support-desk-empty" role="alert">
                <p>{listError}</p>
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => void refreshList()}
                >
                  Thử lại
                </button>
              </div>
            ) : list && list.items.length > 0 ? (
              <ul className="support-conversations">
                {list.items.map((conversation) => (
                  <li key={conversation.id}>
                    <button
                      type="button"
                      className="support-conversation"
                      aria-current={conversation.id === selected?.id}
                      onClick={() => select(conversation)}
                    >
                      <span className="support-conversation-head">
                        <strong>{conversation.customerName}</strong>
                        {conversation.unreadCount > 0 ? (
                          <span
                            className="support-unread"
                            aria-label={`${conversation.unreadCount} tin chưa đọc`}
                          >
                            {conversation.unreadCount}
                          </span>
                        ) : null}
                      </span>
                      <span className="support-conversation-preview">
                        {conversation.lastMessagePreview}
                      </span>
                      <small>
                        {formatDateTime(conversation.lastMessageAt)}, {buildStatusLabel(conversation)}
                      </small>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="support-desk-empty">{list ? emptyTexts[view] : "Đang tải..."}</p>
            )}

            {list && list.totalPages > 1 ? (
              <div className="support-pager">
                <button
                  type="button"
                  className="button button-secondary"
                  disabled={page === 0}
                  onClick={() => setPage(page - 1)}
                >
                  Trang trước
                </button>
                <span>
                  {page + 1}/{list.totalPages}
                </span>
                <button
                  type="button"
                  className="button button-secondary"
                  disabled={page + 1 >= list.totalPages}
                  onClick={() => setPage(page + 1)}
                >
                  Trang sau
                </button>
              </div>
            ) : null}
          </div>

          <div className="support-desk-detail">
            {selected ? (
              <>
                <div className="support-detail-head">
                  <button
                    type="button"
                    className="button button-secondary support-back"
                    onClick={() => select(null)}
                  >
                    Danh sách
                  </button>
                  <div className="support-detail-customer">
                    <h2>{selected.customerName}</h2>
                    <p>{selected.customerEmail}</p>
                    <p>
                      {buildStatusLabel(selected)}
                      {selected.bookingCode ? (
                        <>
                          {", đặt chỗ "}
                          <Link href={`/backoffice/sales?bookingCode=${selected.bookingCode}`}>
                            {selected.bookingCode}
                          </Link>
                        </>
                      ) : null}
                    </p>
                  </div>
                  {selected.status === "ACTIVE" && selected.assignedToMe ? (
                    <div className="support-detail-actions">
                      <button
                        type="button"
                        className="button button-secondary"
                        disabled={isBusy}
                        onClick={() => void release()}
                      >
                        Trả lại hàng chờ
                      </button>
                      <button
                        type="button"
                        className="button button-secondary"
                        disabled={isBusy}
                        onClick={() => void close()}
                      >
                        Kết thúc
                      </button>
                    </div>
                  ) : null}
                </div>

                <SupportMessageList key={selected.id} messages={messages} viewer="STAFF" />

                {error ? (
                  <p className="support-desk-error" role="alert">
                    {error}
                  </p>
                ) : null}

                {selected.status === "ACTIVE" && selected.assignedToMe ? (
                  <form
                    className="support-reply"
                    onSubmit={(event) => {
                      event.preventDefault();
                      send();
                    }}
                  >
                    <textarea
                      value={draft}
                      onChange={(event) =>
                        setDrafts((current) => ({ ...current, [selected.id]: event.target.value }))
                      }
                      onKeyDown={(event) => {
                        if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                          event.preventDefault();
                          send();
                        }
                      }}
                      aria-label={`Trả lời ${selected.customerName}`}
                      placeholder="Nhập câu trả lời"
                      maxLength={SUPPORT_MESSAGE_MAX_LENGTH}
                      rows={3}
                    />
                    <button
                      type="submit"
                      className="button button-primary"
                      disabled={isBusy || !draft.trim()}
                    >
                      {isBusy ? "Đang xử lý..." : "Gửi"}
                    </button>
                  </form>
                ) : selected.status !== "CLOSED" ? (
                  <button
                    type="button"
                    className="button button-primary support-claim"
                    disabled={isBusy}
                    onClick={() => void claim(selected.status === "ACTIVE")}
                  >
                    {selected.status === "ACTIVE" ? "Nhận thay" : "Nhận cuộc này"}
                  </button>
                ) : null}
              </>
            ) : (
              <p className="support-desk-empty">Chọn một cuộc trò chuyện để xem tin nhắn.</p>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
