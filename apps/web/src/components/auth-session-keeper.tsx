"use client";

import { useEffect, useRef } from "react";

import {
  applyRotatedAuthSession,
  AUTH_SESSION_BROADCAST_CHANNEL,
  refreshStoredAuthSession
} from "@/lib/api-client";
import {
  AUTH_SESSION_REFRESH_WINDOW_MS,
  loadStoredAuthSession,
  loadValidAuthSession,
  readAuthSessionExpirationTime,
  willAuthSessionExpireWithin
} from "@/lib/auth-session";

const AUTH_SESSION_MIN_DELAY_MS = 5_000;
const AUTH_SESSION_RETRY_DELAY_MS = 30_000;
const AUTH_SESSION_MAX_DELAY_MS = 24 * 60 * 60 * 1000;

export function AuthSessionKeeper() {
  const refreshTimeoutRef = useRef<number | null>(null);
  const isRefreshingRef = useRef(false);

  useEffect(() => {
    let isDisposed = false;

    function clearRefreshTimer() {
      if (refreshTimeoutRef.current === null) {
        return;
      }

      window.clearTimeout(refreshTimeoutRef.current);
      refreshTimeoutRef.current = null;
    }

    function scheduleNextRefresh(delayMs: number) {
      if (isDisposed) {
        return;
      }

      clearRefreshTimer();
      refreshTimeoutRef.current = window.setTimeout(() => {
        void maintainSession();
      }, Math.max(AUTH_SESSION_MIN_DELAY_MS, delayMs));
    }

    function scheduleByStoredSession() {
      const storedAuthSession = loadStoredAuthSession();

      if (!storedAuthSession) {
        clearRefreshTimer();
        return;
      }

      const expiresAt = readAuthSessionExpirationTime(storedAuthSession);

      if (expiresAt === null) {
        scheduleNextRefresh(AUTH_SESSION_RETRY_DELAY_MS);
        return;
      }

      const nextDelay =
        expiresAt - Date.now() - AUTH_SESSION_REFRESH_WINDOW_MS;

      if (nextDelay <= AUTH_SESSION_MIN_DELAY_MS) {
        scheduleNextRefresh(AUTH_SESSION_MIN_DELAY_MS);
        return;
      }

      scheduleNextRefresh(Math.min(nextDelay, AUTH_SESSION_MAX_DELAY_MS));
    }

    async function maintainSession(forceRefresh = false) {
      if (isDisposed) {
        return;
      }

      const storedAuthSession = loadStoredAuthSession();

      if (!storedAuthSession) {
        clearRefreshTimer();
        return;
      }

      const validAuthSession = loadValidAuthSession();
      const shouldRefresh =
        forceRefresh ||
        !validAuthSession ||
        willAuthSessionExpireWithin(
          storedAuthSession,
          AUTH_SESSION_REFRESH_WINDOW_MS
        );

      if (!shouldRefresh) {
        scheduleByStoredSession();
        return;
      }

      if (isRefreshingRef.current) {
        return;
      }

      isRefreshingRef.current = true;

      try {
        const refreshedAuthSession = await refreshStoredAuthSession();

        if (isDisposed) {
          return;
        }

        if (refreshedAuthSession) {
          scheduleByStoredSession();
          return;
        }
      } finally {
        isRefreshingRef.current = false;
      }

      if (loadStoredAuthSession()) {
        scheduleNextRefresh(AUTH_SESSION_RETRY_DELAY_MS);
        return;
      }

      clearRefreshTimer();
    }

    // Thay thế: trước đây mỗi lần focus/đổi tab/có mạng lại đều ép refresh (forceRefresh = true),
    // làm refresh token bị xoay liên tục; nếu người dùng tải lại trang đúng lúc đó thì phản hồi bị mất,
    // token trong máy đã bị thu hồi và lần sau gọi refresh nhận 401 rồi bị đăng xuất.
    // Nay chỉ kiểm tra lại và chỉ refresh khi token đã hết hạn hoặc sắp hết hạn.
    function handleFocus() {
      void maintainSession();
    }

    function handleVisibilityChange() {
      if (document.visibilityState !== "visible") {
        return;
      }

      void maintainSession();
    }

    function handleOnline() {
      void maintainSession();
    }

    // Tab khác đã đổi phiên (localStorage) thì lên lịch lại theo phiên mới.
    function handleStorage() {
      scheduleByStoredSession();
    }

    let rotationChannel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== "undefined") {
      try {
        rotationChannel = new BroadcastChannel(AUTH_SESSION_BROADCAST_CHANNEL);
        rotationChannel.onmessage = (event: MessageEvent) => {
          if (applyRotatedAuthSession(event.data)) {
            scheduleByStoredSession();
          }
        };
      } catch {
        rotationChannel = null;
      }
    }

    void maintainSession();

    window.addEventListener("focus", handleFocus);
    window.addEventListener("online", handleOnline);
    window.addEventListener("storage", handleStorage);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      isDisposed = true;
      clearRefreshTimer();
      window.removeEventListener("focus", handleFocus);
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("storage", handleStorage);
      rotationChannel?.close();
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, []);

  return null;
}
