# dance-finalflash-portal 機能追加 要件定義書

- **作成日**: 2026-12-09
- **対象リポジトリ**: `finalflash-dance/dance-finalflash-portal`（基準ブランチ: `develop` / `SPEC.md` v1.51.3 時点）
- **目的**: 部員（約150人・9ジャンル）と3役・折衝担当が迷わず使える UI と運用基盤を整え、承認後に実装および運用マニュアル整備へ進むための合意ドキュメント。

> [!IMPORTANT]
> 本書はフェーズ1の成果物であり、**承認前に実装は開始しない**。仕様判断が未確定な点は推測で埋めず「第3章 未決事項」に列挙している。  
> 承認後の各実装PRでは、`AGENTS.md` に従い **先に `SPEC.md` を更新してから実装** し、`npm run typecheck && npm run lint && npm test && npm run build` を通す。

---

## 0. 引き継ぎ時の前提・コードと本番DBの差分

引き継ぎ時点でリポジトリ（`develop`）と本番環境の間に把握しておくべき重要な前提がある。

1. **マイグレーションの定義状況と本番適用差分の可能性**
   - リポジトリの `supabase/migrations/` には `0001_init.sql` 〜 `0031_room_status_logs.sql` が存在する。
   - `lib/schema.ts` の `hasSchemaV2()` が `schedule_answers` テーブル（`0028`）の有無を実行時に確認しており、`0020`〜`0029` が未適用の DB では新機能（イベント・締切・告知・日程調整・出欠の「出席」と「理由」等）を自動で隠す後方互換設計（`SPEC.md` §13.5 / v1.49）が入っている。`0030`（対象期期間）と `0031`（鍵開閉記録）も個別にテーブル有無を判定する。
   - `docs/major-update.md`（2026-11-09 記録）時点では本番 DB は `0019` まで適用済みと記されている。実装着手前に本番 Supabase でどこまで適用済みかを読み取り専用 SQL（付録A）で確認する必要がある。
2. **既にリポジトリ内に存在する関連コード**
   - **要件 C-1（遅刻・欠席の理由）**: `0024`（`attendances.reason`）および `components/AttendanceSheet.tsx`・`app/(app)/numbers/[id]/AttendanceTable.tsx` に実装済み（`hasSchemaV2()` が true の DB で有効化される）。
   - **要件 D（日程調整＋自動割り振り基盤）**: `0027`・`0028`・`0029`、および `lib/scheduling/`（HiGHS 整数計画法ソルバー）と `/schedule`・`/coordinator` が実装済み。ただし折衝画面のワークフロー明確化・ルール説明・「なぜそうなったか」の根拠表示が未整備。
   - **Google ログイン関連コード**: `components/GoogleSignInButton.tsx`、`lib/google-signin.ts`、`app/(public)/welcome/page.tsx`、`app/auth/callback/route.ts`、`app/auth/app-callback/route.ts`、`app/api/auth/complete-profile/route.ts` が存在する（OAuth 環境変数未設定の環境ではボタン非表示）。方針 A に従い撤去対象となる。
3. **ブランチ・デプロイ運用**
   - `作業ブランチ → develop → main（本番）`。`main` は本番そのもの（Vercel Tokyo `hnd1`、Cron 2本設定済み）。
   - リポジトリは公開であり、Vercel Hobby プランで Organization 公開リポジトリを運用中（シークレット類は `.env.local` と Vercel 環境変数のみに置き、コード・文書・PR に書かない）。

---

## 1. 現状調査まとめ

### 1.1 画面一覧とロール別のできること

#### ロール体系（5種類）
| ロール (`profiles.role`) | 対象 | 権限・包含関係 | 備考 |
|---|---|---|---|
| `member` | 現役サークル生 | 基本ロール | 全体・ナンバー・ホーム・空き申請・出欠・鍵 |
| `coordinator` | 折衝担当 | `coordinator ⊃ member` | 上記＋予約取込・日程調整管理・コマ割り・公開・イベント/締切 |
| `admin` | 3役（幹部＝管理者） | `admin ⊃ coordinator ⊃ member` | 上記＋ユーザー管理・合言葉変更・全体告知・公開後対象期変更 |
| `ob` | 卒業生（OB/OG） | 包含関係の**外側** | ホーム（ナンバーと `show_to_ob` イベントのみ）・ナンバー・`ics` のみ。昇格不可 |
| `viewer` | 閲覧のみ（引退後保守等） | 包含関係の**外側** | 全画面閲覧可だが `AS RESTRICTIVE` RLS（`0018`, `0029`）で全書込禁止・名簿/宛先除外。昇格不可 |

#### 画面・ルート一覧
| パス | 主なファイル | 対象ロール | 各ロールが画面で行うこと |
|---|---|---|---|
| `/login` | `app/(public)/login/page.tsx`<br>`LoginForm.tsx` | 未ログイン | ユーザーID＋マイパスワードでログイン（環境変数設定時のみ Google ボタン表示） |
| `/signup` | `app/(public)/signup/page.tsx`<br>`SignupForm.tsx` | 未ログイン | 期（現役候補または手入力）・1ジャン・名前・2/3ジャン(任意)・マイパスワード(2回)・サークル生合言葉を入力して新規登録 |
| `/welcome` | `app/(public)/welcome/page.tsx` | Googleログイン後未登録者 | 期・ジャンル・名前・合言葉を入力してプロフィール作成（Google廃止に伴い撤去予定） |
| `/` | `app/(app)/(calendar)/page.tsx`<br>`CalendarHome.tsx` | 全員<br>（下部タブ①「ホーム」） | **部員**: 日程調整回答カード（受付中のみ）、週帯／月カレンダー切替、日別予定（`一覧`/`時間`/`部屋`）、他ジャンル・空き表示フィルタ、出欠登録、空きコマ申請・本人申請取消、近い締切、鍵サマリ<br>**折衝・3役**: 上記＋「運営 ›」カード<br>**OB**: 所属ナンバー練と `show_to_ob` イベントのみ（鍵・空き・「部屋」非表示）<br>**閲覧のみ**: 閲覧のみ |
| `/overview`, `/me` | `app/(app)/(calendar)/overview/page.tsx`<br>`app/(app)/me/page.tsx` | 全員 | 旧URL互換のため `/` へ転送（`/me` は 308 リダイレクト） |
| `/number-cal` | `app/(app)/number-cal/page.tsx`<br>`NumberCalendarClient.tsx` | 全員<br>（下部タブ②「ナンバー」） | **部員・折衝・3役**: 所属ナンバー一覧、新規ナンバー作成、自分の1〜3ジャン単位のスタ練（`genre_practices`）登録・本人編集/削除<br>**OB**: ナンバー一覧・作成のみ<br>※旧 `/numbers` はここへ転送 |
| `/numbers/[id]` | `app/(app)/numbers/[id]/page.tsx`<br>`NumberDetailClient.tsx`<br>`AttendanceTable.tsx` | ナンバー所属メンバーのみ（非メンバーは404） | **メンバー**: 日程一覧閲覧、出欠登録（`AttendanceSheet`）、全日程×メンバー出欠表（理由付き）閲覧、自主脱退<br>**主催（`owner_id`）**: メンバー追加/削除（OBフィルタ切替可）、日程（日跨ぎ・メモ可）追加/編集/削除、ナンバー削除（RLS上 `admin` も削除可） |
| `/keys/room` | `app/(app)/keys/room/page.tsx`<br>`RoomStatusBoard.tsx`<br>`BoardMessages.tsx`, `KeysHistory.tsx` | 現役・閲覧のみ<br>（OB は `/` へ転送） | 当日使う部屋・報告あり部屋・前日から開いたままの部屋の開錠/施錠報告（8秒取消猶予＋現役全員Push）、当日限定連絡欄（300字・本人削除）、開閉履歴閲覧（`/keys` はここへ転送） |
| `/keys/club-key` | `app/(app)/keys/club-key/page.tsx`<br>`ClubKeyBoard.tsx`<br>`BoardMessages.tsx`, `KeysHistory.tsx` | 現役・閲覧のみ<br>（OB は `/` へ転送） | 部室の鍵の「所持中に変更」（8秒取消猶予＋現役全員Push）、通年連絡欄、受け渡し履歴閲覧 |
| `/notifications` | `app/(app)/notifications/page.tsx`<br>`NotificationList.tsx` | 全員（右上🔔） | 未読＋既読直近30件のお知らせ閲覧、タップで既読化＆関連画面へ遷移 |
| `/schedule` | `app/(app)/schedule/page.tsx`<br>`ScheduleClient.tsx` | 現役のみ（`0028` 適用時、OB/`viewer` 不可） | 募集中の月に対し、日×コマ時間ごとに `○/△/×/未回答` をタップまたは曜日指定一括で回答（500msデバウンス自動保存） |
| `/schedule/plan` | `app/(app)/schedule/plan/page.tsx` | 折衝・3役 | `/coordinator?step=plan` へ転送 |
| `/settings` | `app/(app)/settings/page.tsx`<br>`SettingsClient.tsx` | 全員（右上⚙️） | アカウント表示、2/3ジャン設定（現役のみ・今日以降に反映）、カレンダー購読（`webcal://`/Google/URL再発行）、Web Push設定（現役のみ・カテゴリ別）、ホーム並び変更（OB除く）、外観モード（自動/ライト/ダーク）、合言葉で権限追加（現役のみ）、運営画面への入口（折衝・3役）、ログアウト |
| `/coordinator` | `app/(app)/coordinator/page.tsx`<br>`CoordinatorClient.tsx` ほか | 折衝・3役（運営ナビ「折衝」、PC幅前提） | 対象月を共有し、①予約（CSV取込・エイリアス学習・部屋追加）→ ②日程調整（募集開始/締切・進捗 ※`0028` 適用時）→ ③割り振り（自動割り振り・基準/例外コマ時間設定・日別カード/表/タイムライン編集・分断予約結合/取消）→ ④公開（対象期期間設定・未割当の自動空き化・一括公開＆通知） |
| `/manage` | `app/(app)/manage/page.tsx`<br>`ManageClient.tsx` | 折衝・3役（運営ナビ「イベント」※`0020` 適用時） | **折衝・3役**: サークルイベント・締切の追加/編集/削除<br>**3役のみ**: 全体告知の送信/削除、公式練の対象期期間の通年管理（`0030` 適用時） |
| `/admin` | `app/(app)/admin/page.tsx`<br>`AdminClient.tsx` | 3役のみ（運営ナビ「管理者」） | 人数要約、期指定の一括OB/OG移行、名簿検索・個別編集（名前/期/1ジャン修正とID・ダミーメール再生成、ロール変更、仮パスワード発行、活動記録のない誤登録削除）、合言葉3種変更 |
| 共通 UI | `components/HelpButton.tsx`, `Tour.tsx`, `LaunchPrompts.tsx` | 全員 | `?` ヒント手順・用語集、画面別初回ツアー、ホーム画面追加/通知案内（`/demo/*` は Supabase 未設定時のみ表示・本番 404） |

