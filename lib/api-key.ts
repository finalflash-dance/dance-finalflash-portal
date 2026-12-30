import { createHash, timingSafeEqual } from "node:crypto";

/**
 * 外からの読み取り用の鍵を確かめる (SPEC.md §8.18 / v1.96)
 *
 * 受け付けるのは `Authorization: Bearer <鍵>` だけ。URL に付ける形にすると、
 * アクセスの記録や共有したURLに鍵が残るため。
 * 長さの違いも漏らさないよう、ハッシュどうしを比べる。
 */
export function isValidApiKey(request: Request, expected: string | undefined): boolean {
  if (!expected) return false;
  const provided = /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  if (!provided) return false;
  return timingSafeEqual(digest(provided), digest(expected));
}

function digest(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}
