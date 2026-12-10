# dance-finalflash-portal 機能追加 要件定義書

- **作成日**: 2026-12-09 / **更新日**: 2026-12-10（レビュー決定事項・UI改善要件 F〜H を反映）
- **対象リポジトリ**: `finalflash-dance/dance-finalflash-portal`（基準ブランチ: `develop` / `SPEC.md` v1.51.3 時点）
- **目的**: 部員（約150人・9ジャンル）と3役・折衝担当が迷わず使える UI と運用基盤を整え、承認後に実装および運用マニュアル整備へ進むための合意ドキュメント。

> [!IMPORTANT]
> 本書はフェーズ1の成果物であり、**承認前に実装は開始しない**。仕様判断が未確定な点は推測で埋めず「第3章 残りの確認事項」に列挙している。  
> 承認後の各実装PRでは、`AGENTS.md` に従い **先に `SPEC.md` を更新してから実装** し、`npm run typecheck && npm run lint && npm test && npm run build` を通す。

### レビュー確定事項の要約（第2章へ反映済み）

- **ログイン・移行**: 本番ドメインは現行 `dance-finalflash-portal.vercel.app` を維持（Capacitor iOS アプリ対応は一旦保留）。移行完了後にパスワードは完全廃止し、パスキーと1回限り再登録リンクの双方に有効期限を設ける。
- **空きコマ申請**: ジャンル練は自分の1・2・3ジャンのみ、ナンバー練は登録済み `numbers` の所属メンバーのみ申請可能。ナンバー外の部員には団体名を伏せ（`"ナンバー練"` 表示）、所属メンバーと3役には実名を表示する。
- **練習コマのメモ**: 文字数上限を **1,000文字** に拡大し、**現役部員なら誰でも編集可能** とし、**最終編集者名と更新日時** を表示する。
- **追加 UI 改善要件（F〜H）**:
  - **F**: 3役（`admin`）の全ナンバー一覧・詳細閲覧機能の追加、およびナンバー／ジャンルショーケース（スタ練）管理画面の分かりやすさ改善。
  - **G**: 右上 `?` ヒントボタンを長文テキストからピクトグラム・実物風ボタン・UI 概形図へ刷新。
  - **H**: 施設利用履歴・部室鍵連絡・練習場所開閉連絡の単調な文字リストを脱し、カード・バトンリレー・グラフ／タイムラインで視覚化。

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

## 2. 機能追加の要件定義（A〜H）

### A. ログイン（パスキー導入・有効期限管理・パスワード完全廃止・3役発行1回限り再登録リンク）

#### A-0. Supabase Auth Passkeys 現行仕様（公式ドキュメント調査結果）
2026年5月28日ベータ公開・2026年11月23日更新版の Supabase 公式ドキュメントに基づく仕様と制約は以下のとおり。

- **SDK要件と設定**:
  - `@supabase/supabase-js` v2.105.0 以上が必要（本リポジトリの `package.json` は `^2.112.2` のため対応済み。`@supabase/ssr` `^0.12.4` 経由での `experimental.passkey: true` 透過動作は実装時に確認する）。
  - クライアント初期化時に `auth: { experimental: { passkey: true } }` の明示オプトインが必要（Experimental API のためベータ期間中は仕様変更の可能性がある）。
  - Supabase Dashboard の **Authentication → Passkeys** で機能を有効化し、以下を設定する。
    - `Relying Party Display Name`: 認証プロンプトに表示するアプリ名（例: `Final Flash Calendar`）
    - `Relying Party ID` (`RP ID`): `dance-finalflash-portal.vercel.app`（決定事項）
    - `Relying Party Origins`: `https://dance-finalflash-portal.vercel.app`（ローカル開発用に `localhost` を追加可）
- **動作仕様**:
  - **Discoverable Credentials（常駐鍵）** を使用するため、`supabase.auth.signInWithPasskey()` 実行時はユーザーID入力不要で、端末側の認証UI（Face ID / Touch ID / Windows Hello / パスワードマネージャ等）からアカウントを選択してログインできる。
  - 登録上限は既定 **1ユーザーあたり最大10個**（超過時 `too_many_passkeys`）。チャレンジ有効期限は既定 **5分**。
  - 管理用 API: 本人用 `supabase.auth.passkey.list() / update() / delete()`、サーバー管理者用 `supabase.auth.admin.passkey.listPasskeys({ userId }) / deletePasskey({ userId, passkeyId })`。

#### A-1. 4つの制約・有効期限・決定事項に対する設計要件

1. **「ログイン中のユーザーしかパスキーを登録できない」制約への対応**
   - `auth.registerPasskey()` は、確認済みの既存非匿名ユーザーでログイン済みの状態でのみ実行できる。
   - **新規登録フロー（`/signup`）**:
     1. ユーザーが期・1ジャン・名前・2/3ジャン(任意)・サークル生合言葉を入力して送信（併用期間中の扱いは Phase A-1 のとおりとし、移行完了後はパスワード欄を削除）。
     2. サーバー（`POST /api/auth/signup`）で合言葉照合・`username` 重複確認・`auth.admin.createUser`（ダミーメール、`email_confirm: true`）・`profiles` 等作成を行う。
     3. 同レスポンス生成時に、サーバー上で `auth.admin.generateLink({ type: 'magiclink', email: dummyEmail(username) })` を呼んで `hashed_token` を取得し、SSR クライアントで `supabase.auth.verifyOtp({ type: 'magiclink', token_hash })` を実行して **セッション Cookie を発行した状態** で応答する（メール送信は発生しないためダミーメールのままで動作する）。
     4. 画面側で続けて「この端末にパスキーを登録する」ステップを表示し、`supabase.auth.registerPasskey()` を実行させて完了する（途中でキャンセル・中断した場合は、設定画面から追加登録するか3役に再登録リンク発行を依頼する）。
   - **既存ユーザーの登録フロー**:
     - 併用移行期間中は既存パスワードでログイン後、ホーム上部バナーまたは `/settings` の「パスキー」欄から `registerPasskey()` を実行する。
2. **「パスキーがドメイン（RP ID）に結びつく」制約への対応（確定済み）**
   - Passkey の認証情報は暗号学的に **RP ID（ドメイン）に紐づく**。
   - 本番 URL は現行の **`dance-finalflash-portal.vercel.app`** をそのまま維持する方針で確定したため、`RP ID = dance-finalflash-portal.vercel.app` として導入する。
   - 今後このドメインから変更する場合は全員分のパスキー再登録が必要になる点を運用上の前提として共有する。
   - `.vercel.app` は Public Suffix List 登録ドメインのため、Vercel のプレビューデプロイ URL（`*-git-*.vercel.app`）では本番用パスキーが動作しない（開発・検証用には別 Supabase プロジェクトと `localhost` または専用検証ドメインを用いる）。
   - Capacitor iOS アプリ（`ios/`）でのネイティブパスキー対応は **一旦保留（対象外）** とし、Web / PWA のみに集中する。
3. **共用端末・古い端末・LINE内ブラウザへの扱い**
   - WebAuthn 非対応環境（iOS 16 未満、古い Android、画面ロック・生体認証未設定端末）および部室共用PC等の共用端末ではパスキー登録をさせない。
   - **LINE アプリ内ブラウザ問題**: 部員が LINE で共有された URL や再登録リンクを LINE 内ブラウザで開くと、WebAuthn が動作しない・または Safari/Chrome とセッションやパスキーが共有されない問題が起きる。フロントエンドで `window.PublicKeyCredential` 未対応または `Line/` 等のアプリ内ブラウザ UA を検知した場合、専用案内（「右下のメニュー等から Safari / Chrome で開いてください」）を表示する。
   - パスワードは移行完了後に**全員対象で完全廃止**する（決定済み）。非対応端末の部員は、対応端末（スマートフォン標準ブラウザ等）での利用または端末買い替え時の3役リンク再発行で対応する。