---

### 1.2 現在の認証・権限の仕組み

1. **メールアドレスを持たない ID 設計**
   - ユーザーID（`username`）は `{期}{1ジャンコード}{表示名}`（例: `22BREAKたろう`）。
   - `lib/auth/email.ts` の `dummyEmail(username)` が `u_${sha256(username).slice(0, 16)}@noemail.example.com` を決定的に生成し、Supabase Auth の `email` として登録・照合する。
   - Supabase Dashboard 側では一般サインアップ OFF・メール確認 OFF を前提としている（Google ログイン導入時のみ一般サインアップ ON ＋ `0025` で未登録者遮断）。
2. **新規登録 (`POST /api/auth/signup`)**
   - `lib/auth/register.ts` で `app_settings.signup_pass` を bcrypt 照合 → `username` 重複確認 → service role（`auth.admin.createUser`、`email_confirm: true`）で Auth ユーザー作成 → `profiles`・`user_subgenres`・`calendar_tokens`（32byte乱数）を登録（途中で失敗時は Auth ユーザーを削除してロールバック）。
   - レート制限: `hitRateLimit`（`0021` `rate_limits` テーブル）により IP ごと 5回/分。
3. **ログインとセッション管理 (`POST /api/auth/login`, `middleware.ts`)**
   - サーバー側で `dummyEmail(username)` を再合成し、`supabase.auth.signInWithPassword` を実行。エラーメッセージは在籍探り防止のため理由を問わず「IDまたはパスワードが違います」に統一。
   - レート制限: IP ごと 10回/分 ＋ ユーザーID ごと 10回/10分。
   - `@supabase/ssr` により HTTP cookie でセッションを保持し、`middleware.ts` が全ページリクエストで `supabase.auth.getUser()` を呼んでトークン更新と未ログイン時の `/login` リダイレクト（API は 401 JSON）を行う。
   - 公開許可パス: `/login`, `/signup`, `/auth/callback`, `/auth/app-callback`, `/api/auth/*`, `/api/cal/*`, `/api/health`, `/api/cron/*`, `manifest.webmanifest`, `sw.js`。
4. **パスワード再発行と属性修正**
   - 本人用のパスワード変更 UI は現状存在しない。
   - 忘れた場合: 3役が `/admin` から `POST /api/admin/users/[id]/reset-password` を実行すると、紛らわしい文字（`0/O`, `1/l/I`）を除いた12文字の仮パスワードを生成して `auth.admin.updateUserById` で上書きし、レスポンスで1度だけ表示する（平文ログ禁止、`admin_audit_logs` には発行事実のみ記録）。
   - 3役が期・1ジャン・表示名を修正した場合（`PATCH /api/admin/users/[id]`）は、`username` 再生成と同時に `auth.users` のダミーメールも再合成して更新する。
5. **権限の分け方と多層防御**
   - **UI層**: `app/(app)/layout.tsx` で `getCurrentProfile()` を取得し、`RoleProvider` で画面要素を出し分ける（`ob` は2タブ、未登録者は `/welcome` へ強制転送）。
   - **API層**: `lib/auth/guard.ts` の `requireRole("member" | "coordinator" | "admin")` がセッションと `profiles.role` を再検証。全員に通知が飛ぶ操作（鍵開閉・部室鍵・掲示板・告知・日程調整開始）と合言葉照合・ユーザー管理は必ず Route Handler 経由で行う。
   - **DB層（最終防衛線）**: PostgreSQL RLS ヘルパー関数（`app_role()`, `app_main_genre()`, `is_coordinator_or_above()`, `is_number_member()`）で制御。`viewer` は既存許可ポリシーを変更せず `AS RESTRICTIVE` ポリシーを重ねて書込を全面禁止している。

---

### 1.3 DB テーブル構成と主な関係

`supabase/migrations/0001` 〜 `0031` で定義される現行テーブルは全33テーブル（`0016` の `slot_periods` は `0017` で廃止済み）。

#### マスタ・ユーザー・システム系（10テーブル）
| テーブル | 導入 | 主キー | 主なカラム・制約・役割 |
|---|---|---|---|
| `genres` | `0001` | `id` (smallint) | 9ジャンル固定シード (`BREAK`〜`GIRLS`) |
| `rooms` | `0001`/`0009` | `id` (smallint identity/seq) | 練習場所マスタ (`name`, `section`, `sort_order`)。折衝以上が API 経由で追加可 |
| `room_aliases` | `0001` | `alias` (text) | `room_id → rooms.id`。CSV取込時の部屋名正規化辞書 |
| `profiles` | `0001`/`0018` | `user_id → auth.users.id` | `username`(unique), `generation`, `main_genre_id → genres`, `display_name`, `role` (`ob`/`member`/`coordinator`/`admin`/`viewer`) |
| `user_subgenres` | `0001` | `(user_id, slot)` | `slot IN (2,3)`, `genre_id → genres`。現在の2/3ジャン |
| `user_subgenre_periods` | `0022` | `id` (bigint) | 2/3ジャンの有効期間 (`from_date`, `to_date`)。`user_subgenres` 変更トリガで自動履歴化 |
| `calendar_tokens` | `0001` | `user_id → profiles` | `token`(unique)。`.ics` 購読URL用秘密トークン（クライアントRLS全拒否） |
| `app_settings` | `0001` | `key` (text) | `signup_pass`, `coordinator_pass`, `admin_pass` の bcrypt ハッシュ（クライアントRLS全拒否） |
| `admin_audit_logs` | `0001` | `id` (uuid) | `actor_id → profiles`, `target_user_id → profiles (on delete set null)`, `action`, `detail` |
| `rate_limits` | `0021` | `key` (text) | API試行回数制限（`hit_rate_limit()` 関数・service role 専用） |

#### 第1層〜第3層・日程調整・出欠系（14テーブル）
| テーブル | 導入 | 主キー | 主なカラム・FK・制約 |
|---|---|---|---|
| `import_files` | `0001` | `id` (uuid) | CSV取込監査記録（`filename`, `row_count`, `uploaded_by → profiles`, `status`） |
| `reservations` | `0001`/`0003` | `id` (uuid) | **第1層 予約枠**。`import_file_id`, `date`, `start_time`, `end_time`, `room_id`, `status` (`active`/`cancelled`)。部分ユニーク `reservations_active_unique` |
| `slot_period_base` | `0017` | `(month, position)` | 月ごとの基準コマ時刻（`position 1..12`） |
| `slot_period_overrides` | `0017` | `(date, section, position)` | 日×建物単位のコマ時刻例外 |
| `generation_periods` | `0030` | `id` (uuid) | 対象期期間 (`start_date`, `end_date`, `generations[]`, `name`)。`EXCLUDE USING gist` で期間重複禁止 |
| `slots` | `0001`/`0004` | `id` (uuid) | **第2層 コマ**。`reservation_id → reservations (cascade)`, `date`, `start_time`, `end_time`, `room_id`, `status` (`genre`/`open`/`unavailable`), `genre_id`, `target_generations[]`, `published`, `note`。`slots_no_overlap`（同一 `reservation_id` 内時間重複禁止） |
| `schedule_rounds` | `0028` | `id` (uuid) | 日程調整の回（`month` unique・月初固定, `deadline`, `status` `open`/`closed`） |
| `schedule_answers` | `0028` | `(round_id, user_id, date, start_time, end_time)` | メンバー回答（`ok`/`maybe`/`no`、行なし=未回答）。受付中かつ締切日以前のみ本人書込可 |
| `claims` | `0001`/`0002` | `id` (uuid) | **第3層 空き申請**。`slot_id → slots (cascade)`, `user_id → profiles (cascade)`, `start_time`, `end_time`, `purpose`。`EXCLUDE USING gist (slot_id WITH =, timerange(start_time, end_time) WITH &&)`、`claims_ten_minutes` CHECK |
| `genre_practices` | `0012`/`0014` | `id` (uuid) | スタ練。`genre_id`, `date`, `start_time`, `end_time` (`<>` 日跨ぎ可), `place`, `note`, `target_generations[]`, `created_by` |
| `numbers` | `0001` | `id` (uuid) | ナンバー本体（`name`, `owner_id → profiles`）。作成時トリガで主催をメンバー自動追加 |
| `number_members` | `0001` | `(number_id, user_id)` | ナンバー所属メンバー（cascade） |
| `number_events` | `0001`/`0010` | `id` (uuid) | ナンバー練日程（`number_id`, `date`, `start_time`, `end_time` `<>` 日跨ぎ可, `place`, `note`） |
| `attendances` | `0001`/`0013`/`0024`/`0026` | `id` (uuid) | 出欠。`slot_id` / `number_event_id` / `genre_practice_id` のいずれか1つのみ非NULL (`num_nonnulls = 1`)、`status` (`present`/`absent`/`late`/`leave_early`), `time_value`, `reason` (1〜40字) |

