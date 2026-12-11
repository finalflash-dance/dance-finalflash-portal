"use client";

import type { PasskeyListItem } from "@supabase/supabase-js";
import { useCallback, useEffect, useState } from "react";

import { PasskeyAction } from "@/components/PasskeyAction";
import { SettingsGroup } from "@/components/SettingsGroup";
import { ErrorMessage, Field, inputClass, secondaryButtonClass } from "@/components/ui";
import { passkeyError } from "@/lib/auth/passkey-browser";
import { confirmAction } from "@/lib/confirm";
import { createClient } from "@/lib/supabase/client";

export function PasskeySection({ active, username }: { active: boolean; username?: string }) {
  const [keys, setKeys] = useState<PasskeyListItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [name, setName] = useState("");

  const refresh = useCallback(async () => {
    setError(null);
    try {
      const result = await createClient().auth.passkey.list();
      if (result.error || !result.data) {
        setError(passkeyError(result.error, "パスキーの一覧を取得できませんでした。"));
        return;
      }
      setKeys(result.data);
    } catch (error) {
      setError(passkeyError(error, "パスキーの一覧を取得できませんでした。"));
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  async function update(event: React.FormEvent, passkeyId: string) {
    event.preventDefault();
    if (!name.trim() || pending) return;
    setPending(true);
    setError(null);
    try {
      const result = await createClient().auth.passkey.update({ passkeyId, friendlyName: name.trim() });
      if (result.error) throw result.error;
      setEditing(null);
      await refresh();
    } catch (error) {
      setError(passkeyError(error, "名前を変更できませんでした。"));
    } finally {
      setPending(false);
    }
  }

  async function remove(passkeyId: string) {
    if (pending || !keys) return;
    setPending(true);
    try {
      const confirmed = await confirmAction(keys.length === 1
        ? "最後のパスキーです。削除するとパスキーでログインできなくなります。削除しますか？"
        : "このパスキーを削除しますか？");
      if (!confirmed) return;
      setError(null);
      const result = await createClient().auth.passkey.delete({ passkeyId });
      if (result.error) throw result.error;
      setEditing(null);
      await refresh();
    } catch (error) {
      setError(passkeyError(error, "パスキーを削除できませんでした。"));
    } finally {
      setPending(false);
    }
  }

  return (
    <SettingsGroup
      title="パスキー"
      icon="passkey"
      anchor="passkeys"
      summary={keys === null ? undefined : `${keys.length}件`}
      hint="パスキーは顔認証や指紋でログインする仕組みです。機種を変えたときは、新しい端末でここから追加してください。"
    >
      {keys?.length === 0 ? (
        <p className="text-[14px] text-[var(--muted)]">{active ? "パスキーを登録すると、次回からパスキーでログインできます。" : "登録済みのパスキーはありません"}</p>
      ) : null}
      {keys?.length ? (
        <ul className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--cell)] px-4">
          {keys.map((key, index) => {
            const label = key.friendly_name || `パスキー ${index + 1}`;
            return (
              <li key={key.id} className="space-y-2 py-3">
                <p className="break-words text-[15px] font-semibold">{label}</p>
                {editing === key.id ? (
                  <form onSubmit={(event) => void update(event, key.id)} className="space-y-2">
                    <Field label="パスキー名">
                      <input className={inputClass} maxLength={120} value={name} onChange={(event) => setName(event.target.value)} required />
                    </Field>
                    <div className="flex flex-wrap gap-3">
                      <button type="submit" className={secondaryButtonClass} disabled={pending || !name.trim()}>保存</button>
                      <button type="button" className={secondaryButtonClass} onClick={() => setEditing(null)} disabled={pending}>キャンセル</button>
                    </div>
                  </form>
                ) : (
                  <div className="flex flex-wrap gap-3">
                    <button type="button" className={secondaryButtonClass} aria-label={`${label}の名前を変更`} disabled={pending} onClick={() => { setName(key.friendly_name ?? ""); setEditing(key.id); }}>名前を変更</button>
                    <button type="button" className="min-h-11 px-2 text-[14px] text-[var(--danger-fg)]" aria-label={`${label}を削除`} disabled={pending} onClick={() => void remove(key.id)}>削除</button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      ) : null}
      <ErrorMessage>{error}</ErrorMessage>
      <PasskeyAction mode="register" label="この端末を追加" userName={username} onSuccess={refresh} />
    </SettingsGroup>
  );
}