4. **メールアドレスがない部員への「3役発行の1回限りログインリンク」とパスキー有効期限管理**
   - **合言葉によるセルフ復旧は禁止**（合言葉の共有・漏洩で他人のアカウントに乗っ取れるため採用しない）。
   - **リンク発行（3役操作）**:
     1. 3役が `/admin` の対象ユーザー欄で「パスキー再登録リンクを発行」を実行（`POST /api/admin/users/[id]/recovery-link`、要確認ダイアログ、`admin_audit_logs` 記録）。
     2. サーバーは CSPRNG（32byte 乱数 `base64url`）のトークンを発行し、**SHA-256 ハッシュのみを DB（`passkey_recovery_links`）に保存**、有効期限付き（案: 24時間。確認事項 `[A-3']`）の1回限り URL（例: `https://dance-finalflash-portal.vercel.app/recover?token=<生トークン>`）をレスポンスで1度だけ返す。同一ユーザーに新しいリンクを発行した際は古い未使用リンクを自動無効化する。
   - **受け渡し方法（メールなし前提）**:
     - **推奨① 対面 QR コード表示**: 3役画面に一時的な QR コードを表示し、本人が練習場所等でスマホ標準カメラから読み取って Safari / Chrome で開く（送信経路での誤爆・第三者閲覧・LINE内ブラウザ化をすべて防げる）。
     - **推奨② 個別連絡用コピー**: QR が使えない遠隔時は「リンクをコピー」で **1対1の個人LINE等** に送付する（「グループLINE等、複数人が見られる場所には絶対に貼らないでください」の注意文を画面に固定表示する）。
   - **LINE 等の URL プレビューによる誤消費防止（重要要件）**:
     - LINE やメッセージアプリは URL 送付時にバックグラウンドで `GET` アクセス（OGP プレビュー取得）を行うことがある。**`GET /recover?token=...` だけでトークンを消費・ログインさせてはならない。**
     - `/recover` ページではまずトークンの有効性のみを確認して「{username} としてログインし、パスキーを再登録します」の確認画面を表示し、**本人が「ログインしてパスキーを登録する」ボタンを押した `POST /api/auth/recover` のタイミングでのみ** DB トークンを原子的に消費（`used_at` 更新、IPレート制限付き）し、`generateLink`＋`verifyOtp` でセッションを確立する。
     - ログイン直後はパスキー登録ステップへ強制遷移させ、新しいパスキー登録（`registerPasskey()`）を完了させる。
   - **パスキーおよび再登録リンクの有効期限（決定事項）**:
     1. **再登録リンクの有効期限**: 発行から短期間（標準案: **24時間**）で自動失効する。
     2. **パスキー認証情報の有効期限（アプリ層ライフサイクル管理）**:
        - WebAuthn / FIDO2 のプロトコル自体には端末内鍵の自動失効タイマーがないため、Supabase Auth に記録されるパスキー作成日時（`created_at`）を参照し、**登録から一定期間（標準案: 365日＝1年間）を有効期限としてアプリ／サーバー側で強制管理** する（未決の細目は確認事項 `[A-3']`）。
        - **事前更新案内**: 有効期限の30日前からホーム上部および `/settings` に「パスキーの有効期限が近づいています（残り〇日）。新しいパスキーを追加して更新してください」の案内を表示し、本人が1タップで新しいパスキーを追加・古いパスキーを削除（ローテーション）できるようにする。
        - **期限切れ時の挙動**:
          - 有効な（期限内の）パスキーが1つも残っていないユーザーは、ログイン後またはセッション検証時に通常利用を止め、`/settings/passkey`（他端末または有効期限前に更新できる場合）または「期限切れのため3役に再登録リンクの発行を依頼してください」画面へ誘導する。
          - 期限切れから猶予日数を過ぎたパスキー（またはOB移行・ユーザー削除時）は管理APIで失効可能にする。
        - **`/settings` と `/admin` での可視化**: 各パスキーの登録日時・最終利用日時・**有効期限日（残り日数／期限切れバッジ）** を表示し、3役が更新漏れや古い端末の残存を把握できるようにする。

#### A-2. Google ログインの撤去とパスワード完全廃止の移行手順
- **Google ログインの削除**:
  - `components/GoogleSignInButton.tsx`、`lib/google-signin.ts`、`app/(public)/welcome/page.tsx`、`app/auth/callback/route.ts`、`app/auth/app-callback/route.ts`、`app/api/auth/complete-profile/route.ts` および `login/page.tsx` の Google 分岐を削除し、Google 用環境変数・Supabase Google Provider 設定への依存を解消する。
- **パスワード完全廃止に向けた段階移行手順**:
  - **Phase A-0（事前準備・オーナー作業）**: Supabase Dashboard で Passkeys 有効化（`RP ID = dance-finalflash-portal.vercel.app`）・Google 無効化 → Vercel 環境変数 `APP_BASE_URL` 確認。
  - **Phase A-1（併用期間開始: パスキー導入＋有効期限＋復旧リンク実装）**:
    - 新規登録 (`/signup`) をパスキー対応化（合言葉認証＋即時セッション＋パスキー登録）。
    - ログイン画面 (`/login`) の最上部に「パスキーでログイン」を配置し、パスワードログインを補助として残す。
    - `/settings` に「パスキー管理（追加登録・一覧・名称変更・削除・有効期限表示）」を追加し、未登録ユーザー向けにホーム／起動時の登録促進バナーを表示。
    - `/admin` に各部員の「パスキー登録済み件数・期限状態」と「パスキー再登録リンク発行（QR＋コピー）」を実装。
  - **Phase A-2（移行促進・確認）**:
    - 3役が `/admin` で登録率を確認し、全体告知や部活内アナウンスで現役全員の移行を完了させる。
  - **Phase A-3（パスワード完全廃止）**:
    - 移行完了を確認後、`/login` のパスワードフォーム、`POST /api/auth/login`、`POST /api/admin/users/[id]/reset-password`、およびサインアップのパスワード欄を例外なく完全に削除する。

#### A-3. 画面・データモデルの変更案
- **画面変更**:
  - `/login`: 「パスキーでログイン」主ボタン、復旧リンク案内（「パスキーが使えない・期限切れの場合は3役に再登録リンクの発行を依頼してください」）、アプリ内ブラウザ警告。併用期間（Phase A-1〜A-2）のみ折りたたみ等でパスワードフォームを残し、Phase A-3 で撤去。
  - `/signup`: 合言葉・基本情報送信後にステップ2「パスキーを登録」を実行する2段フロー（Phase A-3 でパスワード入力を完全廃止）。
  - `/recover`: 1回限りリンク受け入れ確認画面（GETで消費しない）→ ボタン押下でログイン＋パスキー登録誘導。
  - `/settings`: 「パスキー」カード新設（登録済みデバイス一覧・追加・名前編集・削除・**各パスキーの有効期限/残り日数バッジ**・期限間近の更新導線。最後の有効パスキー削除時は警告）。
  - `/admin`: ユーザー一覧に登録済みパスキー数・**期限間近/期限切れステータスバッジ**・フィルタを追加。編集パネル内に「パスキー再登録リンクを発行（QRコード表示＋コピー）」および登録済みパスキー失効ボタンを追加。仮パスワード発行ボタンは Phase A-3 で削除。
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
  - パスキー有効期限・登録状況の管理:
    - 認証時・`/settings`・`/admin` で Supabase Passkey の `created_at` を取得し、`created_at + <有効期限日数>` を判定・表示する（150人分の `/admin` 一覧表示では N+1 を避けるサーバーキャッシュまたは軽量メタ同期を検討）。

#### A-4. 受け入れ基準
- Google ログインの UI・ルート・処理がリポジトリに存在しないこと。
- 合言葉だけでアカウント乗っ取りや復旧ができないこと。
- サークル生合言葉による新規登録直後に、ログイン済みセッション上でパスキー登録が完了し、次回以降 `signInWithPasskey()` のみでログインできること。
- 3役が `/admin` から特定部員向けに有効期限付きの1回限り再登録リンクと QR コードを発行でき、`admin_audit_logs` に平文トークンを含まず記録されること。
- URL プレビュー等の `GET /recover` ではリンクが消費されず、本人の明示操作（`POST`）で1回のみログイン・パスキー再登録でき、2回目以降や期限切れは拒否されること。
- `/settings` と `/admin` でパスキーの有効期限が確認でき、期限間近の更新案内と期限切れ時の再登録制御が機能すること。
- Phase A-3 完了後にパスワード関連のログイン UI・API・仮パスワード発行が存在しないこと。
- `viewer` / `ob` は管理画面アクセス不可であり、一般部員が他人のリンクを発行・消費できないこと。
- アプリ内ブラウザ・非対応環境で分かりやすい案内が表示されること。

#### A-5. リスクと対策
| リスク | 影響 | 対策 |
|---|---|---|
| Supabase Passkeys が **Beta / Experimental** であり API 変更や `@supabase/ssr` との相性問題が起きる可能性 | ログイン・登録の障害 | 先行して検証環境（`localhost` / 検証プロジェクト）で `@supabase/ssr` との動作と iOS Safari / Chrome Android を検証。併用期間（Phase A-1）を設けてからパスワードを廃止する |
| パスキーの有効期限切れが部員に気付かれず一斉ログイン不可になる | 大量の復旧リンク発行依頼が集中 | 期限30日前からホーム／設定で更新バナー＋必要に応じ通知を出し、ログイン中に「新しい鍵を追加→古い鍵を削除」で自己更新できる導線を用意 |
| 再登録リンクのグループチャット誤貼り付け・OGP先読み消費 | 不正ログインまたはリンク無効化 | GET 無消費設計＋確認画面で対象 `username` を表示＋管理画面・案内文に「個人宛てのみ」明記・対面 QR 推奨 |
| 端末買い替え・紛失や生体認証トラブル | 本人がログインできない | 複数端末・クラウド同期パスキー（iCloudキーチェーン / Googleパスワードマネージャ）の登録推奨＋3役の再登録リンク復旧運用 |

