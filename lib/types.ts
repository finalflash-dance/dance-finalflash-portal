/**
 * DB 行の TypeScript 型 (SPEC.md §5.2 のスキーマに対応)
 *
 * 日付は 'YYYY-MM-DD'、時刻は 'HH:MM' / 'HH:MM:SS' の文字列で扱う。
 * DB 側が date / time 型なので Date に変換せず文字列のまま流すことで、
 * UTC 変換による日付ズレを構造的に防ぐ (SPEC §2: 全機能 Asia/Tokyo 固定)。
 */

/** 'YYYY-MM-DD' */
export type DateString = string;
/** 'HH:MM'。DB から返る 'HH:MM:SS' は lib/time.ts の normalizeTime で丸める */
export type TimeString = string;

/**
 * `viewer` は「閲覧のみ」(v1.30)。引退した人が全体を見続けるための権限で、
 * 書き込みは一切できず、名簿・出欠・通知にも載らない (SPEC §3.8)。
 */
export type Role = "ob" | "member" | "coordinator" | "admin" | "viewer";
export type SlotStatus = "genre" | "open" | "unavailable";
export type ReservationStatus = "active" | "cancelled";
export type ImportFileStatus = "pending" | "confirmed";
/** present = 出席と答えた (v1.36)。行が無い人は、2027年1月からの練習では参加、それより前は「未回答」(v1.93) */
export type AttendanceStatus = "present" | "absent" | "late" | "leave_early";
export type NotificationType =
  | "number_added"
  | "schedule_updated"
  | "schedule_round"
  | "attendance_updated"
  /** 3役からの全体告知 (§6.7.4 / v1.30) */
  | "announcement";

// ---------- マスタ ----------

export interface Genre {
  id: number;
  code: string;
  sort_order: number;
}

export interface Room {
  id: number;
  name: string;
  section: string;
  sort_order: number;
}

export interface RoomAlias {
  alias: string;
  room_id: number;
}

// ---------- ユーザー ----------

export interface Profile {
  user_id: string;
  username: string;
  generation: number;
  main_genre_id: number;
  display_name: string;
  role: Role;
  /**
   * オーガナイザーの印 (SPEC §3.9)。role とは別に持ち、折衝・3役と兼ねられる。
   * 列は 0043 から。無い DB では undefined
   */
  is_organizer?: boolean;
  created_at: string;
}

export interface UserSubgenre {
  user_id: string;
  /** 2ジャン=2 / 3ジャン=3 */
  slot: 2 | 3;
  genre_id: number;
}

// ---------- 第1層: 予約枠 ----------

export interface ImportFile {
  id: string;
  filename: string;
  row_count: number;
  uploaded_by: string;
  status: ImportFileStatus;
  created_at: string;
}

export interface Reservation {
  id: string;
  import_file_id: string | null;
  date: DateString;
  start_time: TimeString;
  end_time: TimeString;
  room_id: number;
  status: ReservationStatus;
  note: string | null;
  created_by: string;
  created_at: string;
}

// ---------- 第2層: コマ ----------

export interface Slot {
  id: string;
  reservation_id: string;
  date: DateString;
  start_time: TimeString;
  end_time: TimeString;
  room_id: number;
  status: SlotStatus;
  /** status='genre' のとき必須 */
  genre_id: number | null;
  /** null = 全期対象 */
  target_generations: number[] | null;
  published: boolean;
  note: string | null;
  updated_at: string;
}

// ---------- 第3層: 空き申請 ----------

/** battle = バトル / session = セッション会 (0043。申請できるのは折衝・3役・オーガナイザー) */
export type ClaimUsageType = "genre" | "number" | "battle" | "session" | "legacy";

export interface Claim {
  id: string;
  slot_id: string;
  user_id: string;
  date?: DateString;
  room_id?: number;
  start_time: TimeString;
  end_time: TimeString;
  usage_type?: ClaimUsageType;
  genre_id?: number | null;
  number_id?: string | null;
  purpose: string | null;
  created_at: string;
}

// ---------- 第3層: ナンバー ----------

/** DB の numbers テーブル。グローバルの Number と衝突するため DanceNumber とする */
export interface DanceNumber {
  id: string;
  name: string;
  owner_id: string;
  created_at: string;
}

export interface NumberMember {
  number_id: string;
  user_id: string;
  added_at: string;
}

export interface NumberEvent {
  id: string;
  number_id: string;
  date: DateString;
  start_time: TimeString;
  end_time: TimeString;
  /** 自由記入 (レンタルスタジオ名等) */
  place: string;
  note: string | null;
  created_at: string;
}

// ---------- その他 ----------

export interface CalendarToken {
  user_id: string;
  token: string;
  created_at: string;
}

export interface NotificationRow {
  id: string;
  user_id: string;
  type: NotificationType;
  title: string;
  body: string | null;
  created_at: string;
  read_at: string | null;
}

