"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import {
  MESSAGE_MAX_LENGTH,
  readBoardMessages,
  type BoardMessage,
  type BoardScope,
} from "@/lib/board-messages";
import { confirmAction } from "@/lib/confirm";
import { dbErrorMessage } from "@/lib/error-message";
import { useCanWrite } from "@/lib/role";
import { useRoomById, useRooms } from "@/lib/rooms";
import { createClient } from "@/lib/supabase/client";
import { formatAsTokyoDateTime, formatAsTokyoTime } from "@/lib/time";
import { useLiveRefresh } from "@/lib/use-live-refresh";

const PRESETS = {
  room: ["警備室に返却済", "次の団体へ引継", "戸締り・空調確認済"],
  club_key: ["部室に置きました", "持ち帰ります", "練習場所へ持っていきます"],
};
const RECENT_COUNT = 3;

export function BoardMessages({
  scope,
  date,
  initialMessages,
  initialRoomTags = false,
  currentUserId,
  onMessagesChange,
  onHistoryChange,
}: {
  scope: BoardScope;
  date: string | null;
  initialMessages: BoardMessage[];
  initialRoomTags?: boolean;
  currentUserId: string;
  onMessagesChange?: (messages: BoardMessage[]) => void;
  onHistoryChange?: () => void;
}) {
  const [messages, setMessages] = useState(initialMessages);
  const [roomTags, setRoomTags] = useState(initialRoomTags);
  const [roomId, setRoomId] = useState<number>();
  const [visibleCount, setVisibleCount] = useState(RECENT_COUNT);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const canWrite = useCanWrite();
  const rooms = useRooms();
  const roomById = useRoomById();

  const refresh = useCallback(async () => {
    const result = await readBoardMessages(createClient(), scope, date);
    if (result.error) {
      setError(dbErrorMessage("連絡を取得できませんでした", result.error));
      return;
    }
    setRoomTags(result.roomTags);
    setMessages(result.messages);
    onMessagesChange?.(result.messages);
  }, [scope, date, onMessagesChange]);

  useLiveRefresh(refresh);

  useEffect(() => {
    const element = inputRef.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${element.scrollHeight}px`;
  }, [draft]);

  async function send() {
    const body = draft.trim();
    if (!body || pending || !canWrite) return;
    setPending(true);
    setError(null);

    try {
      const res = await fetch("/api/board-messages", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ scope, body, roomId: roomTags ? roomId : undefined }),
      });
      if (!res.ok) {
        const result = (await res.json().catch(() => null)) as { error?: string } | null;
        setError(result?.error ?? "書き込めませんでした。");
        return;
      }

      setDraft("");
      setRoomId(undefined);
      await refresh();
      if (roomId !== undefined) onHistoryChange?.();
    } catch {
      setError("連絡を送信できませんでした。");
    } finally {
      setPending(false);
    }
  }

  async function remove(message: BoardMessage) {
    if (pending || !await confirmAction("この連絡を削除しますか?")) return;
    setPending(true);
    setError(null);
    try {
      const { error: deleteError } = await createClient()
        .from("board_messages")
        .delete()
        .eq("id", message.id);
      if (deleteError) {
        setError(dbErrorMessage("削除できませんでした", deleteError));
        return;
      }
      await refresh();
      if (message.roomId != null) onHistoryChange?.();
    } catch {
      setError("連絡を削除できませんでした。");
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="space-y-3 border-t border-[var(--border)] pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-[16px] font-bold">連絡</h3>
        {messages.length > visibleCount ? (
          <button
            type="button"
            onClick={() => setVisibleCount((count) => count + 10)}
            className="min-h-9 px-2 text-[13px] font-semibold text-[var(--tint)]"
          >
            前の連絡を読む
          </button>
        ) : null}
      </div>

      {error ? <p role="alert" className="text-[13px] text-[var(--danger-fg)]">{error}</p> : null}
      {messages.length === 0 ? (
        <p className="text-[14px] text-[var(--muted)]">連絡はまだありません</p>
      ) : (
        <ul className="space-y-2">
          {messages.slice(-visibleCount).map((message) => {
            const mine = message.userId === currentUserId;
            const room = message.roomId == null ? undefined : roomById.get(message.roomId);
            return (
              <li key={message.id} className={`flex flex-col ${mine ? "items-end" : "items-start"}`}>
                <div className="flex max-w-full flex-wrap items-center gap-x-2 px-1 text-[12px] text-[var(--muted)]">
                  {mine ? null : <span className="break-words font-semibold">{message.username}</span>}
                  <time dateTime={message.createdAt}>
                    {scope === "room" ? formatAsTokyoTime(message.createdAt) : formatAsTokyoDateTime(message.createdAt)}
                  </time>
                </div>
                <div
                  className={`mt-0.5 max-w-[90%] rounded-2xl px-3 py-2 ${mine ? "rounded-br-sm bg-[var(--bubble-mine-bg)]" : "rounded-bl-sm bg-[var(--bubble-bg)]"}`}
                >
                  {room ? <span className="break-words text-[12px] font-semibold text-[var(--tint)]">#{room.name}</span> : null}
                  <p className="whitespace-pre-wrap break-words text-[15px]">{message.body}</p>
                </div>
                {mine && canWrite ? (
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => void remove(message)}
                    aria-label={`${formatAsTokyoTime(message.createdAt)}の連絡を削除`}
                    className="min-h-8 px-2 text-[12px] text-[var(--danger-fg)]"
                  >
                    削除
                  </button>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      {canWrite ? (
        <form
          className="space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            void send();
          }}
        >
          {roomTags && rooms.length > 0 ? (
            <div role="group" aria-label="連絡の部屋タグ" className="flex gap-1.5 overflow-x-auto pb-1" data-no-swipe>
              {rooms.map((room) => (
                <button
                  key={room.id}
                  type="button"
                  aria-pressed={roomId === room.id}
                  disabled={pending}
                  onClick={() => setRoomId(roomId === room.id ? undefined : room.id)}
                  className="min-h-8 shrink-0 rounded-full bg-[var(--fill)] px-3 text-[13px] text-[var(--muted)] aria-pressed:bg-[var(--tint-solid)] aria-pressed:text-white"
                >
                  #{room.name}
                </button>
              ))}
            </div>
          ) : null}
          <div role="group" aria-label="定型文" className="flex flex-wrap gap-1.5">
            {PRESETS[scope].map((preset) => (
              <button
                key={preset}
                type="button"
                disabled={pending || draft.trimEnd().length + (draft.trim() ? 1 : 0) + preset.length > MESSAGE_MAX_LENGTH}
                onClick={() => setDraft((text) => text.trimEnd() ? `${text.trimEnd()}\n${preset}` : preset)}
                className="min-h-8 rounded-full bg-[var(--fill)] px-3 text-[13px] text-[var(--tint)] disabled:opacity-40"
              >
                {preset}
              </button>
            ))}
          </div>
          <div className="flex items-end rounded-2xl border border-[var(--border)] bg-[var(--background)] px-3 focus-within:border-[var(--tint)]">
            <textarea
              ref={inputRef}
              rows={1}
              aria-label="連絡の内容"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                  event.preventDefault();
                  void send();
                }
              }}
              maxLength={MESSAGE_MAX_LENGTH}
              disabled={pending}
              placeholder="メッセージを入力"
              className="max-h-32 min-w-0 flex-1 resize-none bg-transparent py-2 text-base leading-6 outline-none"
            />
            <button
              type="submit"
              disabled={pending || !draft.trim()}
              aria-label={pending ? "送信中" : "送信"}
              className="grid min-h-11 min-w-11 place-items-center rounded-full text-[var(--tint)] disabled:opacity-40"
            >
              <svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor" aria-hidden>
                <path d="M2.2 17.3 18.5 10 2.2 2.7l.01 5.68L13.5 10 2.21 11.62z" />
              </svg>
            </button>
          </div>
          {draft.length >= MESSAGE_MAX_LENGTH - 50 ? (
            <p className="text-right text-[12px] text-[var(--muted)]">{draft.length}/{MESSAGE_MAX_LENGTH}</p>
          ) : null}
        </form>
      ) : null}
    </section>
  );
}
