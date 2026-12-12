/**
 * 表示名を期・ジャンル・名前に分ける (v1.67 / Figma B2・C3・C4)
 *
 * 表示名は「26HIPHOPたろう」の形 (期の数字 + ジャンルの英字 + 名前)。行では名前を大きく、
 * 「26期 HIPHOP」を下に小さく出す。形に合わない名前 (古いデータなど) はそのまま名前として返す。
 */
export type MemberName = { generation: number | null; genre: string | null; name: string };

export function splitMemberName(username: string): MemberName {
  const match = /^(\d{1,3})([A-Z&]+)(.+)$/.exec(username);
  if (!match) return { generation: null, genre: null, name: username };
  return { generation: Number(match[1]), genre: match[2], name: match[3] };
}

/** 「26期 HIPHOP」。分けられない名前は空 */
export function memberCodeLabel(member: MemberName): string {
  if (member.generation === null) return "";
  return `${member.generation}期 ${member.genre ?? ""}`.trim();
}

/** 頭文字の丸に出す1文字 */
export function memberInitial(username: string): string {
  return splitMemberName(username).name.slice(0, 1);
}