#### 鍵・連絡・告知・通知系（9テーブル）
| テーブル | 導入 | 主キー | 主な役割 |
|---|---|---|---|
| `room_status` | `0001`/`0002` | `(date, room_id)` | 当日の練習場所施錠状態 (`is_unlocked`, `updated_by`, `updated_at` 自動更新トリガ) |
| `room_status_logs` | `0031` | `id` (bigint) | 練習場所の開け閉め履歴（`date`, `room_id`, `is_unlocked`, `user_id` `on delete set null`, `created_at`） |
| `club_key_holders` | `0007` | `id` (uuid) | 部室の鍵の受け渡し履歴（`user_id`, `taken_at`） |
| `board_messages` | `0015` | `id` (uuid) | 鍵掲示板の短文連絡（`scope` `room`/`club_key`, `date`, `user_id`, `body` 300字まで） |
| `circle_events` | `0020` | `id` (uuid) | サークルイベント（複数日・時刻任意・`show_to_ob`・`note`） |
| `deadlines` | `0020` | `id` (uuid) | 締切（`due_date`, `due_time`, `url`, `important`, `note`） |
| `announcements` | `0020` | `id` (uuid) | 3役からの全体告知（`title`, `body`, `include_ob`） |
| `notifications` | `0001`/`0020`/`0028` | `id` (uuid) | アプリ内お知らせ（`number_added`, `schedule_updated`, `schedule_round`, `announcement`, `announcement_id`） |
| `push_subscriptions` | `0008`/`0015`/`0020` | `endpoint` (text) | Web Push 購読端末とカテゴリ別 ON/OFF 6種 |

#### 主なリレーション図
```mermaid
erDiagram
  profiles ||--o{ user_subgenres : has
  profiles ||--o{ user_subgenre_periods : history
  profiles ||--o{ claims : submits
  profiles ||--o{ attendances : records
  profiles ||--o{ number_members : joins
  profiles ||--o{ schedule_answers : answers

  genres ||--o{ slots : "genre_id"
  genres ||--o{ genre_practices : "genre_id"
  rooms ||--o{ reservations : "room_id"
  rooms ||--o{ slots : "room_id"
  rooms ||--o{ room_aliases : "room_id"
  rooms ||--o{ room_status_logs : "room_id"

  import_files ||--o{ reservations : imports
  reservations ||--o{ slots : contains
  slots ||--o{ claims : "open_slot_claims"
  slots ||--o{ attendances : "slot_attendance"

  numbers ||--o{ number_members : has
  numbers ||--o{ number_events : schedules
  number_events ||--o{ attendances : "number_attendance"
  genre_practices ||--o{ attendances : "studio_attendance"

  schedule_rounds ||--o{ schedule_answers : collects
  announcements ||--o{ notifications : creates
```

#### 主要 DB ストアド関数
- `graduate_to_ob(p_user_ids uuid[])` / `make_viewer(p_user_ids uuid[])`（`0029`最新版）: 未来日の `claims`・`attendances`（公式練・スタ練）・`user_subgenres`・今月以降の `schedule_answers` を削除しロールを更新するトランザクション関数。
- `cancel_reservation(p_id uuid)` / `merge_reservations(p_survivor uuid, p_others uuid[], p_end_time time)`（`0023`）: コマ移管/削除と予約枠更新を1トランザクションで実行。
- `replace_draft_slots(p_month date, p_slots jsonb)`（`0027`）: 公開済みコマが無い月の下書きコマを差し替え。
- `save_generation_period(...)` / `delete_generation_period(...)`（`0030`）: 対象期期間の重複分割保存と今日以降の公式練 `target_generations` 再計算・出欠整理・通知。

---

### 1.4 空きコマ申請・練習コマ・割り振りに関わるコードの場所

| 領域 | ファイルパス | 役割 |
|---|---|---|
| **空きコマ申請** | `components/ClaimSheet.tsx` | 申請フォーム（タイムバー表示、10分刻み選択、用途メモ、`claims` insert、排他エラー `23P01` ハンドリング） |
| | `lib/claims.ts` | 空きコマの分割 (`splitOpenSlot`)、申請可能範囲 (`freeRanges`)、刻み生成 (`stepOptions`)、事前検証 (`validateClaim`) |
| | `components/DayGrid.tsx` | タブ①「部屋」ビューでの空き/申請済み描画、詳細モーダル、本人の申請取消 |
| | `app/(app)/(calendar)/CalendarHome.tsx` | 「今日自主練できる部屋」(`FreeRoomsToday`)、カレンダー絞り込み「空き」(`DayContent`)、申請起動 |
| | `app/(app)/(calendar)/page.tsx` | 公開済み `slots` と `claims` の月別並列取得（`selectAll`） |
| | `lib/events.ts` / `lib/ics.ts` | 本人の `claims` を `MyEvent`（`kind: "claim"`）と `.ics` に変換 |
| **練習コマ・割り振り** | `app/(app)/coordinator/CoordinatorClient.tsx` | 折衝4手順（予約→日程調整→割り振り→公開）の統括と月共有 |
| | `app/(app)/coordinator/ImportStep.tsx`, `ImportTimeline.tsx`, `useMonthReservations.ts` | CSV解析、部屋エイリアス解決、重複・結合確認、月別予約枠・コマ取得 |
| | `app/(app)/coordinator/RoundPanel.tsx` | 日程調整の募集開始/締切、`AutoAllocate` ラッパー |
| | `app/(app)/coordinator/SlotStep.tsx`, `DayBoard.tsx`, `SlotGrid.tsx`, `SlotTimeline.tsx`, `PeriodPanel.tsx`, `useSlotPeriods.ts` | コマ割りエディタ本体（日別カード・Excel風表・タイムライン）、基準/例外コマ時刻編集、予約枠取消・結合、`slots.note` は未実装 |
| | `app/(app)/coordinator/PublishStep.tsx`, `app/api/slots/publish/route.ts` | 未割当時間帯の自動 `open` コマ化、公開処理、現役全員へのお知らせ＋Push送信 |
| | `app/(app)/schedule/page.tsx`, `ScheduleClient.tsx` | 部員の回答 UI（`ScheduleAnswerClient`）、条件設定と結果表示 UI（`PlanPanel`, `ResultView`, `DateGrid`, `Scorecard`） |
| | `lib/scheduling/` (`types.ts`, `plan.ts`, `availability.ts`, `candidates.ts`, `fill.ts`, `live.ts`, `metrics.ts`, `rooms.ts`, `round.ts`, `learned.json`) | 候補生成、回答集計、HiGHS WASM 整数計画法ソルバー、結果評価、学習済みデフォルト設定 |
| | `app/api/schedule/` (`rounds/route.ts`, `rounds/[id]/route.ts`, `answers/route.ts`, `input/route.ts`, `plan/route.ts`, `draft/route.ts`) | 日程調整と割り振り案・下書き反映の各 API |
| | `lib/slots.ts`, `lib/slot-grid.ts`, `lib/reservations.ts`, `lib/import.ts`, `lib/csv.ts` | コマ・コマ枠・予約枠の純粋計算ロジック |
| **DBマイグレーション** | `supabase/migrations/0001`, `0002`, `0003`, `0004`, `0011`, `0016`, `0017`, `0023`, `0027`, `0028`, `0029`, `0030` | `reservations`, `slots`, `claims`, `slot_period_*`, `schedule_*`, `generation_periods`, 排他制約・DB関数 |

---

## 2. 機能追加の要件定義（A〜E）

### A. ログイン（パスキー導入・パスワード段階的廃止・3役発行の1回限り再登録リンク）

#### A-0. Supabase Auth Passkeys 現行仕様（公式ドキュメント調査結果）
2026年5月28日ベータ公開・2026年11月23日更新版の Supabase 公式ドキュメントに基づく仕様と制約は以下のとおり。

- **SDK要件と設定**:
  - `@supabase/supabase-js` v2.105.0 以上が必要（本リポジトリの `package.json` は `^2.112.2` のため対応済み。`@supabase/ssr` `^0.12.4` 経由での `experimental.passkey: true` 透過動作は実装時に確認する）。
  - クライアント初期化時に `auth: { experimental: { passkey: true } }` の明示オプトインが必要（Experimental API のためベータ期間中は仕様変更の可能性がある）。
  - Supabase Dashboard の **Authentication → Passkeys** で機能を有効化し、以下を設定する。
    - `Relying Party Display Name`: 認証プロンプトに表示するアプリ名（例: `Final Flash Calendar`）
    - `Relying Party ID` (`RP ID`): スキーム・ポート・パスなしのドメイン名（例: `example.com`）
    - `Relying Party Origins`: 許可する HTTPS オリジン（最大10個。ローカル開発用には `localhost` のみ HTTP 許可）
- **動作仕様**:
  - **Discoverable Credentials（常駐鍵）** を使用するため、`supabase.auth.signInWithPasskey()` 実行時はユーザーID入力不要で、端末側の認証UI（Face ID / Touch ID / Windows Hello / パスワードマネージャ等）からアカウントを選択してログインできる。
  - 登録上限は既定 **1ユーザーあたり最大10個**（超過時 `too_many_passkeys`）。チャレンジ有効期限は既定 **5分**。
  - 管理用 API: 本人用 `supabase.auth.passkey.list() / update() / delete()`、サーバー管理者用 `supabase.auth.admin.passkey.listPasskeys({ userId }) / deletePasskey({ userId, passkeyId })`。