---

### B. 空きコマの利用申請（資格制限・重複排他・団体名秘匿付きカレンダー共有）

#### B-1. 要件
1. **用途の限定（個人占有の廃止）と申請資格の強制**:
   - 空きコマ申請（`claims`）の用途は **「ジャンル練（スタ練）」** または **「ナンバー練」** の2種類のみとし、選択を必須とする。「個人練」「自主練」等の個人による場所占有・自由記述のみの仕様は廃止する。
   - **申請資格（決定事項・UI＋DB RLS で二重強制）**:
     - **ジャンル練**: **申請者本人の現在の 1ジャン・2ジャン・3ジャンのみ** 申請可能（他ジャンルの代理申請・架空ジャンル申請は UI で選択肢に出さず、DB の `ins_claims` RLS でも `public.has_genre_now(genre_id)` を必須化する）。
     - **ナンバー練**: **申請者本人が所属しているナンバー（`number_members` に含まれるナンバー、主催・メンバー問わず）のみ** 申請可能（UI では所属ナンバーのみ選択可、DB の `ins_claims` RLS でも `public.is_number_member(number_id, auth.uid())` を必須化する）。
   - **ナンバーの指定方式（確定案）**:
     - 登録済みの `public.numbers` から所属ナンバーを選択する方式（`number_id` 必須）とする（所属判定およびメンバー外への団体名秘匿を DB レベルで保証するため、自由記述のみのナンバー名は認めない）。まだナンバーが作られていない場合は申請シート内から `/number-cal` のナンバー作成画面へ誘導する。
2. **ナンバー団体名の秘匿と3役・メンバーへの可視性（決定事項）**:
   - **当該ナンバーの所属メンバー** および **3役（`admin`）**: カレンダー・申請詳細・施設利用履歴上で、実名の **`{ナンバー名}`** を表示する。
   - **ナンバー外の部員（非所属メンバー、およびそのナンバーに所属していない折衝担当）**: 団体名を伏せ、一律 **`「ナンバー練」`** と表示する（場所と時間帯が埋まっている事実・開始終了時刻・申請者の表示可否制御に従った状態のみ共有）。
   - **DB レベルの秘匿保証（重要設計）**: 現役全員が参照できる `claims` テーブル自体に平文のナンバー名を載せると、ブラウザの開発者ツール等から非メンバーにも団体名が見えてしまう。そのため `claims` 本体は `number_id` のみを持ち、画面取得時に `numbers(name)` を JOIN して **`sel_numbers` RLS（所属メンバーまたは `admin` のみ閲覧可）で DB 側から非メンバーへ `null` を返す**。ナンバー削除後の履歴保持用スナップショットは、`admin` のみ閲覧可能な別テーブル `public.claim_number_snapshots` に保持する。
3. **申請時点での重複防止＋DB同時送信の確実な排他**:
   - UI 上では既に申請済み・公式練・使用不可の時間帯を選択肢に出さず、申請時点で重複を弾く。
   - 複数人が同じ場所・同じ時間帯に同時に送信した場合でも、**PostgreSQL の GiST 排他制約** により後着リクエストを確実に拒否し、「その時間帯は先に申請が入りました。最新の状態を読み込みます。」と表示して最新状態を再取得する。
   - **現行 DB 設計の盲点解消**: 現行 `claims` の排他制約は `slot_id` 単位、`slots` の排他制約は `reservation_id` 単位であるため、別 `slot_id` 経由で同場所・同時間帯の重複が起きる余地がある。これを防ぐため、**`claims` の排他制約を `(date, room_id, timerange(start_time, end_time))` 単位に強化** し、`slots` 側も同一 `(date, room_id)` の時間帯重複を DB で禁止する。
4. **他の部員のカレンダーへの表示**:
   - 申請された空きコマ利用（ジャンル練／ナンバー練）を、申請者本人だけでなくほかの現役部員のカレンダーでも確認できるようにする（初期表示と出欠・`.ics` 連動範囲は確認事項 `[B-3]`）。

#### B-2. 画面の変更案
- **`components/ClaimSheet.tsx`**:
  - 用途入力を現行の任意自由テキスト（プレースホルダー「個人練」）から、**必須の切り替え選択（`Segmented`: `ジャンル練` / `ナンバー練`）** に変更。
  - `ジャンル練` 選択時: 本人の 1ジャン・2ジャン・3ジャンのみをチップ表示（1ジャンルのみ所属の場合は自動選択）。
  - `ナンバー練` 選択時: 本人が所属中の `numbers` 一覧を選択肢に表示（未所属時は `/number-cal` への作成案内リンクを表示）。
  - 時刻選択（10分刻み・既存申請との重複除外）＋任意メモ欄 → 確認画面に「種別・対象名・場所・日時」を明示して確定。
- **ホーム画面（`CalendarHome.tsx`・`DayGrid.tsx`・`DayTimeline.tsx`）**:
  - セクション名・見出し・ヘルプ文言から「自主練」「個人練」を廃止し、「今日申請できる空き部屋」「空きコマ申請」等へ統一。
  - **部屋ビュー (`DayGrid`)・一覧・時間ビュー**:
    - ジャンル練: **`{GENRE} ジャンル練`**（例: `BREAK ジャンル練`、ジャンル色で表示）。
    - ナンバー練: 所属メンバーと3役には **`{ナンバー名}`**、ナンバー外の部員には **`「ナンバー練」`**（団体名・主催者等は伏せ、中立色で表示）。
    - タップ時の詳細モーダルにも同じ秘匿ルールを適用（ナンバー外のユーザーには申請者・メモ欄から団体名が推測される情報や不要な個人情報を出さない方針も整理）。
  - **購読 `.ics` (`lib/ics.ts`)**: `SUMMARY` を現行の `空き使用({purpose or '個人練'})` から `「{GENRE} ジャンル練(空きコマ)」` / `「{ナンバー名} (空きコマ)」` に変更（自分が参加対象の予定のみ配信）。

#### B-3. データモデルの変更案
- **`public.claims` テーブルの変更（新規マイグレーション）**:
  - `date date not null` と `room_id smallint not null references public.rooms(id)` を追加し、`BEFORE INSERT OR UPDATE` トリガで親 `slots` の `date`, `room_id` を強制コピーする（クライアント送信値に依存しない）。
  - `usage_type text not null check (usage_type in ('genre', 'number'))` を追加。
  - `genre_id smallint references public.genres(id)` を追加。
  - `number_id uuid references public.numbers(id) on delete set null` を追加（※`claims` 本体に平文のナンバー名スナップショット列は置かない）。
  - 用途整合性 CHECK 制約:
    - `usage_type = 'genre'` のとき `genre_id IS NOT NULL` かつ `number_id IS NULL`
    - `usage_type = 'number'` のとき `genre_id IS NULL` かつ（申請時は `number_id IS NOT NULL`）
  - **部屋×日時の排他制約（最重要）**:
    - **`EXCLUDE USING gist (date WITH =, room_id WITH =, public.timerange(start_time, end_time) WITH &&)`** を追加して物理的に同一部屋・同一時間帯の重複を禁止する。
  - **RLS `ins_claims`（資格制限）**:
    - 既存の `slots.published = true`・`status = 'open'`・時間内収容・`user_id = auth.uid()`・`app_role() <> 'ob'` に加え、以下を必須化:
      - `usage_type = 'genre'` のとき `public.has_genre_now(genre_id)`
      - `usage_type = 'number'` のとき `number_id is not null and public.is_number_member(number_id, auth.uid())`
  - **`slots` 側の重複禁止**: 同一 `(date, room_id)` の時間帯重複を防ぐ `EXCLUDE USING gist` を追加（事前チェック SQL で既存重複がないことを確認の上）。
- **削除済みナンバーの3役用履歴保全テーブル `public.claim_number_snapshots`（新規）**:
  - `claim_id uuid primary key references public.claims(id) on delete cascade`
  - `number_name text not null`
  - `claims` への `usage_type = 'number'` 挿入時トリガで `numbers.name` を自動記録し、**SELECT RLS は `public.app_role() = 'admin'`（3役のみ）** に限定する。これにより、過去ナンバー削除後も3役向けの施設利用履歴には団体名が残りつつ、非メンバーへの平文漏洩を完全に防ぐ。

