"use client";

import { useState } from "react";

import { Sheet } from "@/components/Sheet";
import { ErrorMessage, pillButtonClass, pillSecondaryButtonClass } from "@/components/ui";
import { confirmAction } from "@/lib/confirm";
import type { NumberInvite } from "@/lib/number-invites";
import { formatAsTokyoDateTime } from "@/lib/time";
import { showToast } from "@/lib/toast";

/**
 * ナンバーの招待リンクの窓 (SPEC.md §6.3 / v1.95)。主催だけが開ける。
 * 形は「新メンバーの招待」(app/(app)/invites) とそろえる
 */
export function InviteSheet({
  numberId,
  numberName,
  invite,
  onChange,
  onClose,
  demo = false,
}: {
  numberId: string;
  numberName: string;
  invite: NumberInvite | null;
  onChange: (invite: NumberInvite | null) => void;
  onClose: () => void;
  demo?: boolean;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = invite !== null && Date.parse(invite.expiresAt) > Date.now();

  async function send(action: "issue" | "stop", done: string) {
    setPending(true);
    setError(null);
    try {
      if (demo) {
        onChange(
          action === "stop"
            ? null
            : {
                url: "https://example.com/number-invite/NewDemoNewDemoNewDemo0",
                expiresAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
              },
        );
      } else {
        const res = await fetch(`/api/numbers/${numberId}/invite`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action }),
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) {
          setError(body.error ?? "保存できませんでした。");
          return;
        }
        onChange(body.invite ?? null);
      }
      showToast(done);
    } catch {
      setError("通信に失敗しました。電波状況を確認してください。");
    } finally {
      setPending(false);
    }
  }

  async function copy() {
    if (!invite) return;
    try {
      await navigator.clipboard.writeText(invite.url);
      showToast("リンクをコピーしました");
    } catch {
      setError("コピーできませんでした。リンクを長押ししてコピーしてください。");
    }
  }

  async function share() {
    if (!invite) return;
    if (!navigator.share) {
      await copy();
      return;
    }
    await navigator.share({ title: `${numberName} に参加`, url: invite.url }).catch(() => undefined);
  }

  async function remake() {
    if (
      open &&
      !(await confirmAction({
        message: "作り直すと、今のリンクは使えなくなります。新しいリンクを共有し直してください。",
        confirmLabel: "作り直す",
      }))
    ) {
      return;
    }
    await send("issue", "リンクを作り直しました");
  }

  async function stop() {
    if (
      !(await confirmAction({
        message: "止めると、今のリンクから参加できなくなります。",
        confirmLabel: "リンクを止める",
        destructive: true,
      }))
    ) {
      return;
    }
    await send("stop", "リンクを止めました");
  }

  return (
    <Sheet title="招待リンク" onClose={onClose}>
      <div className="space-y-4">
        {invite ? (
          <>
            <p className="px-1 text-[15px] text-[var(--muted)] tabular-nums">
              {open ? `${formatAsTokyoDateTime(invite.expiresAt)}まで` : "期限切れ"}
            </p>
            {open ? (
              <>
                <p className="select-all truncate rounded-[12px] bg-[var(--fill)] px-3 py-3 text-[15px]">
                  {invite.url.replace(/^https?:\/\//, "")}
                </p>
                <div className="flex gap-3">
                  <button type="button" onClick={copy} className={`${pillButtonClass} h-11 text-[16px]`}>
                    コピー
                  </button>
                  <button type="button" onClick={share} className={`${pillSecondaryButtonClass} h-11 text-[16px]`}>
                    共有
                  </button>
                </div>
              </>
            ) : null}
            <div className="overflow-hidden rounded-[20px] bg-[var(--cell)]">
              <button
                type="button"
                onClick={remake}
                disabled={pending}
                className="flex min-h-[48px] w-full items-center px-4 text-left text-[17px] text-[var(--tint)] active:bg-[var(--fill)] disabled:opacity-40"
              >
                作り直す
              </button>
              {open ? (
                <button
                  type="button"
                  onClick={stop}
                  disabled={pending}
                  className="flex min-h-[48px] w-full items-center border-t border-[var(--separator)] px-4 text-left text-[17px] text-[var(--danger-solid)] active:bg-[var(--fill)] disabled:opacity-40"
                >
                  リンクを止める
                </button>
              ) : null}
            </div>
          </>
        ) : (
          <button
            type="button"
            onClick={() => void send("issue", "リンクを作りました")}
            disabled={pending}
            className={pillButtonClass}
          >
            1週間使えるリンクを作る
          </button>
        )}
        <ErrorMessage>{error}</ErrorMessage>
        <p className="px-1 text-[13px] text-[var(--muted)]">
          リンクを知っている部員とOB/OGは、誰でも参加できます。
        </p>
      </div>
    </Sheet>
  );
}
