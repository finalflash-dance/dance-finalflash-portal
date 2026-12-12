"use client";

import { useState } from "react";

import { Sheet } from "@/components/Sheet";
import { ErrorMessage, buttonClass, secondaryButtonClass } from "@/components/ui";
import { recoveryQrSvg } from "@/lib/qr";
import { formatAsTokyoDateTime } from "@/lib/time";

export function PasskeyRecoveryControl({ userId, username }: { userId: string; username: string }) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [revokeExisting, setRevokeExisting] = useState(true);
  const [link, setLink] = useState<{ url: string; expiresAt: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  function close() {
    if (pending) return;
    setOpen(false);
    setError(null);
    setLink(null);
    setCopied(false);
    setRevokeExisting(true);
  }

  async function issue() {
    if (pending || link) return;
    setPending(true);
    setError(null);
    try {
      const response = await fetch(`/api/admin/users/${userId}/recovery-link`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ revokeExisting }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || typeof result?.url !== "string" || typeof result.expiresAt !== "string") {
        setError(result?.error ?? "再登録リンクを発行できませんでした。");
        return;
      }
      setLink({ url: result.url, expiresAt: result.expiresAt });
    } catch {
      setError("再登録リンクを発行できませんでした。");
    } finally {
      setPending(false);
    }
  }

  async function copyLink() {
    if (!link) return;
    setError(null);
    try {
      await navigator.clipboard.writeText(link.url);
      setCopied(true);
    } catch {
      setError("リンクをコピーできませんでした。");
    }
  }

  const qr = link ? recoveryQrSvg(link.url) : null;
  return (
    <>
      <button type="button" className={secondaryButtonClass} onClick={() => setOpen(true)}>
        パスキー再登録リンクを発行
      </button>
      {open ? (
        <Sheet title="パスキー再登録リンク" onClose={close}>
          <div className="space-y-4">
            <p className="break-words text-[15px] font-semibold">{username}</p>
            <p className="rounded-xl bg-[var(--fill)] p-3 text-[14px]">グループLINEなど複数人が見える場所には貼らないでください。</p>
            <ErrorMessage>{error}</ErrorMessage>
            {link && qr ? (
              <>
                <svg role="img" aria-label="再登録リンクのQRコード" viewBox={`0 0 ${qr.size} ${qr.size}`} className="mx-auto w-full max-w-[245px]" shapeRendering="crispEdges">
                  <rect width={qr.size} height={qr.size} fill="white" />
                  <path d={qr.path} fill="black" />
                </svg>
                <p className="text-center text-[14px] text-[var(--muted)]">有効期限 {formatAsTokyoDateTime(link.expiresAt)}</p>
                <button type="button" className={buttonClass} onClick={copyLink}>リンクをコピー</button>
                {copied ? <p role="status" className="text-center text-[14px]">コピーしました</p> : null}
              </>
            ) : (
              <>
                <p className="text-[14px]">有効期限は24時間です。以前の未使用リンクは使えなくなります。</p>
                <label className="flex min-h-11 items-center gap-2 text-[15px]">
                  <input type="checkbox" checked={revokeExisting} onChange={(event) => setRevokeExisting(event.target.checked)} disabled={pending} />
                  再登録時に古いパスキーを失効させる
                </label>
                <button type="button" className={buttonClass} onClick={issue} disabled={pending}>
                  {pending ? "発行中…" : "発行する"}
                </button>
              </>
            )}
          </div>
        </Sheet>
      ) : null}
    </>
  );
}