#### B-4. 受け入れ基準
- 個人練・自由占有の申請が UI・API/DB 制約の両面から行えないこと。
- ジャンル練は自分の1・2・3ジャン以外の選択肢が出ず、API/DB 直接操作でも弾かれること。
- ナンバー練は自分が所属していないナンバーを指定できず、API/DB 直接操作でも弾かれること。
- ナンバー外のユーザーには UI・ネットワーク応答 JSON ともに団体名が `"ナンバー練"` として秘匿され、所属メンバーと3役（`admin`）には実名が見えること。
- すでに埋まっている時間帯を選択できず、2ブラウザ同時送信でも1件のみ成功・もう1件はエラー表示と再取得が行われること。
- 既存コード・文言（「自主練」「個人練」）が仕様どおり置き換わっていること。

#### B-5. リスクと対策
| リスク | 影響 | 対策 |
|---|---|---|
| 既存の `claims` テーブルに「個人練」等のレガシー行が残っている状態で新 NOT NULL / CHECK 制約を入れるとマイグレーションが失敗する | 本番DB適用エラー | 確認事項 `[B-4]`（`purpose_legacy` や旧種別の扱い）を確定し、安全に移行 SQL を組む |
| 申請時に記入する任意「メモ」欄に申請者がナンバー名を書いてしまい、非メンバーに見えてしまう | ナンバー団体名の間接的な漏洩 | `usage_type = 'number'` の申請では他部員一覧・部屋ビューでメモを非メンバーには非表示（所属メンバーと3役のみ表示）とし、UI上でも注意表示を添える |
| 既存 DB 上の `slots` に重複データがあると新排他制約がエラーになる | マイグレーション失敗 | 付録Aの事前調査 SQL で重複有無を確認してから制約を追加する |

---

### C. 小さな追加（遅刻・欠席の「理由」欄、全員編集可・編集者名付きの練習コマ「メモ」欄）

#### C-1. 遅刻・欠席の連絡に「理由」欄を追加
- **要件・確定仕様**:
  - `0024_studio_subgenres_and_attendance_reason.sql` と `components/AttendanceSheet.tsx`・`app/(app)/numbers/[id]/AttendanceTable.tsx` により、**欠席・遅刻・早退のいずれでも任意で理由（最大40文字、定型チップ「授業」「バイト」「体調不良」「就活」「用事」＋自由入力）を登録でき、参加者一覧やナンバー出欠表に理由が表示される実装が既にリポジトリにある**。
  - `hasSchemaV2()`（`0028` 有無）が `false` の DB 環境では自動的に隠されているため、本番環境へ `0020`〜`0029` を適用することで有効化される。現行の仕様（任意・40文字・定型チップ5種）のまま採用する。
- **受け入れ基準**:
  - 公式練・スタ練・ナンバー練のいずれでも、欠席・遅刻・早退登録時に理由を入力でき、参加者一覧・ナンバー出欠表に反映されること。
  - 理由が空のままでも登録でき、40文字超過時はバリデーションで止まること。
  - 閲覧のみ（`viewer`）・非参加者・OB（公式練/スタ練）には書き込み欄が出ず、RLS でも拒否されること。

#### C-2. 練習コマに「メモ」欄を追加（文字数拡張・現役全員編集可・編集者名表示）
- **要件（決定事項）**:
  - 折衝担当だけでなく、**現役部員（`member` / `coordinator` / `admin`）なら誰でも** 公開された練習コマの「メモ」を編集・追記できるようにする（`ob` および `viewer` は編集不可）。
  - **文字数上限**: 構成や曲順、入館・鍵の注意事項、持ち物等もある程度書けるよう、**最大 1,000文字**（任意・空にして削除可）とする。
  - **編集者名の表示**: メモを更新した**編集者名（`username`）と更新日時**を自動記録し、誰が書いたメモか全閲覧者が画面上で分かるようにする。
  - これまで `slots.note` は「折衝内部用」として部員側画面・`.ics` から除外されていたが、これを **部員向けの共有メモ** として正式解放する。
- **画面の変更案**:
  - **部員側（`AttendanceSheet.tsx`・`DayGrid.tsx`・`CalendarHome.tsx`・`lib/ics.ts`）**:
    - `lib/events.ts` で `slots.note`・`note_updated_by`（JOIN で `username`）・`note_updated_at` を取得し、`MyEvent` に含める。複数部屋まとめ（`mergeSameTimeGenreEvents()`）では各コマの非空メモと最新編集者を維持する。
    - `AttendanceSheet` のメモ欄にメモ本文・**`編集: {username} ({M/D HH:mm})`** を表示し、現役部員向けに **「メモを編集」ボタン（保存・削除、1,000文字カウンタ付き）** を配置する。
    - `DayGrid` のコマ詳細モーダルおよび `CalendarHome` の一覧でもメモの有無・内容・編集者名を確認でき、`.ics` の `DESCRIPTION` にもメモ本文を出力する。
  - **折衝画面 (`/coordinator`)**:
    - `DayBoard.tsx`・`SlotStep.tsx` のコマ編集に「メモ(任意・1000字まで)」入力欄と編集者名表示を追加（一覧セルにはメモありアイコン表示）。下書き一括上書き（`replace_draft_slots`）時は既存メモの有無を警告する。
- **データモデルの変更案**:
  - `public.slots` テーブルの変更（新規マイグレーション）:
    - `note_updated_by uuid references public.profiles(user_id) on delete set null`
    - `note_updated_at timestamptz`
    - CHECK 制約追加: `check (note is null or char_length(note) <= 1000)`
  - **安全な更新専用 RPC `public.update_slot_note(p_slot_ids uuid[], p_note text)` (`SECURITY DEFINER`) の新設**:
    - 既存の `mod_slots` RLS（時間・部屋・ジャンル・公開状態の更新を折衝・3役に限定）は一切緩めず、一般部員が練習予定の構造を書き換えられない安全設計を維持する。
    - RPC 内で `public.app_role() in ('member', 'coordinator', 'admin')`（`ob` / `viewer` を拒否）および対象コマが `published = true`（折衝・3役は下書きも可）、`char_length <= 1000` を検証し、`note`（空文字は `NULL` 正規化）・`note_updated_by = auth.uid()`・`note_updated_at = now()` のみを更新する（配列受け渡しにより、同一時間帯・複数部屋の統合コマも1回で更新可能）。
    - 折衝画面から `slots` を更新する際も `note` 変更時に `note_updated_by` / `note_updated_at` を記録するトリガを設ける。
- **受け入れ基準**:
  - 現役部員（`member` / `coordinator` / `admin`）の誰でも公開済みコマのメモを最大1,000文字まで編集・削除でき、保存後に編集者名と更新日時が即時表示されること。
  - 一般部員が RPC を通さず `slots` のジャンル・時刻・公開状態等を変更しようとしても RLS で拒否され、`ob` と `viewer` はメモ編集も拒否されること。
  - 同一時間・複数部屋の公式練まとめ表示、`.ics`、折衝画面でメモと編集者情報が整合して表示されること。
- **リスクと対策**:
  - 複数人が同時に同じメモを編集すると後勝ちで上書きされる → 編集中モーダルに「現在の内容・最終編集者名・更新日時」を明示し、保存前の一致確認（または更新時刻チェックによる競合注意）を行えるようにする。
  - 過去の `slots.note` に折衝内部メモがある場合は事前に確認・整理する。

---

### D. 割り振り自動化を分かりやすくする（目標: 2027年1月20日ごろ）

#### D-1. 要件
1. **主な利用者（折衝担当）にとって全体の流れが画面上で一目で分かること**:
   - 以下の6段階を、`/coordinator` 画面の上部で現在地・各段階の完了状況（件数・締切・状態）とともに一目で把握できるようにする。
     `① 予約した場所の入力 → ② みんなへの公開(希望募集) → ③ 希望の集計 → ④ 自動割り振り → ⑤ 結果の確認・手直し → ⑥ 実際の予定への反映`
   - 現行の「公開」（②の日程調整の募集公開 と ⑥の確定予定のカレンダー公開）がどちらも「公開」と混同されやすいため、ボタン名・状態ラベル・確認文言を明確に区別する。
   - 日程調整を実施しない月でも、②③をスキップして④へ進める導線は維持する。
2. **割り振りルールを画面とドキュメントで示すこと**:
   - 画面を説明文で埋めない原則（`AGENTS.md`）に反しないよう、通常画面の見た目はシンプルに保ちつつ、割り振りパネル内に **「? ルールを見る」シート（要件 G の方針に沿った図解バッジ・ルールカード形式）** を設け、あわせて `docs/` に折衝担当向けマニュアルの元となるルール解説ドキュメントを作成する。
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
     - 人数だけでは選ばれなかった理由を折衝担当がそのまま口頭・LINEで説明できる情報粒度にする。

