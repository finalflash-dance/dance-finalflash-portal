"use client";

import { useSyncExternalStore } from "react";

import { APP_USER_AGENT_MARK } from "@/lib/native";

export function isInAppBrowser(userAgent: string) {
  return /\bLine\/|Instagram|FBAN|FBAV|FB_IAB|Twitter|; wv\)/i.test(userAgent) ||
    userAgent.includes(APP_USER_AGENT_MARK);
}

const subscribe = () => () => {};
export function usePasskeyBrowser() {
  return useSyncExternalStore(subscribe, () => {
    if (isInAppBrowser(navigator.userAgent)) return "in-app";
    return window.isSecureContext && typeof PublicKeyCredential !== "undefined" && navigator.credentials
      ? "supported" : "unsupported";
  }, () => "loading");
}

export function passkeyError(error: unknown, fallback: string) {
  const { code, status, name } = (error ?? {}) as { code?: string; status?: number; name?: string };
  if (code === "too_many_passkeys") return "登録済みのパスキーが上限に達しました。";
  if (code === "passkey_disabled" || code === "passkeys_disabled" || status === 404) {
    return "現在パスキーを利用できません。";
  }
  if (name === "NotAllowedError" || name === "AbortError" || code === "ERROR_CEREMONY_ABORTED") {
    return "パスキーの操作が中断されました。";
  }
  return fallback;
}