#### A-1. 4つの制約に対する設計要件

1. **「ログイン中のユーザーしかパスキーを登録できない」制約への対応**
   - `auth.registerPasskey()` は、確認済みの既存非匿名ユーザーでログイン済みの状態でのみ実行できる。
   - **新規登録フロー（`/signup`）**:
     1. ユーザーが期・1ジャン・名前・2/3ジャン(任意)・サークル生合言葉を入力して送信（パスワード欄は移行完了後削除、併用中は選択または廃止タイミング次第 `[A-2]`）。
     2. サーバー（`POST /api/auth/signup`）で合言葉照合・`username` 重複確認・`auth.admin.createUser`（ダミーメール、`email_confirm: true`）・`profiles` 等作成を行う。
     3. 同レスポンス生成時に、サーバー上で `auth.admin.generateLink({ type: 'magiclink', email: dummyEmail(username) })` を呼んで `hashed_token` を取得し、SSR クライアントで `supabase.auth.verifyOtp({ type: 'magiclink', token_hash })` を実行して **セッション Cookie を発行した状態** で応答する（メール送信は発生しないためダミーメールのままで動作する）。
     4. 画面側で続けて「この端末にパスキーを登録する」ステップを表示し、`supabase.auth.registerPasskey()` を実行させて完了する（途中でキャンセル・中断した場合は、設定画面から追加登録するか3役に再登録リンク発行を依頼する）。
   - **既存ユーザーの登録フロー**:
     - 併用移行期間中は既存パスワードでログイン後、ホーム上部バナーまたは `/settings` の「パスキー」欄から `registerPasskey()` を実行する。
2. **「パスキーがドメイン（RP ID）に結びつく」制約への対応**
   - Passkey の認証情報は暗号学的に **RP ID（ドメイン）に紐づく**。`dance-finalflash-portal.vercel.app` で部員が登録した後に独自ドメイン（例: `portal.finalflash...`）や別の `.vercel.app` サブドメインへ移すと、**全員分のパスキーが即座に利用不能となり、150人全員が3役から再登録リンクを受け取って登録し直す**必要がある。
   - `.vercel.app` は Public Suffix List 登録ドメインのため `rp_id = "vercel.app"` のような上位指定はできない。そのため Vercel のプレビューデプロイ URL（`*-git-*.vercel.app`）は本番ドメインのサブドメインにならず、プレビュー環境では本番用パスキーが動作しない（開発・検証用には別 Supabase プロジェクトと `localhost` または専用検証ドメインを用いる）。
   - 将来 Capacitor iOS アプリ（`ios/`）でネイティブにパスキーを使う場合は、サイト側での `/.well-known/apple-app-site-association`（AASA）配信と Xcode の `Associated Domains`（`webcredentials:<RP_ID>`）および Apple Developer Program 登録が必要になる。
   - **要件**: パスキーの本番導入・部員への案内開始前に、**恒久ドメインを確定させることを必須前提** とする（未決事項 `[A-1]`）。
3. **共用端末・古い端末・LINE内ブラウザへの扱い**
   - WebAuthn 非対応環境（iOS 16 未満、古い Android、画面ロック・生体認証未設定端末）および部室共用PC等の共用端末ではパスキー登録をさせない。
   - **LINE アプリ内ブラウザ問題**: 部員が LINE で共有された URL や再登録リンクを LINE 内ブラウザで開くと、WebAuthn が動作しない・または Safari/Chrome とセッションやパスキーが共有されない問題が起きる。フロントエンドで `window.PublicKeyCredential` 未対応または `Line/` 等のアプリ内ブラウザ UA を検知した場合、専用案内（「右下のメニュー等から Safari / Chrome で開いてください」）を表示する。
   - どうしても非対応端末しか持たない部員への代替手段を残すか、完全廃止とするかは未決事項 `[A-2]` とする。
4. **メールアドレスがない部員への「3役発行の1回限りログインリンク」の仕組みと受け渡し**
   - **合言葉によるセルフ復旧は禁止**（合言葉の共有・漏洩で他人のアカウントに乗っ取れるため採用しない）。
   - **リンク発行（3役操作）**:
     1. 3役が `/admin` の対象ユーザー欄で「パスキー再登録リンクを発行」を実行（`POST /api/admin/users/[id]/recovery-link`、要確認ダイアログ、`admin_audit_logs` 記録）。
     2. サーバーは CSPRNG（32byte 乱数 `base64url`）のトークンを発行し、**SHA-256 ハッシュのみを DB（`passkey_recovery_links`）に保存**、有効期限付き（例: 24時間。未決事項 `[A-3]`）の1回限り URL（例: `https://<本番ドメイン>/recover?token=<生トークン>`）をレスポンスで1度だけ返す。同一ユーザーに新しいリンクを発行した際は古い未使用リンクを自動無効化する。
   - **受け渡し方法（メールなし前提）**:
     - **推奨① 対面 QR コード表示**: 3役画面に一時的な QR コードを表示し、本人が練習場所等でスマホ標準カメラから読み取って Safari / Chrome で開く（送信経路での誤爆・第三者閲覧・LINE内ブラウザ化をすべて防げる）。
     - **推奨② 個別連絡用コピー**: QR が使えない遠隔時は「リンクをコピー」で **1対1の個人LINE等** に送付する（「グループLINE等、複数人が見られる場所には絶対に貼らないでください」の注意文を画面に固定表示する）。
   - **LINE 等の URL プレビューによる誤消費防止（重要要件）**:
     - LINE やメッセージアプリは URL 送付時にバックグラウンドで `GET` アクセス（OGP プレビュー取得）を行うことがある。**`GET /recover?token=...` だけでトークンを消費・ログインさせてはならない。**
     - `/recover` ページではまずトークンの有効性のみを確認して「{username} としてログインし、パスキーを再登録します」の確認画面を表示し、**本人が「ログインしてパスキーを登録する」ボタンを押した `POST /api/auth/recover` のタイミングでのみ** DB トークンを原子的に消費（`used_at` 更新、IPレート制限付き）し、`generateLink`＋`verifyOtp` でセッションを確立する。
     - ログイン直後は `/settings/passkey`（または登録専用ステップ）へ強制遷移させ、新しいパスキー登録（`registerPasskey()`）を完了させる。

#### A-2. Google ログインの撤去とパスワード廃止の移行手順
- **Google ログインの削除**:
  - `components/GoogleSignInButton.tsx`、`lib/google-signin.ts`、`app/(public)/welcome/page.tsx`、`app/auth/callback/route.ts`、`app/auth/app-callback/route.ts`、`app/api/auth/complete-profile/route.ts` および `login/page.tsx` の Google 分岐を削除し、Google 用環境変数・Supabase Google Provider 設定への依存を解消する。
- **パスワード廃止に向けた移行手順（段階リリース）**:
  - **Phase A-0（事前準備・オーナー作業）**: 恒久ドメイン決定 (`[A-1]`) → Supabase Dashboard で Passkeys 有効化・RP ID 設定 → Vercel 環境変数 `APP_BASE_URL` 確認。
  - **Phase A-1（併用期間開始: パスキー導入＋復旧リンク実装）**:
    - 新規登録 (`/signup`) をパスキー対応化（合言葉認証＋即時セッション＋パスキー登録）。
    - ログイン画面 (`/login`) の最上部に「パスキーでログイン」を配置し、パスワードログインを補助として残す。
    - `/settings` に「パスキー管理（追加登録・一覧・名称変更・削除）」を追加し、未登録ユーザー向けにホーム／起動時の登録促進バナーを表示。
    - `/admin` に各部員の「パスキー登録済み件数表示」と「パスキー再登録リンク発行（QR＋コピー）」を実装。
  - **Phase A-2（移行促進・端末確認）**:
    - 3役が `/admin` で登録率を確認し、全体告知や部活内アナウンスで全員の登録を進める。非対応端末の有無を把握する。
  - **Phase A-3（パスワード廃止）**:
    - 全員の移行（または例外方針 `[A-2]` の確定）後、`/login` のパスワードフォーム、`POST /api/auth/login`、`POST /api/admin/users/[id]/reset-password`、およびサインアップのパスワード欄を削除する。

#### A-3. 画面・データモデルの変更案
- **画面変更**:
  - `/login`: 「パスキーでログイン」主ボタン、復旧リンク案内（「パスキーが使えない場合は3役に再登録リンクの発行を依頼してください」）、アプリ内ブラウザ警告。併用期間中のみ折りたたみ等で「IDとパスワードでログイン」を残す。
  - `/signup`: パスワード入力を廃止（併用期の扱いは `[A-2]`）し、登録情報送信後にステップ2「パスキーを登録」を実行する2段フロー。
  - `/recover`: 1回限りリンク受け入れ確認画面（GETで消費しない）→ ボタン押下でログイン＋パスキー登録誘導。
  - `/settings`: 「パスキー」カード新設（登録済みデバイス一覧・追加・名前編集・削除。最後の1個削除時は警告）。
  - `/admin`: ユーザー一覧に登録済みパスキー数バッジ・登録状況フィルタ・編集パネル内に「パスキー再登録リンクを発行（QRコード表示＋コピー）」および登録済みパスキー失効ボタンを追加。仮パスワード発行ボタンはフェーズ A-3 で削除。
- **データモデル変更案**:
  - 新設テーブル `public.passkey_recovery_links`:
    - `id uuid primary key default gen_random_uuid()`
    - `user_id uuid not null references public.profiles(user_id) on delete cascade`
    - `token_hash text not null unique`（生トークンは保存しない）
    - `created_by uuid references public.profiles(user_id) on delete set null`
    - `expires_at timestamptz not null`
    - `used_at timestamptz`
    - `created_at timestamptz not null default now()`
    - RLS 有効・クライアントアクセス全拒否（`service_role` のみ操作）。
  - パスキー登録有無の管理画面表示用に、サーバー側 API 経由で `auth.admin.passkey.listPasskeys` 等を参照するか、`auth.users` / Passkey メタ取得の負荷（150人分 N+1 回避）を考慮した集計手段を実装設計で採用する。

