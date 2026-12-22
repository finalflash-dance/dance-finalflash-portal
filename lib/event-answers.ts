/**
 * イベントの出席 (SPEC.md §6.7.1)
 *
 * 練習の出欠と違って対象の名簿が無く、OB/OG を含めて見える人は誰でも答えられる。
 * そのため「未回答」の人は数えない。
 */
import type { EventAnswerStatus } from "@/lib/types";

/** 並びは画面のボタンの並び */
export const EVENT_ANSWERS: readonly { status: EventAnswerStatus; label: string }[] = [
  { status: "going", label: "行く" },
  { status: "undecided", label: "未定" },
  { status: "not_going", label: "行かない" },
];

export interface EventAnswer {
  userId: string;
  username: string;
  status: EventAnswerStatus;
}

export interface EventAnswerGroup {
  status: EventAnswerStatus;
  label: string;
  /** 新しい期が上、同じ期の中は名前順 */
  people: EventAnswer[];
}

/** 答えごとにまとめる。誰もいない答えは出さない */
export function groupEventAnswers(answers: readonly EventAnswer[]): EventAnswerGroup[] {
  return EVENT_ANSWERS.map(({ status, label }) => ({
    status,
    label,
    people: answers
      .filter((answer) => answer.status === status)
      .sort(
        (a, b) =>
          (Number.parseInt(b.username, 10) || 0) - (Number.parseInt(a.username, 10) || 0) ||
          a.username.localeCompare(b.username, "ja"),
      ),
  })).filter((group) => group.people.length > 0);
}