export interface Attendance {
  id: string;
  user_id: string;
  /** 公式練の出欠 */
  slot_id: string | null;
  /** ナンバー練の出欠 */
  number_event_id: string | null;
  /** スタ練の出欠 (0013) */
  genre_practice_id?: string | null;
  /** 空き申請(ジャンル練・ナンバー練)の出欠 (0034) */
  claim_id?: string | null;
  status: AttendanceStatus;
  /** late=到着予定時刻 / leave_early=退出予定時刻 */
  time_value: TimeString | null;
  /** 遅刻・欠席・早退の理由 (0024) */
  reason?: string | null;
  updated_at: string;
}

export interface RoomStatus {
  date: DateString;
  room_id: number;
  /** true=開錠済(○) / false=施錠中(×)。行が無ければ × 扱い */
  is_unlocked: boolean;
  updated_by: string;
  updated_at: string;
}

export interface AdminAuditLog {
  id: string;
  actor_id: string;
  target_user_id: string | null;
  action: string;
  detail: unknown;
  created_at: string;
}

export interface AppSetting {
  key: "signup_pass" | "coordinator_pass" | "admin_pass";
  value_hash: string;
  updated_at: string;
}

// ---------- 画面共通 ----------

/** マイカレンダー / ics で共通に扱うイベント (SPEC §6.4 / §10) */
export interface MyEvent {
  /**
   * `studio` = スタ練 (§6.3.1 / v1.23)。ジャンルの有志がスタジオを取って行う練習。
   * **表示のうえでは公式練 (`genre`) と同じ扱い**にする — 同じ色、同じ絞り込みキー。
   * 利用者から見れば「BREAKの練習」で、主催が公式かどうかは探すときの関心事ではない。
   */
  kind: "genre" | "claim" | "number" | "studio" | "event" | "deadline";
  /** ics の UID に使う恒久 ID (元テーブルの主キー) */
  sourceId: string;
  /**
   * まとめる前の元 ID すべて (SPEC §6.4-1 / v1.12)。
   *
   * 同じジャンル・同じ時間帯の公式練が複数の部屋にあるときは1件にまとめるが、
   * **出欠は部屋ごとのコマに紐づいている**ので、窓を開くときは全部のコマを
   * 見にいく必要がある。まとめていない予定では `[sourceId]` と同じ。
   */
  sourceIds: string[];
  date: DateString;
  startTime: TimeString;
  endTime: TimeString;
  title: string;
  location: string;
  /**
   * kind='number' のときの所属ナンバー。タブ③の絞り込みチップと
   * 色の割り当てに使う (SPEC §6.4-3)。それ以外は null。
   */
  numberId: string | null;
  /**
   * kind='genre' / 'studio' / 'claim'(ジャンル練) のときのジャンルコード。
   * ラベルカレンダーのマスに出す短い表示 (§6.4-4) と色の割り当てに使う。それ以外は null。
   */
  genreCode: string | null;
  /**
   * kind='claim' のときの用途 (v1.58)。ジャンル練なら対象ジャンルの色と出欠、
   * ナンバー練なら参加メンバーのナンバー色と出欠へ繋ぐ。
   */
  claimUsageType?: ClaimUsageType;
  /** kind='claim' のときの申請者 user_id (本人の取り消しボタン表示に使う) */
  claimOwnerId?: string;
  /** kind='claim' (usageType='genre') のときのジャンル ID */
  genreId?: number | null;
  /**
   * 終日の予定 (v1.30)。時刻の無いサークルイベントと締切。
   * startTime/endTime は 00:00/24:00 が入っているが、表示と ics では使わない。
   */
  allDay?: boolean;
  /**
   * 複数日にわたる予定の最終日 (v1.30。合宿など)。1日で終わる予定では持たない。
   * 日をまたぐ深夜練 (§6.3 / v1.21) は従来どおり終了 <= 開始で表し、ここは使わない。
   */
  lastDate?: DateString;
  /** 締切のリンク (Google フォーム等) */
  url?: string | null;
  /** 大事な締切 (§6.7.2) */
  important?: boolean;
  /** 締切の時刻。null は「その日中」 */
  dueTime?: TimeString | null;
  /**
   * メモ (持ち物・集合場所など。v1.32.5)。
   * 公式練のコマのメモも入れる (v1.52。現役の誰でも書ける。書いた人は出欠の窓で出す)
   */
  note?: string | null;
}

// ---------- v1.30: イベント・締切・告知 (§6.7) ----------

export interface CircleEvent {
  id: string;
  title: string;
  date: DateString;
  end_date: DateString;
  start_time: TimeString | null;
  end_time: TimeString | null;
  place: string;
  note: string | null;
  show_to_ob: boolean;
  created_by: string;
  created_at: string;
  updated_at: string;
}

/** イベントの出席 (§6.7.1。0043) */
export type EventAnswerStatus = "going" | "undecided" | "not_going";

export interface Deadline {
  id: string;
  title: string;
  due_date: DateString;
  due_time: TimeString | null;
  url: string | null;
  note: string | null;
  important: boolean;
  /** 過ぎたらジャンルの確認の窓を出す (0042)。列が無い DB では undefined */
  ask_genre?: boolean;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface Announcement {
  id: string;
  title: string;
  body: string;
  include_ob: boolean;
  created_by: string;
  created_at: string;
}