#### D-2. 画面・データモデルの変更案
- **データモデル変更**: **なし**（DB テーブル変更なしで実現可能。`2027年1月20日ごろ` の目標に間に合わせやすくなる）。※`0028`（日程調整DB）が本番未適用の場合のみ、既存マイグレーション適用が前提となる。
- **計算ロジックの拡張 (`lib/scheduling/types.ts`, `lib/scheduling/plan.ts`)**:
  - `PlanResult` にコマごとの「他ジャンル比較データ（時間帯別の各ジャンル `ok`/`maybe`/重なり損失/制約理由）」を付加する `explain` フィールド（または計算後サマリ関数）を追加。計算時間への影響はほぼゼロ（ソルバー解決後の集計処理のみ）。
- **画面の変更案 (`app/(app)/coordinator/*`, `app/(app)/schedule/ScheduleClient.tsx`)**:
  - `CoordinatorClient.tsx`: 上部ステップナビを6段階の進行フローとして表現し、各段階の現在値と次アクションを明確化（内部の画面構成・`DayBoard` の使いやすさは維持）。
  - `ScheduleClient.tsx` (`PlanPanel`, `ResultView`, `DateGrid`): 割り振りルール確認シート（図解版）、設定画面のラベル平易化、結果コマタップ時の「割り振り理由モーダル」を追加。
  - `docs/scheduling-rules.md`（仮）: 運用マニュアル執筆のベースとなるルール解説書を作成。

#### D-3. 受け入れ基準
- 折衝画面を開いて、予約入力 → 希望募集公開 → 希望集計 → 自動割り振り → 結果確認・手直し → カレンダー反映の6段階のどこにいるか・次に何を押せばよいかが一目で分かること。
- 割り振り画面内およびドキュメントで、計算ルールと詳細設定の意味が専門用語なしで読めること。
- 自動割り振り結果の任意のコマを押すと、その時間帯の全ジャンル比較人数と制約理由が表示され、なぜそのジャンルに決まったか説明できること。
- ソルバーの計算時間が既存の Vercel タイムアウト制約内（`maxDuration = 60`、実測数秒〜十数秒）に収まること。
- 2027年1月20日ごろの運用開始に間に合うスケジュールで完了できること。

#### D-4. リスクと対策
| リスク | 影響 | 対策 |
|---|---|---|
| 整数計画法（全体最適化）のため、「1つの決定だけ」を単一数式で説明するのが難しい | 「直感的に一番多いジャンル」と異なる理由が分かりにくい | 全ジャンルのその時間帯の出られる人数表＋「同時間帯他室」「1日上限」「広い部屋保証」「連続性」「重なり控除」の該当フラグを明示し、対比で納得できるようにする |
| 本番 DB に `0028`（日程調整）が未適用だった場合、本番で希望募集が使えない | 目標日（1/20）までに自動化フローが本番で使えない | 付録AのSQLで本番DB状態を即確認し、未適用なら 1月上旬までに `0020`〜`0031` を適用する計画を立てる |

---

### E. 施設利用履歴（データ要件＋団体名秘匿＋視覚表示）

#### E-1. 要件
- **目的**: 大学や市民センター（フレスコ等）でサークルが確保した練習施設について、「どのジャンル／どのナンバーが」「いつ」「どの場所を」使ったかを後から視覚的に振り返り・確認できるようにする（偏りの確認・稼働率把握・代替わり引き継ぎに活用）。
- **対象範囲（確認事項 `[E-1]` の提案）**:
  - サークル予約枠（`reservations` → `rooms`）に基づく利用、すなわち **公開済み公式練 (`slots` where `published = true` and `status = 'genre'`)** と **空きコマ利用申請 (`claims`)** を対象とする。
- **ナンバー団体名の秘匿対応（要件 B / F と統一）**:
  - 施設利用履歴上でも、**3役（`admin`）** および **当該ナンバー所属メンバー** には実名の **`{ナンバー名}`** を表示する（過去に削除されたナンバーでも、3役向けには `claim_number_snapshots` から実名を復元表示する）。
  - それ以外の閲覧者（ナンバー外の一般部員、および非所属ナンバーに対する折衝担当）には団体名を伏せ、**`「ナンバー練」`** として集計・表示する。
- **記録・表示すべき項目**:
  1. 利用日・曜日・時間帯（開始〜終了・利用分数）
  2. 建物（`rooms.section`）・部屋名（`rooms.name`）
  3. 利用区分（`公式練` / `空き申請(ジャンル練)` / `空き申請(ナンバー練)`）
  4. 利用団体名（ジャンルコード または ルール準拠のナンバー表記）
  5. 申請者（空き申請時・閲覧権限に応じて表示制御）とメモ

#### E-2. 画面の変更案（新画面 `/history` — 要件 H と一体設計）
- 単調な表・文字列の羅列を避け、上部セグメントで **3種類の見方を切り替えて視覚的に確認できる設計** にする（詳細は要件 H-2 に記載）。
  1. **集計（横棒グラフ・稼働率ビュー）**: ジャンル別・ナンバー別の利用コマ数／合計時間の横棒グラフと、部屋別の利用時間・未利用空き時間（稼働率バー）を並べて比較。
  2. **日×部屋マトリクス／カレンダービュー**: 横軸（または縦軸）に部屋・時間に日付を並べたカラーブロック表で、いつどの部屋がどの区分で使われたかを俯瞰。
  3. **日付グループ別タイムライン＋CSV出力**: 日付見出し＋種別色チップ付きカードで詳細履歴を表示（条件指定での UTF-8 BOM 付き CSV ダウンロード対応）。
- **配置と遷移**: 新画面 `/history` を追加。閲覧範囲確定（`[E-1]`）に応じて `StaffNav`（「折衝 / イベント / 管理者 / 利用履歴」）およびホーム・設定から遷移できるようにする。

#### E-3. データモデルの変更案
- 履歴専用テーブルへの二重書き込みによる不整合を防ぐため、**既存の `slots` と `claims`（＋3役向け `claim_number_snapshots`）を統合する読み取り専用 RPC（またはセキュリティ境界付きビュー） `public.get_facility_usage_history(...)`** を定義する。
  - `slots` 側: `published = true and status = 'genre'`（区分=`official`、対象=`genres.code`、メモ=`slots.note`）。
  - `claims` 側: 親 `slots.published = true`（区分=`claim_genre` / `claim_number`）。ナンバー練は実行者 `auth.uid()` が `app_role() = 'admin'` または `is_number_member(number_id, auth.uid())` の場合のみ実名（削除済みなら3役のみスナップショット名）を返し、非メンバーには `'ナンバー練'` を返却する（**DB 層で団体名をマスクして返却するため、通信 JSON からも非所属ナンバー名が漏れない**）。
- **過去の整合性保護**:
  - OB 化・閲覧のみ移行時も過去の `claims` は削除しない既存仕様（`graduate_to_ob` は `s.date >= v_today` のみ削除）を維持するため、過去の利用実績がそのまま履歴に残る。

#### E-4. 受け入れ基準
- 指定した月・期間・建物/部屋・区分・ジャンル／ナンバーで過去の利用履歴を絞り込み、集計グラフ・マトリクス・詳細タイムラインを切り替えて確認できること。
- 非メンバーには団体名が `"ナンバー練"` として伏せられ、API 応答にも実名が含まれない一方、3役（`admin`）とメンバーには実名（削除後ナンバーも含め3役は閲覧可）が表示されること。
- 取消済みの未実施分は履歴に含まれず、過去の実施済み履歴は利用者の OB 化やナンバー削除後も消えないこと。

#### E-5. リスクと対策
| リスク | 影響 | 対策 |
|---|---|---|
| 行数増加による一覧取得の遅延（150人・月数百件×複数年） | 表示遅延や 1000 行上限による欠損 | 既定を「月単位」取得とし、RPC 側での期間インデックス参照および集計処理により軽量化 |
| 過去の公式練の「予約したまま使われなかった空き時間」が見えない懸念 | 部屋稼働率の正確な把握が困難 | `slots` の未利用 `open` / `unavailable` 時間も集計ビュー側で比較算出できるようにしておく |

---

### F. ナンバー・ジャンルショーケース（スタ練）管理画面の分かりやすさ改善＋3役の全ナンバー閲覧機能

#### F-1. 要件
1. **3役（`admin`）の全ナンバー閲覧機能（決定事項）**:
   - 現行の `numbers` RLS（`sel_numbers`）は「そのナンバーのメンバーのみ閲覧可」であるため、3役であっても自分が参加していないナンバーは一覧に出ず URL 直アクセスでも 404 になる。
   - これを改善し、**3役（`admin`）はサークル内のすべてのナンバー（団体名・主催者・メンバー人数・練習日程・出欠表・そのナンバーの空きコマ申請）をそのまま一覧・詳細閲覧できる** ようにする。
   - ナンバー外の一般部員および非所属の折衝担当（`member` / `coordinator` / `ob` / `viewer`）からは引き続き非所属ナンバーを一切見せない（RLS 維持）。
