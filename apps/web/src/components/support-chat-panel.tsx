"use client";

import { useEffect, useRef, useState } from "react";

import Link from "next/link";

import { SupportMessageList } from "@/components/support-message-list";
import type { SupportChat } from "@/components/use-support-chat";
import {
  SUPPORT_MESSAGE_MAX_LENGTH,
  type CustomerConversation
} from "@/lib/support-chat-api";
import { SUPPORT_EMAIL, SUPPORT_HOTLINE, supportContactActions } from "@/lib/support-contact";

const SLOW_REPLY_MS = 3 * 60_000;

function ContactLinks() {
  return (
    <div className="chat-message-actions">
      {supportContactActions.map((action) => (
        <a key={action.href} href={action.href} className="chat-message-action">
          {action.label}
        </a>
      ))}
    </div>
  );
}

function buildStatusText(conversation: CustomerConversation, now: number): string {
  if (conversation.status === "ACTIVE") {
    return `Bạn đang trò chuyện với ${conversation.staffName ?? "nhân viên hỗ trợ"}.`;
  }

  if (conversation.status === "CLOSED") {
    return conversation.closedBy === "STAFF"
      ? "Nhân viên đã kết thúc cuộc trò chuyện."
      : conversation.closedBy === "SYSTEM"
        ? "Cuộc trò chuyện đã tự đóng vì 24 giờ không có tin mới."
        : "Bạn đã kết thúc cuộc trò chuyện.";
  }

  return now - Date.parse(conversation.createdAt) > SLOW_REPLY_MS
    ? `Nhân viên đang bận hơn thường lệ. Nếu cần gấp, bạn gọi ${SUPPORT_HOTLINE} nhé.`
    : "Đã gửi. Nhân viên sẽ trả lời tại đây.";
}

export function SupportChatPanel({ chat, isSignedIn }: { chat: SupportChat; isSignedIn: boolean }) {
  const { conversation, draft, error, isBusy, messages, status } = chat;
  const [bookingCode, setBookingCode] = useState("");
  const [isConfirmingClose, setIsConfirmingClose] = useState(false);
  const [isStartingNew, setIsStartingNew] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  const isReady = isSignedIn && status === "ready";
  const isOpen = Boolean(conversation && conversation.status !== "CLOSED");
  const showStartForm = isReady && !isOpen && (!conversation || isStartingNew);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    setIsConfirmingClose(false);
    setIsStartingNew(false);
  }, [conversation?.id, conversation?.status]);

  // Nút vừa bấm có thể đã biến mất, nên đưa tiêu điểm vào ô nhập.
  useEffect(() => {
    if (isReady && document.activeElement === document.body) {
      inputRef.current?.focus();
    }
  }, [isReady, showStartForm]);

  if (!isSignedIn) {
    return (
      <div className="chatbot-body support-chat-notice">
        <p>Bạn đăng nhập để nhắn trực tiếp với nhân viên và xem lại tin nhắn sau này.</p>
        <Link href="/login" className="button button-primary">
          Đăng nhập
        </Link>
        <p>Hoặc liên hệ ngay:</p>
        <ContactLinks />
      </div>
    );
  }

  if (!isReady) {
    return (
      <div className="chatbot-body support-chat-notice" role="status">
        {status === "loading" ? (
          <p>Đang tải cuộc trò chuyện...</p>
        ) : (
          <>
            <p>
              Hiện chưa mở được chat với nhân viên. Bạn gọi {SUPPORT_HOTLINE} hoặc gửi email tới{" "}
              {SUPPORT_EMAIL} nhé.
            </p>
            <ContactLinks />
            <button
              type="button"
              className="chat-message-action"
              onClick={() => void chat.refresh()}
            >
              Thử lại
            </button>
          </>
        )}
      </div>
    );
  }

  const canSubmit = !isBusy && draft.trim().length > 0;
  const submit = () => {
    if (canSubmit) {
      void (showStartForm ? chat.start(bookingCode) : chat.send());
    }
  };

  return (
    <div className={`chatbot-body${showStartForm ? " support-chat-start" : ""}`}>
      {conversation && !showStartForm ? (
        <>
          <div className="support-chat-status">
            <p role="status">{buildStatusText(conversation, now)}</p>
            {isOpen && !isConfirmingClose ? (
              <button
                type="button"
                className="chat-message-action"
                onClick={() => setIsConfirmingClose(true)}
              >
                Kết thúc
              </button>
            ) : null}
          </div>
          {isConfirmingClose ? (
            <div className="support-chat-confirm" role="group" aria-label="Xác nhận kết thúc">
              <p>Kết thúc cuộc trò chuyện này?</p>
              <button
                type="button"
                className="chat-message-action"
                disabled={isBusy}
                onClick={() => void chat.close()}
              >
                Kết thúc
              </button>
              <button
                type="button"
                className="chat-message-action"
                onClick={() => setIsConfirmingClose(false)}
              >
                Quay lại
              </button>
            </div>
          ) : null}
          <SupportMessageList key={conversation.id} messages={messages} viewer="CUSTOMER" />
        </>
      ) : null}

      {showStartForm ? (
        <div className="support-chat-intro">
          <p>
            Bạn cần hỗ trợ việc gì? Nhân viên sẽ trả lời ngay tại đây. Tin nhắn được lưu lại để
            bạn và nhân viên xem lại.
          </p>
          <label className="support-chat-booking">
            <span>Mã đặt chỗ (không bắt buộc)</span>
            <input
              value={bookingCode}
              onChange={(event) => setBookingCode(event.target.value.toUpperCase())}
              maxLength={6}
              autoComplete="off"
              placeholder="Ví dụ: DF88WP"
            />
          </label>
        </div>
      ) : null}

      {error ? (
        <div className="chatbot-status" role="alert">
          {error}
        </div>
      ) : null}

      {isOpen || showStartForm ? (
        <form
          className="chatbot-composer"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <textarea
            ref={inputRef}
            value={draft}
            onChange={(event) => chat.setDraft(event.target.value)}
            onKeyDown={(event) => {
              // Đang gõ dấu tiếng Việt thì Enter chỉ chốt chữ, chưa gửi.
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                submit();
              }
            }}
            className="chatbot-input support-chat-input"
            aria-label="Tin nhắn gửi nhân viên"
            placeholder="Nhập tin nhắn cho nhân viên"
            maxLength={SUPPORT_MESSAGE_MAX_LENGTH}
            rows={showStartForm ? 3 : 2}
          />
          <div className="support-chat-footer">
            <small>Không gửi mật khẩu, OTP hoặc số thẻ.</small>
            <button type="submit" className="support-chat-send" disabled={!canSubmit}>
              {isBusy ? "Đang gửi..." : showStartForm ? "Gửi cho nhân viên" : "Gửi"}
            </button>
          </div>
        </form>
      ) : (
        <button
          type="button"
          className="support-chat-send"
          onClick={() => setIsStartingNew(true)}
        >
          Bắt đầu cuộc mới
        </button>
      )}
    </div>
  );
}