#### A-4. 受け入れ基準
- Google ログインの UI・ルート・処理がリポジトリに存在しないこと。
- 合言葉だけでアカウント乗っ取りや復旧ができないこと。
- サークル生合言葉による新規登録直後に、ログイン済みセッション上でパスキー登録が完了し、次回以降 `signInWithPasskey()` のみでログインできること。
- 3役が `/admin` から特定部員向けに1回限りの再登録リンクと QR コードを発行でき、`admin_audit_logs` に平文トークンを含まず記録されること。
- URL プレビュー等の `GET /recover` ではリンクが消費されず、本人の明示操作（`POST`）で1回のみログイン・パスキー再登録でき、2回目以降や期限切れは拒否されること。
- `viewer` / `ob` は管理画面アクセス不可であり、一般部員が他人のリンクを発行・消費できないこと。
- アプリ内ブラウザ・非対応環境で分かりやすい案内が表示されること。

#### A-5. リスクと対策
| リスク | 影響 | 対策 |
|---|---|---|
| Supabase Passkeys が **Beta / Experimental** であり API 変更や `@supabase/ssr` との相性問題が起きる可能性 | ログイン・登録の障害 | 先行して検証環境（`localhost` / 検証プロジェクト）で `@supabase/ssr` との動作と iOS Safari / Chrome Android を検証。併用期間（Phase A-1）を設けてからパスワードを廃止する |
| ドメイン確定前のパスキー登録による全滅 | 150人全員がログイン不能・全員再登録 | `[A-1]` で本番恒久ドメインを確定するまでパスキー登録の本番開放を行わない |
| 再登録リンクのグループチャット誤貼り付け・OGP先読み消費 | 不正ログインまたはリンク無効化 | GET 無消費設計＋確認画面で対象 `username` を表示＋管理画面・案内文に「個人宛てのみ」明記・対面 QR 推奨 |
| 端末買い替え・紛失や生体認証トラブル | 本人がログインできない | 複数端末・クラウド同期パスキー（iCloudキーチェーン / Googleパスワードマネージャ）の登録推奨＋3役の再登録リンク復旧運用 |

---

### B. 空きコマの利用申請

#### B-1. 要件
1. **用途の限定（個人占有の廃止）**:
   - 空きコマ申請（`claims`）の用途は **「ジャンル練（スタ練）」** または **「ナンバー練」** の2種類のみとし、選択を必須とする。
   - 「個人練」「自主練」等の個人による場所占有の申請および自由入力のみの仕様は廃止する。
   - ジャンル練の場合は対象ジャンル（9ジャンル）、ナンバー練の場合は対象ナンバーを指定する。
2. **申請時点での重複防止＋DB同時送信の確実な排他**:
   - UI 上では既に申請済み・公式練・使用不可の時間帯を選択肢に出さず、申請時点で重複を弾く。
   - 複数人が同じ場所・同じ時間帯に同時に送信した場合でも、**PostgreSQL の GiST 排他制約** により後着リクエストを確実に拒否し、「その時間帯は先に申請が入りました。最新の状態を読み込みます。」と表示して最新状態を再取得する。
   - **現行 DB 設計の盲点解消**: 現行 `claims` の排他制約は `slot_id` 単位、`slots` の排他制約は `reservation_id` 単位であるため、万一同日・同部屋に重なる複数予約枠が存在すると別 `slot_id` 経由で同場所・同時間帯の重複申請が通る余地がある。これを防ぐため、**`claims` の排他制約を `(date, room_id, timerange(start_time, end_time))` 単位に強化** し、`slots` 側も同一 `(date, room_id)` の時間帯重複を DB で禁止する。
3. **他の部員のカレンダーへの表示**:
   - 申請された空きコマ利用（どのジャンル練／どのナンバー練が、いつ、どの部屋を使うか）を、申請者本人だけでなく **ほかの現役部員のカレンダーでも確認できる** ようにする。
   - 具体的な他部員表示の見え方（既定表示か「表示」フィルタか、およびナンバー名の公開可否）は未決事項 `[B-2]` `[B-3]` にて確定する。

#### B-2. 画面の変更案
- **`components/ClaimSheet.tsx`**:
  - 用途入力を現行の任意自由テキスト（プレースホルダー「個人練」）から、**必須の切り替え選択（`Segmented`: `ジャンル練` / `ナンバー練`）** に変更。
  - `ジャンル練` 選択時: ジャンル選択欄（対象範囲は `[B-1]` で決定）。
  - `ナンバー練` 選択時: ナンバー選択欄（選択方式は `[B-2]` で決定）。
  - 時刻選択（10分刻み・既存申請との重複除外）＋任意メモ欄（必要な場合）→ 確認画面に「種別（ジャンル練/ナンバー練）・対象名・申請者・場所・日時」を明示して確定。
- **ホーム画面（`CalendarHome.tsx`・`DayGrid.tsx`・`DayTimeline.tsx`）**:
  - セクション名・見出し・ヘルプ文言から「自主練」「個人練」を廃止し、「今日申請できる空き部屋」「空きコマ申請」等へ統一（`HelpButton.tsx`, `Tour.tsx`, `PublishStep.tsx` の確認文言含む）。
  - **部屋ビュー (`DayGrid`)**: 申請済みブロックのラベルを申請者 `username` のみから **「用途ラベル（例: `BREAK ジャンル練` / `{ナンバー名}`）」**（ジャンル色またはナンバー色で色分け）にし、タップ時の詳細で申請者・メモを確認できるようにする。
  - **一覧・時間・週帯・月表示 (`CalendarHome` / `DayTimeline`)**: 現行では自分の `claims` しか出ておらず他人の申請が一切見えなかった点を改修し、他部員（現役）のカレンダーでも確認できるようにする（出し分け条件と出欠連携は `[B-3]` による）。
  - **購読 `.ics` (`lib/ics.ts`)**: `SUMMARY` を現行の `空き使用({purpose or '個人練'})` から `「{GENRE} ジャンル練(空きコマ)」` / `「{ナンバー名} (空きコマ)」` 等に変更。

#### B-3. データモデルの変更案
- **`public.claims` テーブルの変更（新規マイグレーション）**:
  - `date date not null` と `room_id smallint not null references public.rooms(id)` を追加し、`BEFORE INSERT OR UPDATE` トリガで親 `slots` の `date`, `room_id` を強制コピーする（クライアント送信値に依存しない）。
  - `usage_type text not null check (usage_type in ('genre', 'number'))` を追加。
  - `genre_id smallint references public.genres(id)` を追加。
  - `number_id uuid references public.numbers(id) on delete set null` と `number_name_snapshot text`（最大60文字等）を追加（ナンバーが将来削除されても要件 E の利用履歴を残すため、`ON DELETE SET NULL` ＋名称スナップショット保持とする）。
  - 用途整合性 CHECK 制約:
    - `usage_type = 'genre'` のとき `genre_id IS NOT NULL` かつ `number_id IS NULL`
    - `usage_type = 'number'` のとき `genre_id IS NULL` かつ `number_name_snapshot IS NOT NULL`（登録済みナンバー選択必須とする場合は `number_id IS NOT NULL` も追加）
  - **部屋×日時の排他制約（最重要）**:
    - 既存 `claims_slot_id_timerange_excl` を置き換えるか併用し、**`EXCLUDE USING gist (date WITH =, room_id WITH =, public.timerange(start_time, end_time) WITH &&)`** を追加して物理的に同一部屋・同一時間帯の重複を禁止する。
  - RLS `ins_claims`: `slots.published = true`・`status = 'open'`・時間内収容・`user_id = auth.uid()`・現役チェックに加え、未決事項 `[B-1]` に応じた資格チェック（自分のジャンルか、所属/主催ナンバーか）を追加する。
  - `slots` 側にも同一 `(date, room_id)` の時間重複を防ぐ `EXCLUDE USING gist (date WITH =, room_id WITH =, public.timerange(start_time, end_time) WITH &&)` を追加検討する（既存データに重複がないか確認の上）。

#### B-4. 受け入れ基準
- 個人練・自由占有の申請が UI・API/DB 制約の両面から行えないこと。
- ジャンル練（ジャンル指定）またはナンバー練（ナンバー名指定）のいずれかを選ばないと申請できないこと。
- すでに埋まっている時間帯を UI 上で選択できず、さらに2ブラウザから同部屋・重複時間帯へ同時に申請を送った場合、1件のみ成功しもう1件はエラーメッセージが表示されて最新データに更新されること。
- 申請されたジャンル練・ナンバー練が、他の現役部員のカレンダーに表示され、どの団体がいつどこを使うか分かること。
- 既存コード・文言（「自主練」「個人練」）が仕様どおり置き換わっていること。

#### B-5. リスクと対策
| リスク | 影響 | 対策 |
|---|---|---|
| 既存の `claims` テーブルに「個人練」等のレガシー行が残っている状態で新 NOT NULL / CHECK 制約・排他制約を入れるとマイグレーションが失敗する | 本番DB適用エラー | 未決事項 `[B-4]` で既存データの扱い（過去分を別枠移行・変換、未来分の扱い）を決定した上でマイグレーションを作成・検証する |
| ナンバー秘匿ルール（`SPEC.md` §6.3: 非メンバーにナンバー名も存在も見せない）との衝突 | 他部員カレンダー・施設利用履歴にナンバー名を出す際の方針矛盾 | `[B-2]` でナンバー名の公開範囲ルールを事前に合意する |
| 既存 DB 上の `slots` に万一 `(date, room_id)` で重複する無効/重複データがあると新排他制約がエラーになる | マイグレーション失敗 | 事前調査用 SQL（付録A）で本番の重複有無を確認してから制約を追加する |