2. **ナンバー・ジャンルショーケース（スタ練）管理画面の分かりやすさ改善（決定事項）**:
   - 現行の `/number-cal` は「参加中ナンバー一覧 → ナンバー作成 → 1ジャンスタ練 → 2ジャンスタ練 → 3ジャンスタ練」が1ページに縦長に積み上がり、次回予定や未回答数が一覧で分からず全体像が掴みづらい。
   - 現行の `/numbers/[id]` も主催者・参加者とも次に何を設定すべきかの導線が乏しく、また要件 B で追加される「サークル空きコマを使ったナンバー練・ジャンル練（`claims`）」と外部スタジオ日程（`number_events` / `genre_practices`）が分断されている。
   - 割り振り自動化画面（要件 D）と同様に、**タブ整理・カード情報の要約・ステップ進行ガイド・サークル空き申請との統合** によって迷わず運用できる画面へ改善する。

#### F-2. 画面の変更案
1. **`/number-cal`（下部タブ②「ナンバー」・`NumberCalendarClient.tsx`）**:
   - **上部セグメント切替**: 1画面縦長スクロールを廃止し、上部に **`[ナンバー | ジャンル練(スタ練)]`** の切替タブを配置する（OB は従来のとおり「ナンバー」のみ）。
   - **ナンバータブ内の構成**:
     - **3役（`admin`）限定切替**: 3役ログイン時は **`[参加中 | すべて(3役)]`**（または管理画面・運営ナビからの直通リンク）を表示し、「すべて」タブで全ナンバーの団体名・主催者名・メンバー人数・次回予定日時・練習回数・作成日を一覧表示（団体名/主催者名での検索付き）。
     - **参加中ナンバーカードの情報強化**: 現行の名前と `主催` ラベルだけでなく、**メンバー人数（〇人）・次回練習日時と場所・自分の出欠未回答件数バッジ** をカード上に一目で分かる形で表示する。
   - **ジャンル練（スタ練）タブの構成**:
     - 自分の 1ジャン・2ジャン・3ジャンをジャンルカラーチップで切り替え可能にする。
     - **外部スタジオ日程（`genre_practices`）とサークル空きコマ申請分のジャンル練（`claims`）を1つの時系列リストに統合表示**（種別チップで「スタ練」「空きコマ」を識別、各カードに現在の参加集計 `○〇 / △〇 / ×〇` を表示）。
     - 上部アクションに **「外部スタジオ日程を追加」** と **「空きコマを探して申請」** を並べて導線を明確化する。
2. **`/numbers/[id]`（ナンバー詳細・管理画面・`NumberDetailClient.tsx`）**:
   - **3ステップ状態バー（主催者・メンバー共通の現在地表示）**:
     - 上部に **`① メンバー (〇人) → ② 練習予定 (〇件) → ③ 出欠表`** の進行バーを配置。メンバー1人のみや日程0件の立ち上げ直後は次に押すべきボタン（「メンバーを追加」「日程を入れる / 空きコマ申請」）をハイライトし、迷わず初期設定を終えられるようにする。
   - **サークル空きコマ申請の統合**:
     - そのナンバー名義で申請されたサークル空きコマ（`claims` where `number_id = id`）を「練習予定」と「出欠表」に統合表示（予定リストからは既存の外部スタジオ練習追加に加え、「空きコマから申請」ボタンで対象ナンバー指定済みの `ClaimSheet` へ直行可能にする）。
   - **3役（`admin`）の閲覧専用モード**:
     - 非所属の3役が `/numbers/[id]` を開いた場合、上部に **「3役閲覧モード（メンバー外）」** バッジを表示し、誤って日程やメンバーを編集しないようメンバー追加・日程追加/編集ボタンは非表示（閲覧のみ、既存の緊急削除権限のみ確認ダイアログ付きで維持）。

#### F-3. データモデルの変更案
- **RLS SELECT ポリシーの拡張（新規マイグレーション）**:
  - `public.numbers` (`sel_numbers`): `using (public.is_number_member(id, auth.uid()) or public.app_role() = 'admin')`
  - `public.number_members` (`sel_nmembers`): `using (public.is_number_member(number_id, auth.uid()) or public.app_role() = 'admin')`
  - `public.number_events` (`sel_nevents`): `using (public.is_number_member(number_id, auth.uid()) or public.app_role() = 'admin')`
  - `public.attendances` (`sel_att` の `number_event_id` 分岐): `is_number_member(..., auth.uid()) or public.app_role() = 'admin'`
- **書込ポリシーの現状維持**:
  - `upd_numbers`, `ins_nmembers`, `del_nmembers`, `mod_nevents` は引き続き `owner_id = auth.uid()` のみに限定し、3役による他ナンバーの誤編集を防ぐ（`viewer` は既存 `AS RESTRICTIVE` RLS により書込不可・対象外のまま）。

#### F-4. 受け入れ基準
- 3役（`admin`）が自分が非所属のものを含む全ナンバーの一覧と詳細（メンバー・日程・出欠・空きコマ申請）をそのまま閲覧でき、誤編集ボタンが出ないこと。
- 一般部員・折衝担当・OB・`viewer` は、自分が非所属のナンバーが一覧に出ず `/numbers/[id]` 直アクセスも 404 で拒否されること（DB 直クエリ含む）。
- `/number-cal` でナンバーとジャンル練が整理され、次回予定・人数・空きコマ申請分が一目で分かること。
- `/numbers/[id]` で初期設定ステップと空きコマ連携・出欠表が迷わず使えること。

#### F-5. リスクと対策
| リスク | 影響 | 対策 |
|---|---|---|
| RLS 拡張時に `is_coordinator_or_above()` を誤って使うと折衝・`viewer` にも非公開ナンバーが見えてしまう | ナンバー秘匿要件に違反 | 必ず **`public.app_role() = 'admin'`** のみを指定し、`viewer`（厳格読取ロール含む）や一般 `coordinator` には開放しないテストを追加 |
| ナンバー数・練習数が増えた際に `/number-cal` 一覧で追加クエリ（N+1）が増える | 画面表示の遅延 | 次回予定・出欠サマリ・人数をサーバー側でまとめて並列フェッチする |

---

### G. ヒントボタン（右上 `?`）のピクトグラム・UI概形によるビジュアル直感化

#### G-1. 要件
- 現行の `components/HelpButton.tsx` は 11項目のテキストアコーディオンと 8項目の文章用語集（約290行の文章羅列）で構成されており、開いても文章量が多く読む気が起きない課題がある。
- 文章を長々と読ませるのではなく、**ピクトグラム・実際のボタン風パーツ・ミニチュアの画面概形図（ワイヤーフレーム）を中心に並べ、「見れば何をする画面・機能かが1〜2秒で直感的に分かる」ビジュアルヘルプ** へ刷新する。
- `AGENTS.md` の文言方針（「見れば分かることを文で繰り返さない」「不要な補助ラベルや説明を足さない」）を厳守しつつ、支援技術向けの `aria-label` / `sr-only` は欠かさず維持する。

#### G-2. 画面の変更案 (`components/HelpButton.tsx`)
1. **開いている画面への自動連動フォーカス**:
   - `usePathname()` で現在のルート（ホーム `/`、ナンバー `/number-cal`・`/numbers/[id]`、練習場所鍵 `/keys/room`、部室鍵 `/keys/club-key`、日程調整 `/schedule`、折衝 `/coordinator`、利用履歴 `/history` 等）を判定し、**まず今開いている画面に対応するビジュアルカードを展開表示** する。他画面のガイドは上部アイコンチップから即座に切り替えられる。
2. **ピクトグラム・ボタン・UI概形による図解カード設計**:
   - **ホーム・カレンダーのカード**:
     - 実物と同じミニチュア切替 `[一覧 | 時間 | 部屋]` の概形＋「色付き実線ブロック＝練習」「点線空きブロック→タップ＝申請」のミニ部屋グリッド図解。
     - 色とマークのアイコン凡例（公式練・スタ練・ナンバー練・締切・イベント）。
   - **空きコマ申請のカード**:
     - `🎵 ジャンル練`（`自分の1・2・3ジャン` チップ表示図） と `🕺 ナンバー練`（`所属のみ / 外部には団体名非公開 🔒` アイコン図）の2択ビジュアル比較カード。
   - **出欠と共有メモのカード**:
     - 実ボタン形の `[出席] [遅刻] [早退] [欠席]` プレビュー＋「`授業・バイト…` 理由チップ」＋「`📝 メモ（誰でも書ける・編集者名つき）`」のミニカード概形。
   - **練習場所の開閉・部室鍵のカード**:
     - `🔓 開けた ↔ 🔒 閉めた（8秒取消バー）` のトグル図解と、`👤 前所持者 ──🔑──▶ 👤 現所持者` のリレーバトン概形図。
   - **日程調整・折衝フローのカード**:
     - `○ 出れる / △ 相談 / × 無理` ピクトグラム＋「①予約 → ②募集 → ③集計 → ④自動割振 → ⑤確認 → ⑥公開」の6連ミニ矢印フロー図。
