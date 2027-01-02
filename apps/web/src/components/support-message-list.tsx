"use client";

import { useLayoutEffect, useRef } from "react";

import { formatDateTime } from "@/lib/format";
import type { SupportMessage } from "@/lib/support-chat-api";

interface SupportMessageListProps {
  messages: SupportMessage[];
  /** Phía đang xem: tin của phía này nằm bên phải. */
  viewer: "CUSTOMER" | "STAFF";
}

const NEAR_BOTTOM_PX = 80;

export function SupportMessageList({ messages, viewer }: SupportMessageListProps) {
  const listRef = useRef<HTMLDivElement | null>(null);
  const isNearBottomRef = useRef(true);
  const lastMessage = messages.at(-1);

  // Người đang đọc lại tin cũ thì không bị kéo xuống, trừ khi chính họ vừa gửi.
  useLayoutEffect(() => {
    const list = listRef.current;

    if (list && (isNearBottomRef.current || lastMessage?.senderType === viewer)) {
      list.scrollTop = list.scrollHeight;
    }
  }, [lastMessage?.id, lastMessage?.senderType, viewer]);

  return (
    <div
      ref={listRef}
      className="support-message-list"
      role="log"
      aria-live="polite"
      aria-label="Tin nhắn với nhân viên"
      tabIndex={0}
      onScroll={(event) => {
        const { clientHeight, scrollHeight, scrollTop } = event.currentTarget;
        isNearBottomRef.current = scrollHeight - scrollTop - clientHeight < NEAR_BOTTOM_PX;
      }}
    >
      {messages.map((message) => {
        const isOwn = message.senderType === viewer;
        const fallbackName = message.senderType === "STAFF" ? "Nhân viên" : "Khách hàng";

        return (
          <div key={message.id} className={`support-message${isOwn ? " support-message-own" : ""}`}>
            <p>{message.body}</p>
            <small>
              {isOwn && viewer === "CUSTOMER" ? "Bạn" : (message.senderName ?? fallbackName)},{" "}
              {formatDateTime(message.createdAt)}
            </small>
          </div>
        );
      })}
    </div>
  );
}