---

### C. 小さな追加（遅刻・欠席の「理由」欄、練習コマの「メモ」欄）

#### C-1. 遅刻・欠席の連絡に「理由」欄を追加
- **要件・現状**:
  - `0024_studio_subgenres_and_attendance_reason.sql` と `components/AttendanceSheet.tsx`・`app/(app)/numbers/[id]/AttendanceTable.tsx` により、**欠席・遅刻・早退のいずれでも任意で理由（最大40文字、定型チップ「授業」「バイト」「体調不良」「就活」「用事」＋自由入力）を登録でき、参加者一覧やナンバー出欠表に理由が表示される実装が既にリポジトリにある**。
  - ただし `hasSchemaV2()`（`0028` 有無）が `false` の DB 環境では画面側で自動的に隠されている。
  - 本番環境で使えるようにするには `0020`〜`0029`（特に `0024`）の DB 適用が必要。文字数制限や必須/任意・定型文・`present`（出席）以外の扱いについて変更希望がある場合は `[C-1]` で確認する。
- **受け入れ基準**:
  - 公式練・スタ練・ナンバー練のいずれでも、欠席・遅刻・早退登録時に理由を入力でき、参加者一覧・ナンバー出欠表に反映されること。
  - 理由が空のままでも登録でき、40文字超過時はバリデーションで止まること。
  - 閲覧のみ（`viewer`）・非参加者・OB（公式練/スタ練）には書き込み欄が出ず、RLS でも拒否されること。

#### C-2. 練習コマに「メモ」欄を追加
- **要件**:
  - 折衝担当が練習コマ（`slots`）作成・編集時に「メモ」（例: `200文字以内`、任意）を入力・編集でき、部員側でそのメモを確認できるようにする。
  - **現行との変更点（重要）**: これまで `slots.note` カラム自体は `0001_init.sql` に存在するものの、**折衝画面（`SlotStep.tsx` / `DayBoard.tsx` / `SlotGrid.tsx`）にメモ入力UIがなく、さらに部員側カレンダー（`lib/events.ts`・`AttendanceSheet.tsx`・`lib/ics.ts`）では「公式練の `note` は折衝の作業用」として意図的に表示・配信対象から除外されていた**。今回の追加は、この `slots.note` を **部員向けの共有メモ**（例: 持ち物、シューズ注意、入館方法、集合指示など）として正式に解放する位置づけとなる。
- **画面の変更案**:
  - **折衝画面 (`/coordinator`)**:
    - `DayBoard.tsx` のコマ編集モーダルおよび `SlotStep.tsx` の `SlotEditor` に「メモ(任意)」入力欄を追加（既存のセル一覧にもメモありアイコン表示を検討）。
    - コマの複製・移動・自動割り振り案の下書き上書き（`replace_draft_slots`）時に既存下書きにメモがある場合は確認警告を出す。
  - **部員画面（`/`・`AttendanceSheet`・`DayGrid`・`DayTimeline`・`.ics`）**:
    - `lib/events.ts` の `getGenrePracticeEvents()` で `slots.note` を取得し、`MyEvent.note` に設定する。
    - 複数部屋の公式練を1件にまとめる場合（`mergeSameTimeGenreEvents()`）、各コマの非空メモを重複除去して改行連結する。
    - `CalendarHome.tsx` の一覧サブタイトルや `AttendanceSheet.tsx` 上部のメモ表示欄（既にスタ練・ナンバー練で実装済みの共通枠）に表示する。`DayGrid` 詳細モーダルでは既に `drawable.slot.note` を表示しているためそのまま活かす。
    - `lib/ics.ts` で公式練も `event.note` があれば `DESCRIPTION` に出力する。
- **データモデルの変更案**:
  - `public.slots.note` 列をそのまま活用し、過大な長文入力を防ぐ CHECK 制約（例: `check (note is null or char_length(note) <= 200)`）をマイグレーションで追加する。
- **受け入れ基準**:
  - 折衝担当・3役がコマ作成・編集・表からの編集でメモを保存・更新・削除できること。
  - 公開された公式練のメモが、部員のホームカレンダー・出欠管理窓・部屋別詳細モーダル・購読 `.ics` の説明欄に表示されること。
  - 同一時間・複数部屋の公式練がまとめられてもメモが欠落しないこと。
  - 折衝・3役以外の部員が `slots.note` を書き換えられないこと（既存 RLS `mod_slots` で担保）。
- **リスクと対策**:
  - 既に過去の `slots.note` に折衝内部向けのメモが入っている場合、そのまま公開されると意図せず部員に見えてしまう → 既存 `slots.note` の有無を事前確認し、必要であれば表示対象日を制御するか内容を整理する。

---

### D. 割り振り自動化を分かりやすくする（目標: 2027年1月20日ごろ）

#### D-1. 要件
1. **主な利用者（折衝担当）にとって全体の流れが画面上で一目で分かること**:
   - 以下の6段階を、`/coordinator` 画面の上部で現在地・各段階の完了状況（件数・締切・状態）とともに一目で把握できるようにする。
     `① 予約した場所の入力 → ② みんなへの公開(希望募集) → ③ 希望の集計 → ④ 自動割り振り → ⑤ 結果の確認・手直し → ⑥ 実際の予定への反映`
   - 現行の「公開」（②の日程調整の募集公開 と ⑥の確定予定のカレンダー公開）がどちらも「公開」と混同されやすいため、ボタン名・状態ラベル・確認文言を明確に区別する。
   - 日程調整を実施しない月でも、②③をスキップして④へ進める導線は維持する。
2. **割り振りルールを画面とドキュメントで示すこと**:
   - 画面を説明文で埋めない原則（`AGENTS.md`）に反しないよう、通常画面の見た目はシンプルに保ちつつ、割り振りパネル内に **「? ルールを見る」シート** を設け、あわせて `docs/` に折衝担当向けマニュアルの元となるルール解説ドキュメントを作成する。
   - **現行アルゴリズム（`lib/scheduling/plan.ts`）が実際に使っているルールの明文化**:
     - **基本方針**: 希望回答（`○` / `△` / `×`）から、全体の参加見込み人数が最も多くなる組み合わせを選ぶ。
     - **決まり1（コマ数の均等配分）**: 全9ジャンルに原則同じ数（または +1 コマ以内）を配る。
     - **決まり2（1日の上限と連続時間）**: 同じジャンルは1日に最大Nコマ（既定2コマ）まで。同日に2コマ以上入る場合は必ず時間が連続する枠に入れる（間が30分以内）。
     - **決まり3（同じ部屋を優先・部屋の広さ）**: 連続するコマはできるだけ同じ部屋にまとめる。広い部屋は参加人数が多いジャンルに回りやすくするが、**全ジャンルに月K回以上（既定1回）は広い部屋** を確保する。
     - **決まり4（1ジャンと2/3ジャンの重なり回避）**: 同じ時間帯に1ジャンと2/3ジャンの練習を重ねると、両方取っている人が1ジャン側へ流れるため、その分を減点して重なりを避ける。
     - **決まり5（欠席の偏り防止）**: 特定の曜日しか来られない人が毎回出られない案にならないよう、個人の参加率が極端に低いケースを減点する。
     - **決まり6（人数の基準警告）**: 設定人数未満のコマは自動除外はせず、赤い枠で警告表示して手直しの判断材料にする。
3. **「なぜそうなったか」を折衝担当が部員に説明できる表示**:
   - 自動割り振り実行後、結果画面で **ジャンル別の一覧比較**（所属人数・割当コマ数・平均参加人数・広い部屋回数・重複影響）に加え、**各コマをタップすると詳細理由（「なぜこのコマにこのジャンルが入ったか」）を確認できるUI** を追加する。
   - 表示内容例:
     - この時間帯における **全9ジャンルの参加可能人数ランキング**（`○` 人数、`△` 人数、1ジャン内訳、重なり控除人数、計算スコア）。
     - 選ばれたジャンル・外れたジャンルに **効いたルール／制約タグ**（例: 「広い部屋を月1回以上確保するため優先」「前のコマと同ジャンル連続のため同室に配置」「同時間帯の他室に割当済みのため選択不可」「1日の上限2コマに到達」）。
     - 人数だけでは選ばれなかった理由（例:「HIPHOP は20人出られるが、同時間帯別室に既に入っている／1日上限に達したため、次に多い LOCK(15人) を配置」）を折衝担当がそのまま口頭・LINEで説明できる情報粒度にする。

#### D-2. 画面・データモデルの変更案
- **データモデル変更**: **なし**（DB テーブル変更なしで実現可能。`2027年1月20日ごろ` の目標に間に合わせやすくなる）。※`0028`（日程調整DB）が本番未適用の場合のみ、既存マイグレーション適用が前提となる。
- **計算ロジックの拡張 (`lib/scheduling/types.ts`, `lib/scheduling/plan.ts`)**:
  - `PlanResult` にコマごとの「他ジャンル比較データ（時間帯別の各ジャンル `ok`/`maybe`/重なり損失/制約理由）」を付加する `explain` フィールド（または計算後サマリ関数）を追加。計算時間への影響はほぼゼロ（ソルバー解決後の集計処理のみ）。
- **画面の変更案 (`app/(app)/coordinator/*`, `app/(app)/schedule/ScheduleClient.tsx`)**:
  - `CoordinatorClient.tsx`: 上部ステップナビを6段階の進行フローとして表現し、各段階の現在値と次アクションを明確化（内部の画面構成・`DayBoard` の使いやすさは維持）。
  - `ScheduleClient.tsx` (`PlanPanel`, `ResultView`, `DateGrid`): 割り振りルール確認シート（`?` ボタン）、設定画面のデフォルト値や選択肢の平易化、結果コマタップ時の「割り振り理由モーダル」を追加。
  - `docs/scheduling-rules.md`（仮）: 運用マニュアル執筆のベースとなるルール解説書を作成。