3. **実操作・ツアーへの1タップ導線**:
   - 各カード下部に **「この画面の使い方ツアーを開始」**（`Tour.tsx` 呼び出し）や設定ショートカット（カレンダー購読・通知設定等）のアクションボタンを配置し、「読む」から「動かして理解する」へ繋げる。

#### G-3. データモデルの変更案
- **なし**（フロントエンドUIコンポーネントの刷新のみ）。

#### G-4. 受け入れ基準
- 11本の長文テキストリストが廃止され、すべての主要画面・機能に対してピクトグラム／ミニUI部品／概形図で直感的に操作・ルールを把握できるカードが表示されること。
- 現在開いているページに応じたカードが自動で初期表示されること。
- ライトモード・ダークモードの双方で図解の配色が視認でき、スクリーンリーダー用の `aria-label` / `sr-only` が保持されていること。

#### G-5. リスクと対策
| リスク | 影響 | 対策 |
|---|---|---|
| 固定スクリーンショット画像（PNG等）を貼るとUI変更のたびに陳腐化し、ダークモードで浮く | メンテナンス負債・視認性低下 | 画像ファイルではなく **インライン SVG ピクトグラム＋アプリのテーマトークンを使った軽量 HTML/CSS ミニチュア部品** で概形を描画し、UI変更・ダークモードに自動追従させる |

---

### H. 施設利用履歴・鍵連絡・練習場所開閉画面の視認性改善（脱・単調リスト）

#### H-1. 要件
- 現行の **練習場所の開閉連絡（`/keys/room`：`RoomStatusBoard` + `BoardMessages` + `KeysHistory`）**、**部室の鍵連絡（`/keys/club-key`：`ClubKeyBoard` + `BoardMessages` + `KeysHistory`）**、および新規提案の **施設利用履歴（`/history`）** において、情報が単調な文字リストになっており「今の全体状況・誰が持っているか・部屋ごとの連絡・時系列の流れ」を一目で把握しにくい課題を解消する。
- なお、急いでいる練習直前・退出直後に迷わない **1タップ操作と8秒取消トースト・全員Push通知の安全性** は損なわないこと。

#### H-2. 画面の変更案
1. **練習場所の開閉連絡 (`/keys/room`) の改善**:
   - **上部ステータス要約バー**: `🔓 開錠中 〇室 / 📅 本日予定 〇室`（前日から閉め忘れがある場合は赤い警告チップで先頭強調）を一目で表示。
   - **建物別（`rooms.section`）グルーピング＋統合カード**: 「7号館」「フレスコ」「講堂・その他」のように建物見出しで整理し、各部屋カードに「`🔓 開` / `🔒 閉` ステータスバッジ・最終操作者・更新時刻（〇分前）・その部屋宛て最新連絡1行・トグルボタン」をまとめて配置（開錠中カードは背景色で識別）。
   - **インライン連絡欄（別シート隠し解消）＋部屋タグ・定型チップ**: 現行の「1行ボタンから別モーダルを開かないと読めない」UIを改め、直近2〜3件の連絡を吹き出し形式でそのまま画面表示。投稿フォームに任意の **部屋指定チップ（例: `#練習室1`）** と **ワンタップ定型文（`警備室に返却済` `次の団体へ引継` `戸締り・空調確認済`）** を追加。
   - **ビジュアル開閉タイムライン (`KeysHistory.tsx` 改修)**: 文字だけの羅列を廃止し、時刻軸に沿って色分けバッジ（`🔓 開錠` 緑系 / `🔒 施錠` グレー系）・部屋チップ・操作者・メモが並ぶカードタイムラインにし、部屋チップで絞り込めるようにする。
2. **部室の鍵連絡 (`/keys/club-key`) の改善**:
   - **バトンパス（リレー）視覚カード**: 現行の名前文字表示から、**`[前の所持者] ──🔑──▶ [現在の所持者（取得時刻・経過時間）]`** のビジュアルカードへ刷新し、いつ誰から受け取ったかが即座に見えるようにする。
   - **吹き出し連絡欄＋定型アクションチップ**: リレーカード直下に直近の連絡メッセージを直接表示し、`部室に置きました` `持ち帰ります` `練習場所へ持っていきます` の1タップ入力チップで連絡の手間を減らす。
   - **日付見出し付き受け渡しタイムライン (`KeysHistory.tsx` 改修)**: 日付セパレータ＋イニシャルアバターアイコン＋各人の保持時間バッジ付きのリレータイムラインに変更する。
3. **施設利用履歴 (`/history` — 要件 E と一体設計)**:
   - **ビュー切替セグメント（脱・単調一覧）**:
     1. **`集計グラフ`**: ジャンル別・ナンバー別の利用コマ数／時間（横棒グラフ比較）＋部屋ごとの利用／空き時間バー。
     2. **`部屋×時間マトリクス / カレンダー`**: 日付や部屋を行列に並べ、公式練・ジャンル練・ナンバー練の色ブロックで時間帯占有を可視化。
     3. **`明細タイムライン`**: 日付見出しごとに種別チップ・部屋・時間・団体名・申請者・メモを整列したカードタイムライン（＋CSV出力ボタン）。
   - 上部には「月切替・建物チップ・利用区分チップ・団体検索」を配置し、どのビューでも共通の絞り込みが効くようにする。

#### H-3. データモデルの変更案
- **`public.board_messages` への任意部屋紐付け追加（新規マイグレーション）**:
  - `room_id smallint references public.rooms(id) on delete set null` を追加（`scope = 'room'` 投稿時のみ指定可。NULL＝全体連絡も従来どおり可）。
  - これにより、特定の部屋に関する連絡（「練習室1の鍵は警備室へ返却済み」など）をその部屋のカード上とタイムラインの双方に直結して表示できる。
- 既存の `room_status_logs`（`0031`）と `club_key_holders`（`0007`）には変更不要（そのまま取得してタイムライン・保持時間計算に活用できる）。

#### H-4. 受け入れ基準
- `/keys/room` で建物ごとに部屋の開錠状態・最新連絡・開錠中件数が一目で分かり、連絡欄の最新メッセージを開いた直後に読め、部屋タグと定型チップで投稿できること。
- `/keys/club-key` で「前所持者 → 現所持者（保持時間）」と最近の連絡・受け渡し履歴が視覚タイムラインで確認できること。
- 開錠／施錠・「所持中に変更」の1タップ操作と8秒取消トースト・Push通知の既存挙動が維持されること。
- `/history` で集計グラフ・マトリクス・タイムラインの3視点で施設利用状況を振り返れること。

#### H-5. リスクと対策
| リスク | 影響 | 対策 |
|---|---|---|
| 情報を画面に並べすぎるとモバイル画面で鍵トグルボタンが下に押し下げられる | 急いで鍵を操作したい部員が迷う | 最上部に常に「要約ステータス＋本日の操作ボタン（または開錠中の部屋）」を配置し、タイムラインや全履歴は下部に折りたたまずも整理された2段目以降へ配置 |
| 大量履歴の描画負荷 | モバイルブラウザのスクロール遅延 | 鍵履歴は直近表示＋「さらに読み込む」、施設利用履歴は月単位のページング・事前集計を適用 |

---

## 3. 残りの確認事項（承認前に決める必要がある項目一覧）

初回レビューにて決定いただいた項目（本番URL維持、iOSアプリ一旦保留、移行後のパスワード完全廃止、パスキー有効期限の導入、空きコマ申請資格＝自分の1〜3ジャン/所属ナンバー、ナンバー名のメンバー外秘匿＋3役全ナンバー閲覧、コマメモ長文対応＋現役全員編集＋編集者名表示）は**第2章へすべて反映済み**である。

実装開始前に確認が必要な残りの論点は以下の **5点** に絞られる（確認事項 2〜5 は提案値で問題なければそのまま一括承認いただける）。

