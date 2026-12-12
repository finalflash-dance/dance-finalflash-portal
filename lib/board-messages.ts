import type { SupabaseClient } from "@supabase/supabase-js";

import { isMissingRelation } from "@/lib/schema-errors";

/**
 * 掲示板の連絡の型と変換 (SPEC.md §6.1.3 / v1.27)
 *
 * **`"use client"` のファイルに置かないこと。** サーバーコンポーネント
 * (overview/page.tsx) からも呼ぶため、クライアント側のモジュールに置くと
 * リクエスト時に落ちる。v1.12 で部室の鍵ボードが同じ形で本番を落としたので、
 * 素の関数はここへ切り出してある (lib/club-key.ts と同じ理由)。
 */

export type BoardScope = "room" | "club_key";

export interface BoardMessage {
  id: string;
  body: string;
  userId: string;
  username: string;
  createdAt: string;
  roomId?: number | null;
}

/** 連絡の入力上限。長文は掲示板ではなくLINEでやってもらう */
export const MESSAGE_MAX_LENGTH = 300;

/** DBの行を画面用の形に。サーバー・クライアントの両方から呼ぶ */
export function toBoardMessages(rows: unknown): BoardMessage[] {
  return (
    (rows ?? []) as {
      id: string;
      body: string;
      user_id: string;
      created_at: string;
      room_id?: number | null;
      profiles: { username: string } | null;
    }[]
  ).map((row) => ({
    id: row.id,
    body: row.body,
    userId: row.user_id,
    username: row.profiles?.username ?? "(不明)",
    createdAt: row.created_at,
    roomId: row.room_id ?? null,
  }));
}

/** 0035 適用前はタグを出さず、従来の連絡を読み込む。 */
export async function readBoardMessages(client: SupabaseClient, scope: BoardScope, date: string | null) {
  const columns = "id, body, user_id, created_at, profiles(username)";
  function select(withRoomId: boolean) {
    const query = client
      .from("board_messages")
      .select(withRoomId ? `${columns}, room_id` : columns)
      .eq("scope", scope)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false });
    return date === null ? query.is("date", null) : query.eq("date", date);
  }

  let roomTags = scope === "room";
  let result = await select(roomTags);
  if (roomTags && isMissingRelation(result.error)) {
    roomTags = false;
    result = await select(false);
  }
  return { messages: toBoardMessages(result.data).reverse(), error: result.error, roomTags };
}