#### D-3. 受け入れ基準
- 折衝画面を開いて、予約入力 → 希望募集公開 → 希望集計 → 自動割り振り → 結果確認・手直し → カレンダー反映の6段階のどこにいるか・次に何を押せばよいかが一目で分かること。
- 割り振り画面内およびドキュメントで、計算ルールと詳細設定の意味が専門用語なしで読めること。
- 自動割り振り結果の任意のコマを押すと、その時間帯の全ジャンル比較人数と制約理由が表示され、なぜそのジャンルに決まったか説明できること。
- ソルバーの計算時間が既存の Vercel タイムアウト制約内（`maxDuration = 60`、実測数秒〜十数秒）に収まること。
- 2027年1月20日ごろの運用開始に間に合うスケジュール（PR 2〜3 として最優先分割）で完了できること。

#### D-4. リスクと対策
| リスク | 影響 | 対策 |
|---|---|---|
| 整数計画法（全体最適化）のため、「1つの決定だけ」を単一数式で説明するのが難しい | 「直感的に一番多いジャンル」と異なる理由が分かりにくい | 全ジャンルのその時間帯の出られる人数表＋「同時間帯他室」「1日上限」「広い部屋保証」「連続性」「重なり控除」の該当フラグを明示し、対比で納得できるようにする |
| 本番 DB に `0028`（日程調整）が未適用だった場合、本番で希望募集が使えない | 目標日（1/20）までに自動化フローが本番で使えない | 付録AのSQLで本番DB状態を即確認し、未適用なら 1月上旬までに `0020`〜`0031` を適用する計画を立てる |

---

### E. 施設利用履歴（提案）

#### E-1. 要件と提案
- **目的**: 大学や市民センター（フレスコ等）でサークルが確保した練習施設について、「どのジャンル／どのナンバーが」「いつ」「どの場所を」使ったかを後から振り返り・確認できるようにする（部員・団体間の不公平感の確認や、施設利用実績の把握・代替わり引き継ぎに活用）。
- **対象範囲（提案）**:
  - **対象とする施設**: サークル予約枠（`reservations` → `rooms`）に基づく利用、すなわち **公開済み公式練 (`slots` where `published = true` and `status = 'genre'`)** と **空きコマ利用申請 (`claims`)**。
  - 外部レンタルスタジオで行われる通常のスタ練（`genre_practices`）およびナンバー練（`number_events`）は自由記述場所でありサークル予約施設と別枠のため、初期要件では対象外とする（含めるべきかは未決事項 `[E-1]`）。
- **記録すべき項目**:
  1. 利用日・曜日・時間帯（開始〜終了・利用分数）
  2. 建物（`rooms.section`）・部屋名（`rooms.name`）
  3. 利用区分（`公式練` / `空き申請(ジャンル練)` / `空き申請(ナンバー練)`）
  4. 利用団体名（ジャンルコード または ナンバー名）
  5. 申請者・登録者（空き申請の場合は `claims.user_id` のユーザー名、公式練は該当なしまたは公開枠）
  6. メモ（あれば）

#### E-2. 画面の変更案（新規画面 `/history` の提案）
- **配置と遷移**:
  - 新画面 `/history` を追加。閲覧範囲が「折衝・3役のみ」か「現役全員」か（未決事項 `[E-1]`）に応じて、`StaffNav`（「折衝 / イベント / 管理者 / 利用履歴」）または設定／ホーム入口から遷移できるようにする。
- **画面構成**:
  1. **絞り込みバー**: 期間（月切り替え または 開始日〜終了日）、建物・部屋、種別（すべて / 公式練 / 空き申請）、ジャンル／ナンバー検索。
  2. **集計サマリカード**: 選択期間内の **ジャンル別・ナンバー別の利用コマ数・合計時間（時間・分）**、および **部屋別の利用時間・空き未利用時間（稼働率）** の一覧。
  3. **利用履歴リスト**: 日付新しい順（または古い順）で、日時・部屋・種別チップ・利用団体名・時間・申請者・メモを一覧表示。
  4. **CSV ダウンロード（提案）**: 折衝・3役がスプレッドシート等で年間集計できるよう、絞り込み結果を UTF-8 BOM 付き CSV で出力するボタンを用意する。

#### E-3. データモデルの変更案
- 履歴専用の別テーブルに二重書き込みすると、コマ変更や申請取消・予約取消時に不整合が起きるリスクが高い。
- そのため、**既存の `slots` と `claims`（要件 B 適用後）を統合する読み取り専用 SQL ビュー `public.facility_usage_history`（または RPC 関数）** として定義する案を推奨する。
  - `slots` 側: `published = true and status = 'genre'` の行を抽出（利用区分=`official`、対象=`genres.code`、メモ=`slots.note`）。
  - `claims` 側: 親 `slots.published = true` の行を抽出（利用区分=`claim_genre` または `claim_number`、対象=`genres.code` または `coalesce(numbers.name, claims.number_name_snapshot)`、申請者=`profiles.username`、メモ=`claims.note`）。
- **過去の整合性保護**:
  - 要件 B で `claims.number_id` に `ON DELETE SET NULL`＋`number_name_snapshot` を持たせることで、ナンバーが後から削除されても過去の施設利用履歴からナンバー名が消えない。
  - OB 化・閲覧のみ移行時も過去の `claims` は削除しない既存仕様（`graduate_to_ob` は `s.date >= v_today` のみ削除）を維持するため、過去の利用実績がそのまま履歴に残る。
- **RLS ポリシー**:
  - 未決事項 `[E-1]` で決定する閲覧範囲に従い、ビュー（`security_invoker = true`）または RPC 側で `ob` 除外・ロール制御を行う。

#### E-4. 受け入れ基準
- 指定した月・期間・部屋・ジャンル／ナンバーで過去の利用履歴を検索でき、1件ごとの日時・場所・団体・時間が正しく表示されること。
- 公式練と空きコマ申請（ジャンル練・ナンバー練）が区別して集計され、利用時間の合計が正しく算出されること。
- コマや空き申請が取り消された場合（未実施分）は履歴からも除外され、過去の実施済み履歴は利用者の OB 化やナンバー削除後も消えないこと。
- 権限のないユーザー（OB や、管理者限定とした場合の一般部員）が API・DB 直接アクセスで履歴や他人のナンバー名を取得できないこと。

#### E-5. リスクと対策
| リスク | 影響 | 対策 |
|---|---|---|
| 行数増加による一覧取得の遅延（150人・月数百件×複数年） | 画面表示が遅くなる、1000行上限で欠ける | デフォルトを「月単位」表示にし、Supabase の `selectAll` ページングと `(date)` インデックスで高速取得する |
| 過去の公式練の「予約したまま使われなかった空き時間」が分からなくなる懸念 | 施設稼働率が見えない | 集計サマリに `slots`（`open` 残時間・`unavailable`）も含めた比較指標を表示可能にしておく |

---

## 3. 未決事項（判断が必要な項目一覧）

以下は開発側の推測で決めず、サークル運用に合わせてオーナー（あなた・3役・折衝担当）に決めていただく必要がある項目である。

| ID | 対象 | 決める必要があること | 選択肢・判断のポイント |
|---|---|---|---|
| **`[A-1]`** | ログイン | **本番ドメイン（WebAuthn の RP ID）の確定** | パスキーはドメインに紐づくため、後からURLを変えると全員再登録になる。<br>① 現在の `dance-finalflash-portal.vercel.app` でいくか<br>② サークル共用 Vercel 移行（`docs/ops/hosting-migration.md`）や独自ドメイン取得をパスキー導入前に済ませるか<br>③ Capacitor iOS アプリ（`ios/`）でパスキーを使うか（AASA・Apple Developer Program 年額要） |
| **`[A-2]`** | ログイン | **パスワードの最終扱いと、非対応・共用端末の扱い** | ① パスキー移行完了後、パスワードログインを**完全廃止**する（非対応端末の部員が出た場合はどうするか：機種制約・都度3役リンク等）<br>② 原則パスキーにしつつ、3役が許可した例外ユーザーだけパスワードを残す<br>③ 併用期間をどれくらい取るか（例: 新歓後・代替わりまで等） |
| **`[A-3]`** | ログイン | **再登録リンクの有効期限と既存パスキー失効ルール** | ① 有効期限（例: 1時間 / 24時間 / 72時間）<br>② リンク発行時（または再登録完了時）に、紛失対策として「登録済みの古いパスキーをすべて削除する」か「残す（別端末と併用可）」か |
| **`[B-1]`** | 空きコマ | **空きコマ申請の申請資格** | ① **ジャンル練**: 誰でも全ジャンル申請可か、自分の所属ジャンル（1〜3ジャン）のみか、ジャンル幹部/特定役職のみか<br>② **ナンバー練**: そのナンバーの主催（`owner`）のみか、所属メンバーなら誰でも申請可か |
| **`[B-2]`** | 空きコマ | **ナンバー名の指定方法と公開範囲** | ① `numbers` テーブルから**選択必須**にするか、システム未登録のナンバーのために自由入力も認めるか<br>② これまで「メンバー外に非公開」だったナンバー名を、空きコマ利用のカレンダーや利用履歴では**現役部員全員に見せてよいか**（見せない場合は「ナンバー練(非公開)」表記にする等） |
| **`[B-3]`** | 空きコマ | **申請した練習の他部員カレンダー表示・出欠・`ics` 連動** | ① 他ジャンルの部員や非メンバーの「一覧」「時間」ビューにも**最初から表示**するか、「表示」フィルタでONにした時だけ出すか（「部屋」ビューは常に表示）<br>② 空きコマで申請されたジャンル練・ナンバー練を、該当ジャンル/ナンバーメンバー全員の**「自分の予定」・購読 `.ics`・出欠管理（欠席/遅刻入力）**に自動反映するか（表示だけにするか） |
| **`[B-4]`** | 空きコマ | **既存の空きコマ申請データの扱い** | 本番 DB に既に存在する `claims`（`purpose` が自由記述や NULL の行）をどう扱うか：<br>① 過去分は「旧申請(個人練等)」として履歴/表示用にのみ残し、新規だけ2種必須にする（未来に既存個人練があれば手動確認）<br>② 一律変換・削除方針を決める |
| **`[C-1]`** | 小さな追加 | **コマ「メモ」の編集権・上限、および出欠「理由」の確認** | ① コマ（`slots`）のメモを書けるのは**折衝・3役のみ**でよいか（ジャンル幹部等も書きたいか）、文字数上限は**200文字**でよいか、購読 `.ics` にも出してよいか<br>② 既存の出欠「理由」（`0024`: 任意・40文字・定型チップ5種）はこのまま変更なしでよいか |
| **`[E-1]`** | 利用履歴 | **施設利用履歴の閲覧範囲・対象施設・CSV出力** | ① 閲覧できるのは**折衝・3役のみ**か、**現役部員全員**か（全員に見せる場合、申請者名 `username` を出すか団体名だけにするか）<br>② 対象はサークル確保施設（`slots` + `claims`）のみでよいか、外部スタジオ（`genre_practices` / `number_events`）も別枠で含めるか<br>③ 集計・CSV ダウンロード機能は初期実装に含めるか |
| **`[共通-1]`** | DB状況 | **本番 Supabase のマイグレーション適用状況の確認** | 現在本番 DB が `0019` のままか、`0020`〜`0031` の一部/全部が適用済みかを確認（付録Aの読み取り専用SQLを実行して結果を共有いただきたい） |