| ID | 対象 | 確認いただきたい内容 | 提案値（デフォルト案）・判断ポイント |
|---|---|---|---|
| **`[共通-1]`** | DB状況 | **本番 Supabase のマイグレーション適用状況の確認** | 実装PRの前提確認として、本番 DB が `0019` のままか `0020`〜`0031` が適用済みかを、**付録Aの読み取り専用SQL（3本）** を実行して結果をご共有いただきたい。 |
| **`[A-3']`** | ログイン | **パスキーと再登録リンクの有効期限日数、および復旧時の旧鍵扱い** | 以下の提案案でよいか：<br>① **パスキー有効期限**: **登録から365日（1年間）**（期限30日前から更新案内）<br>② **1回限り再登録リンクの有効期限**: **発行から24時間**<br>③ **再登録時の旧鍵**: 紛失・乗っ取り対策として「リンク発行または再登録完了時に既存の古いパスキーをすべて削除する（既定ON・再登録完了時に実施）」でよいか。 |
| **`[B-3]`** | 空きコマ | **申請した練習の他部員カレンダー表示・出欠・`.ics` 連動** | 以下の提案案でよいか：<br>① 空きコマで申請されたジャンル練・ナンバー練は、対象ジャンル／所属ナンバーメンバーの **「自分の予定」・購読 `.ics`・出欠管理（遅刻/欠席入力）に自動連動** させる。<br>② 対象外の部員には「部屋」ビューで常に表示（「一覧」「時間」ビューは表示フィルタON時に表示。ナンバー名は非メンバーには `"ナンバー練"` と伏せる）。 |
| **`[B-4]`** | 空きコマ | **本番DBに既存の旧 `claims` データがある場合の移行扱い** | 付録Aのクエリ2で確認した上で：<br>過去分は履歴整合性のため「旧申請」区分として保持し、もし未来日の旧申請が存在する場合は、移行前に折衝・3役が確認して新区分（ジャンル練／ナンバー練）へ再登録する方針でよいか。 |
| **`[E-1]`** | 利用履歴 | **施設利用履歴（`/history`）の閲覧可能ロールと対象範囲** | ① 閲覧ロールは **現役部員全員可（非所属ナンバー名は `"ナンバー練"` に秘匿し、メンバーと3役のみ実名表示。折衝担当も非所属ナンバーは `"ナンバー練"`）** にするか、**折衝・3役のみ閲覧可** にするか。<br>② 対象はサークル確保施設（公式練 `slots` ＋空き申請 `claims`）のみとする案でよいか。 |

---

## 4. 実装 PR の分割計画（順番と範囲）

変更の影響範囲とリスクを最小化するため、1PR＝1機能の単位で `develop` 宛ての小さな PR に分割する。  
**目標時期が「2027年1月20日ごろ」である D（割り振り自動化の分かりやすさ）と C（メモ・理由）および DB 前提確認を最優先（PR 1〜3）に配置し、UI改善（G・F）・空きコマ・鍵/履歴・認証（B・H・E・A）を段階的に実装する。**

| 順 | ブランチ / PR | 対象 | 主な変更内容とファイル範囲 | DB変更 | 前提・依存 | 時期目安 |
|---|---|---|---|---|---|---|
| **事前** | *(作業手順)* | 現状DB同期 | 本番DBが `0020`〜`0031` 未適用の場合、オーナーが順次マイグレーションを適用（`C-1` 出欠理由・`D` 日程調整DBが本番で有効になる） | 既存 `0020`〜`0031` 適用 | `[共通-1]` 確認 | 承認直後〜1月上旬 |
| **PR 1** | `feat/slot-memo-and-editor` | **C** | `slots.note` 上限1,000字化、`note_updated_by` / `note_updated_at` 追加、現役全員編集用 `update_slot_note` RPC、`AttendanceSheet` / `DayBoard` / `ics.ts` 等への表示＆編集UI追加 | **あり**（`slots` 列＋CHECK＋RPC） | 本承認 | 1月上旬 |
| **PR 2** | `feat/coordinator-flow-and-rules` | **D-1** | `/coordinator` の6段階進行バー・2種の「公開」ボタン区別・割り振りルール図解 `?` シート＋`docs/scheduling-rules.md` 追加 | なし | `[共通-1]`（`0028`適用） | 〜1月中旬 |
| **PR 3** | `feat/scheduling-explainability` | **D-2** | `lib/scheduling/plan.ts` 根拠データ算出＋`ScheduleClient.tsx` 各コマタップ時の「なぜこのジャンルか」全9ジャンル比較・制約理由モーダル | なし | PR 2 | **〜2027/1/20** |
| **PR 4** | `feat/visual-help-sheet` | **G** | `components/HelpButton.tsx` 刷新：現在画面連動フォーカス・ピクトグラム＆ミニUI概形カード・ワンタップツアー導線 | なし | なし | 1月下旬 |
| **PR 5** | `feat/showcase-ui-and-admin-numbers` | **F** | `sel_numbers` 等の3役閲覧 RLS 拡張、`/number-cal` セグメント整理＋3役全ナンバー一覧＋ジャンル練カード強化、`/numbers/[id]` 3ステップ進行バー＋閲覧専用モード | **あり**（RLS SELECT 拡張） | 本承認 | 1月下旬〜2月 |
| **PR 6** | `feat/claims-schema-and-form` | **B-1** | `claims` スキーマ刷新（1〜3ジャン限定／所属ナンバー限定 RLS、`(date, room_id, timerange)` 排他、`slots` 重複禁止、3役用 `claim_number_snapshots`）＋ `ClaimSheet.tsx` | **あり**（`claims` / `slots` / 新テーブル） | `[B-4]` 確認 | 2月 |
| **PR 7** | `feat/claims-calendar-visibility` | **B-2 / F** | 申請済みジャンル練・ナンバー練の他部員カレンダー表示（非メンバーへ `"ナンバー練"` 秘匿）、`/number-cal`・`/numbers/[id]` 統合、予定/`.ics`/出欠連動 | RLS微調整の可能性 | PR 5, PR 6, `[B-3]` | 2月 |
| **PR 8** | `feat/keys-boards-visual-timeline` | **H** | `/keys/room`（建物別整理・部屋タグ・定型チップ・開閉タイムライン）と `/keys/club-key`（バトンパスカード・吹き出し連絡・受け渡しタイムライン）、`board_messages.room_id` 追加 | **あり**（`board_messages` 列追加） | 本承認 | 2月〜 |
| **PR 9** | `feat/facility-usage-history` | **E / H** | 施設利用履歴 RPC（団体名秘匿ルール準拠）＋ `/history`（集計横棒グラフ／日×部屋マトリクス／日付別タイムライン＋CSV出力） | **あり**（集計/取得 RPC） | PR 6, `[E-1]` | 2月〜 |
| **PR 10** | `feat/passkey-auth` | **A-1** | Googleログイン撤去、Supabase Passkeys（`RP ID = dance-finalflash-portal.vercel.app`）、`/signup`・`/login`（併用期）・`/settings`・`/admin` パスキー管理と有効期限表示 | なし（Dashboard設定のみ。`@supabase/ssr` 検証） | 本承認 | PR 9前後 |
| **PR 11** | `feat/passkey-recovery-and-expiry` | **A-2** | `passkey_recovery_links` テーブル・`/admin` 1回限りリンク＆QR発行・`/recover`（GET無消費・POST消費）・パスキー有効期限チェックと更新/期限切れ制御 | **あり**（`passkey_recovery_links` 新設） | PR 10, `[A-3']` | PR 10後 |
| **PR 12** | `chore/remove-password-login` | **A-3** | 全員移行完了後のパスワードログインUI・`api/auth/login`・仮パスワード発行機能の完全廃止 | なし | PR 11・全員移行完了 | 全員移行後 |

> [!NOTE]
> DB変更を伴う PR（PR 1, 5, 6, 7, 8, 9, 11）の本番反映は、**① オーナーが本番 Supabase へマイグレーション適用 → ② Vercel 本番デプロイ（`develop → main` マージ）** の順序を厳守する（`SPEC.md` §2.2 / §13.5）。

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

## 付録B: パスキー導入時に必要な Supabase Dashboard 手動設定（実装 PR 10 時点）

本番プロジェクトを直接変更する作業は開発エージェント側では行わず、PR 10 実装時に以下の設定手順をオーナーへ渡して実施いただく。

1. **Authentication → Providers → Google**: 無効化（OAuth 設定の削除）。
2. **Authentication → Sign In / Up**: `"Allow new users to sign up"` OFF、`"Confirm email"` OFF を維持（`/api/auth/signup` が service role で作成するため）。
3. **Authentication → Passkeys**:
   - `Enable Passkey authentication` を ON。
   - `Relying Party Display Name`: `Final Flash Calendar`
   - `Relying Party ID`: `dance-finalflash-portal.vercel.app`
   - `Relying Party Origins`: `https://dance-finalflash-portal.vercel.app`