---

## 4. 実装 PR の分割計画（順番と範囲）

変更の影響範囲とリスクを最小化するため、1PR＝1機能の単位で `develop` 宛ての小さな PR に分割する。  
**目標時期が「2027年1月20日ごろ」である D（割り振り自動化の分かりやすさ）と、DB前提となる C-1/D の確認を最優先（PR 1〜3）に配置し、破壊的変更を含む B・E・A をその後に配置する。**

| 順 | PR | 対象 | 主な変更内容とファイル範囲 | DB変更 | 前提・依存 | 時期目安 |
|---|---|---|---|---|---|---|
| **事前** | *(作業手順)* | 現状DB同期 | 本番DBが `0020`〜`0031` 未適用の場合、オーナーが順次マイグレーションを適用（`C-1` 出欠理由・`D` 日程調整DBが本番で有効になる） | 既存 `0020`〜`0031` 適用 | `[共通-1]` 確認 | 承認直後〜1月上旬 |
| **PR 1** | `feat/slot-memo-and-attendance-reason` | **C** | `slots.note` 長さ制約・折衝コマ編集UIへのメモ入力欄追加・部員側（`events.ts`, `AttendanceSheet`, `ics.ts`）でのコマメモ表示。必要に応じ出欠理由（C-1）の文言/選択肢微調整 | 軽微（`slots.note` CHECK追加） | `[C-1]` 確定 | 1月上旬 |
| **PR 2** | `feat/coordinator-flow-and-rules` | **D-1** | 折衝画面 `/coordinator` に6ステップ進行ガイド・公開種類の明確化・割り振りルール解説 `?` シート＋`docs/scheduling-rules.md` 追加 | なし | `[共通-1]`（`0028`適用） | 〜1月中旬 |
| **PR 3** | `feat/scheduling-explainability` | **D-2** | `lib/scheduling/plan.ts` 拡張と `ScheduleClient.tsx` 改修：各コマタップ時の「なぜこのジャンルか」比較・制約理由表示、ジャンル比較強化 | なし | PR 2 | **〜2027/1/20** |
| **PR 4** | `feat/claims-schema-and-form` | **B-1** | `claims` スキーマ刷新（`usage_type` `genre`/`number` 必須化・個人占有廃止・`(date, room_id, timerange)` 排他制約・`slots` 重複禁止）＋ `ClaimSheet.tsx` 改修・`lib/claims.ts` 更新 | **あり**（`claims` / `slots` マイグレーション＋既存データ移行） | `[B-1]` `[B-2]` `[B-4]` 確定 | 1月下旬〜2月 |
| **PR 5** | `feat/claims-calendar-visibility` | **B-2** | 申請したジャンル練・ナンバー練の他部員カレンダー（一覧・時間・部屋・週/月）表示、必要に応じた予定/`.ics`/出欠連動、個人練文言の整理 | 連動時は `attendances` RLS 等調整あり | PR 4・`[B-3]` 確定 | 2月 |
| **PR 6** | `feat/facility-usage-history` | **E** | `facility_usage_history` ビュー/RPC 追加、`/history` 画面（検索・フィルタ・集計サマリ・CSV出力）、ナビ導線追加 | **あり**（VIEW/RPC＋RLS） | PR 4・`[E-1]` 確定 | 2月〜 |
| **PR 7** | `feat/passkey-auth` | **A-1** | Googleログイン関連コード撤去、Supabase Passkeys 有効化、`/signup` パスキー登録フロー、`/login` パスキー主導線（パスワード併用）、`/settings` パスキー管理、`/admin` 登録状況可視化 | なし（Dashboard設定のみ。`@supabase/ssr` 検証） | `[A-1]` ドメイン確定 | ドメイン確定後 |
| **PR 8** | `feat/passkey-recovery-links` | **A-2** | `passkey_recovery_links` テーブル・`/admin` からの1回限り再登録リンク＆QRコード発行API/UI・`/recover`（GET無消費・POST消費＋再登録誘導）・監査ログ | **あり**（`passkey_recovery_links` 新設） | PR 7・`[A-3]` 確定 | PR 7後 |
| **PR 9** | `chore/remove-password-login` | **A-3** | 全員移行完了後のパスワードログインUI・`api/auth/login`・仮パスワード発行機能の廃止（例外方針が選ばれた場合は対象者限定化） | なし | PR 8・移行完了・`[A-2]` | 全員移行後 |

> [!NOTE]
> DB変更を伴う PR（PR 1, 4, 5, 6, 8）の本番反映は、**① オーナーが本番 Supabase へマイグレーション適用 → ② Vercel 本番デプロイ（`develop → main` マージ）** の順序を厳守する（`SPEC.md` §2.2 / §13.5）。

---

## 付録A: 本番環境の事前確認用 SQL（読み取り専用）

オーナーにて Supabase SQL Editor から以下（データの変更を一切行わない `SELECT` 文）を実行いただくと、現在本番 DB にどのマイグレーションまで適用済みか、および移行制約に影響する既存データ有無を確認できる。

```sql
-- 1. 0020〜0031 の主なテーブル・列・関数が存在するか確認
select
  to_regclass('public.circle_events')         is not null as has_0020_events,
  to_regclass('public.rate_limits')           is not null as has_0021_rate_limits,
  to_regclass('public.user_subgenre_periods') is not null as has_0022_subgenre_periods,
  to_regprocedure('public.cancel_reservation(uuid)') is not null as has_0023_rpc,
  exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'attendances' and column_name = 'reason'
  ) as has_0024_reason,
  to_regprocedure('public.replace_draft_slots(date,jsonb)') is not null as has_0027_draft_rpc,
  to_regclass('public.schedule_rounds')       is not null as has_0028_schedule_rounds,
  to_regclass('public.generation_periods')    is not null as has_0030_gen_periods,
  to_regclass('public.room_status_logs')      is not null as has_0031_room_logs;

-- 2. 既存の空き申請 (claims) の件数・未来分件数を確認（要件 B-4 の判断材料）
select
  count(*) as total_claims,
  count(*) filter (where s.date >= (now() at time zone 'Asia/Tokyo')::date) as future_claims
from public.claims c
join public.slots s on s.id = c.slot_id;

-- 3. 既存の slots で同日・同部屋に時間帯が重複している行がないか確認（要件 B 制約強化の事前チェック）
select a.date, a.room_id, a.id as slot_a, b.id as slot_b,
       a.start_time as a_start, a.end_time as a_end,
       b.start_time as b_start, b.end_time as b_end
from public.slots a
join public.slots b
  on a.id < b.id
 and a.date = b.date
 and a.room_id = b.room_id
 and public.timerange(a.start_time, a.end_time) && public.timerange(b.start_time, b.end_time);
```

## 付録B: パスキー導入時に必要な Supabase Dashboard 手動設定（実装PR 7時点）

本番プロジェクトを直接変更する作業は開発エージェント側では行わず、PR 7 実装時に以下の設定手順をオーナーへ渡して実施いただく。

1. **Authentication → Providers → Google**: 無効化（OAuth 設定の削除）。
2. **Authentication → Sign In / Up**: `"Allow new users to sign up"` OFF、`"Confirm email"` OFF を維持（`/api/auth/signup` が service role で作成するため）。
3. **Authentication → Passkeys**:
   - `Enable Passkey authentication` を ON。
   - `Relying Party Display Name`: アプリ表示名（例: `Final Flash Calendar`）。
   - `Relying Party ID`: 未決事項 `[A-1]` で確定した恒久ドメイン（例: `dance-finalflash-portal.vercel.app` 等、スキームやパスなし）。
   - `Relying Party Origins`: 本番 HTTPS オリジン（例: `https://dance-finalflash-portal.vercel.app`）。
