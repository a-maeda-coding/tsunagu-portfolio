# DB設計

## 1. 概要

本ドキュメントは、ACP支援アプリMVPにおけるデータベース設計の正本として使用する。

本アプリでは、本人との実際の対話はアプリ外で行い、AIは家族に対する会話前支援・会話後整理を担当する。
DB設計では、以下を重視する。

- 本人のことばを一次情報として大切に扱う
- AIの初期出力をそのまま正式記録にしない
- Human-in-the-loop（人による確認・修正）を正式保存前に必須とする
- 本人の過去のことばを書き換えず、時系列で新しい記録として蓄積する
- 一時データと正式記録を明確に分離する
- 誤登録時は内容を書き換えず、会話単位で取消する
- 取消済み記録を今後のAI会話提案へ再利用しない
- 保存失敗時にも、家族が入力した内容を失わない
- 重要な正式記録を不用意に物理削除しない

---

## 2. DB設計方針

### 2.1 使用DB

- PostgreSQL

### 2.2 ID

- `users（ユーザー）`
- `persons（本人）`
- `conversation_sessions（途中会話）`
- `conversation_records（正式な会話記録）`
- `acp_records（ACP記録）`

の主キーにはUUIDを使用する。

`acp_themes（ACPテーマ）`、`acp_items（ACP項目）` は固定マスタのため、`SMALLINT` を使用する。

> UUIDの具体的な生成方法（Backend生成 / DB生成）は実装時に確定する。

### 2.3 日時

日時カラムには `TIMESTAMPTZ（タイムゾーン付き日時）` を使用する。

- DB / Backendではタイムゾーンを意識した日時として扱う
- ユーザー表示時は日本時間（JST）へ変換する

日時カラムを持つテーブルでは、以下を論理要件とする。

- `created_at` はレコード作成時に必ず設定する
- `updated_at` を持つテーブルでは、作成時に設定し、レコード更新時に更新する

値の設定をBackend側・DB側のどちらで実装するか、DBデフォルト、具体的なSQLAlchemy定義・`server_default` 等はBackend実装時に決定する。日時カラムを持たないテーブルへ新たに追加する方針ではない。

### 2.4 固定選択値

PostgreSQL native ENUMは使用しない。

固定選択値は以下の方針で管理する。

- FastAPI / Python側：Enum
- PostgreSQL側：`VARCHAR + CHECK制約`

対象：

- `persons.relationship（利用者との関係）`
- `acp_items.item_type（項目種別）`
- `conversation_sessions.current_stage（現在の段階）`
- `acp_records.category（分類）`

JSONB内部の一時データにはDB CHECK制約を設けず、Pydantic / FastAPI側で検証する。

---

## 3. ACP支援アプリとしての記録設計原則

### 3.1 本人のことばを上書きしない

本人の気持ちや考えは変化し得ることを前提とし、過去の正式記録は原則UPDATEしない。

例：

```text
9/20
「できれば家で暮らしたいかな」

11/3
「今は施設でもいいかなと思ってる」
```

11/3の記録によって9/20の記録を書き換えず、新しい会話記録として追加する。

### 3.2 正式保存前に家族が確認する

AI整理結果は最終記録ではない。

```text
振り返り原文
↓
AI整理
↓
家族が確認・修正・分類変更・除外
↓
最終確認
↓
正式保存
```

Human-in-the-loopを正式保存の前提とする。

### 3.3 誤登録は編集ではなく取消

正式保存後の会話記録・ACP記録は原則編集しない。

誤登録時は `conversation_records.invalidated_at（取消日時）` を設定し、会話単位で論理的に無効化する。

### 3.4 取消済み記録はAIへ再利用しない

取消済み会話に紐づく `person_words（大切なことば）` は以下から除外する。

- 通常の記録一覧
- 最近の「大切なことば」
- 過去の「大切なことば」選択候補
- 会話提案AIへの入力

---

## 4. ER図

以下はACP領域の7テーブル。採用済みの決済3テーブルと関連は16.2節のER図・制約を併用する。

```mermaid
erDiagram
    USERS ||--o{ PERSONS : "has"
    ACP_THEMES ||--o{ ACP_ITEMS : "has"

    PERSONS ||--o| CONVERSATION_SESSIONS : "has active draft"
    ACP_ITEMS ||--o{ CONVERSATION_SESSIONS : "selected item"
    ACP_RECORDS |o--o{ CONVERSATION_SESSIONS : "selected past record (optional)"

    PERSONS ||--o{ CONVERSATION_RECORDS : "has"
    ACP_ITEMS ||--o{ CONVERSATION_RECORDS : "selected item"

    CONVERSATION_RECORDS ||--o{ ACP_RECORDS : "contains"

    USERS {
        uuid id PK
        varchar firebase_uid UK
        timestamptz created_at
    }

    PERSONS {
        uuid id PK
        uuid user_id FK
        varchar display_name
        varchar relationship
        timestamptz created_at
        timestamptz updated_at
    }

    ACP_THEMES {
        smallint id PK
        varchar code UK
        varchar name
        smallint sort_order UK
    }

    ACP_ITEMS {
        smallint id PK
        smallint theme_id FK
        varchar code UK
        varchar name
        varchar item_type
        smallint sort_order
    }

    CONVERSATION_SESSIONS {
        uuid id PK
        uuid person_id FK
        smallint selected_item_id FK
        text trigger
        uuid selected_past_record_id FK
        text opening_phrase
        jsonb follow_up_phrases
        text conversation_note
        jsonb draft_candidates
        varchar current_stage
        timestamptz created_at
        timestamptz updated_at
    }

    CONVERSATION_RECORDS {
        uuid id PK
        uuid source_session_id UK
        uuid person_id FK
        smallint selected_item_id FK
        text conversation_note
        text opening_phrase
        jsonb follow_up_phrases
        timestamptz invalidated_at
        timestamptz created_at
    }

    ACP_RECORDS {
        uuid id PK
        uuid conversation_record_id FK
        varchar category
        text text
        smallint sort_order
    }
```

### ER図上の注意

`conversation_sessions.selected_past_record_id` は、`acp_records.id` を参照するNULL可のFKである。1つのsessionが選択できる過去記録は0または1件とする。選択対象を `person_words` に限定する条件は、13章の他の利用条件とともにAPI側でValidationする。

`conversation_records.source_session_id（元の途中会話ID）` は、`conversation_sessions.id` だった値を保持するが、**FKにはしない**。

正式保存成功後に元の `conversation_sessions（途中会話）` を削除するためである。

`source_session_id` は元レコード参照ではなく、同一保存処理を識別し二重保存を防止するために使用する。

---

## 5. テーブル一覧

以下のACP領域に加え、`user_plan_states`・`payment_purchases`・`stripe_webhook_events` を16.2節に定義する。

| テーブル | 日本語 | 役割 |
|---|---|---|
| `users` | ユーザー | アプリを利用する家族側アカウント |
| `persons` | 本人 | ACPについて会話する対象者 |
| `acp_themes` | ACPテーマ | 6テーマの固定マスタ |
| `acp_items` | ACP項目 | ①〜④の小項目、⑤⑥のSTEPを共通管理 |
| `conversation_sessions` | 途中会話 | 正式保存前の編集可能・再開可能な下書き |
| `conversation_records` | 正式な会話記録 | 家族が最終確認して保存した1回の会話 |
| `acp_records` | ACP記録 | 大切なことば・家族の気づき |

---

## 6. 各テーブル定義

### 6.1 `users（ユーザー）`

| カラム | 日本語 | 型 | NULL | 制約・補足 |
|---|---|---|---|---|
| `id` | ユーザーID | UUID | 不可 | PK |
| `firebase_uid` | FirebaseユーザーID | VARCHAR | 不可 | UNIQUE |
| `created_at` | 作成日時 | TIMESTAMPTZ | 不可 | |

#### 方針

- メールアドレス・パスワードはFirebase Authentication側で管理する
- PostgreSQLへ重複保存しない
- MVPではユーザー削除APIを作成しない
- 決済・無料対象の保持要件は16.1節。物理テーブル・カラム・制約は16.2節に定義する

---

### 6.2 `persons（本人）`

| カラム | 日本語 | 型 | NULL | 制約・補足 |
|---|---|---|---|---|
| `id` | 本人ID | UUID | 不可 | PK |
| `user_id` | ユーザーID | UUID | 不可 | FK → `users.id`, ON DELETE RESTRICT |
| `display_name` | 呼び名 | VARCHAR | 不可 | 編集可 |
| `relationship` | 利用者との関係 | VARCHAR | 不可 | CHECK制約 |
| `created_at` | 登録日時 | TIMESTAMPTZ | 不可 | |
| `updated_at` | 更新日時 | TIMESTAMPTZ | 不可 | プロフィール修正時に更新 |

#### `relationship（利用者との関係）`

許可値：

- `mother（母）`
- `father（父）`
- `spouse（配偶者）`
- `other（その他）`

#### 方針

- `display_name（呼び名）` と `relationship（利用者との関係）` は誤登録訂正のため編集可能
- `id` / `user_id` は変更不可
- 別人の情報へ変更するためには使用しない
- 本人削除はMVP対象外
- 生年月日・年齢・健康状態等はMVPでは保存しない
- 1利用者の本人登録枠は無料プラン1名・つなぐプラス最大3名とする
- プラン別上限の制御はDBトリガーではなくFastAPI側で行い、人数確認と登録の競合を制御して同時登録でも上限を超えない
- 有料期間終了後の既存2・3人目は削除しない。無料対象1名の選択と閲覧対象の切り替えは別の情報として扱う
- 初回登録本人を無料対象とすること、選択固定・再購入・期間終了後の再選択を保証する。保持要件は16.1節、具体的な保存先・制約は16.2節

---

### 6.3 `acp_themes（ACPテーマ）`

| カラム | 日本語 | 型 | NULL | 制約・補足 |
|---|---|---|---|---|
| `id` | テーマID | SMALLINT | 不可 | PK |
| `code` | テーマコード | VARCHAR | 不可 | UNIQUE |
| `name` | テーマ名 | VARCHAR | 不可 | |
| `sort_order` | 表示順 | SMALLINT | 不可 | CHECK `sort_order >= 1`, UNIQUE |

6テーマを固定マスタとして保持する。
本番固定マスタの初期値は6.8に定義する。

---

### 6.4 `acp_items（ACP項目）`

①〜④の小項目と⑤⑥のSTEPを共通管理する。
本番固定マスタの初期値は6.8に定義する。

| カラム | 日本語 | 型 | NULL | 制約・補足 |
|---|---|---|---|---|
| `id` | ACP項目ID | SMALLINT | 不可 | PK |
| `theme_id` | テーマID | SMALLINT | 不可 | FK → `acp_themes.id`, ON DELETE RESTRICT |
| `code` | 項目コード | VARCHAR | 不可 | UNIQUE |
| `name` | 小項目／STEP名 | VARCHAR | 不可 | |
| `item_type` | 項目種別 | VARCHAR | 不可 | CHECK制約 |
| `sort_order` | 表示順 | SMALLINT | 不可 | CHECK `sort_order >= 1` |

#### `item_type（項目種別）`

- `subtopic（小項目）`
- `step（STEP）`

#### 制約

同一テーマ内で表示順が重複しないようにする。

```text
UNIQUE(theme_id, sort_order)
```

#### 方針

- AIが生成する具体的な質問文は、`acp_items` などの固定マスタへは保存しない
- ⑤⑥のSTEPは会話前ガイドであり、完了／未完了を管理しない

ユーザーへ実際に提示したAI会話提案は、既存仕様どおり `conversation_sessions.opening_phrase` / `conversation_sessions.follow_up_phrases` へ保存し、正式保存時には `conversation_records.opening_phrase` / `conversation_records.follow_up_phrases` にも保存する。

---

### 6.5 `conversation_sessions（途中会話）`

正式保存前の、編集可能・再開可能な下書き。

本人1人につき最大1件とする。

| カラム | 日本語 | 型 | NULL | 制約・補足 |
|---|---|---|---|---|
| `id` | 途中会話ID | UUID | 不可 | PK |
| `person_id` | 本人ID | UUID | 不可 | FK → `persons.id`, UNIQUE, ON DELETE RESTRICT |
| `selected_item_id` | 選択した小項目／STEP ID | SMALLINT | 不可 | FK → `acp_items.id`, ON DELETE RESTRICT |
| `trigger` | 今回のきっかけ | TEXT | 可 | 任意入力 |
| `selected_past_record_id` | 選択した過去の大切なことばID | UUID | 可 | FK → `acp_records.id`, ON DELETE RESTRICT |
| `opening_phrase` | AIが提示した話しかけ方 | TEXT | 不可 | |
| `follow_up_phrases` | AIが提示した次の一歩 | JSONB | 不可 | 空配列 `[]` 可 |
| `conversation_note` | 会話後の振り返り原文 | TEXT | 可 | 正式保存時は必須 |
| `draft_candidates` | 確認・修正中の整理候補 | JSONB | 可 | 一時データ |
| `current_stage` | 現在の段階 | VARCHAR | 不可 | CHECK制約 |
| `created_at` | 作成日時 | TIMESTAMPTZ | 不可 | |
| `updated_at` | 更新日時 | TIMESTAMPTZ | 不可 | |

#### `current_stage（現在の段階）`

- `proposal（会話提案）`
- `reflection（振り返り入力）`
- `review（AI整理結果の確認・修正）`
- `confirmation（最終確認）`

#### `conversation_note（振り返り原文）` のNULL

`NULL可` は「家族入力が任意」という意味ではない。

画面11など、まだ会話後の振り返り自体が存在しない処理段階があるためNULLを許可する。

正式保存時には必須とする。

#### `draft_candidates（確認・修正中の整理候補）`

MVPではJSONBで保持する。

概念例：

```json
[
  {
    "draft_id": "550e8400-e29b-41d4-a716-446655440000",
    "text": "できれば家で暮らしたいかな",
    "category": "person_words",
    "include_in_record": true
  }
]
```

JSONスキーマ・Validationは `api-design.md` の確定済み仕様に従う。各候補は以下を持つ。

- `draft_id`：UUID形式。AI生成候補はBackend、手動追加候補はFrontendで生成し、同一配列内で重複させない
- `text`：候補文
- `category`：`person_words` / `family_insight` / `uncertain`
- `include_in_record`：正式記録に残すかを表すboolean

`draft_candidates = null` は未生成、`draft_candidates = []` は正常な候補0件を表す。厳密なValidationはFastAPI / Pydanticで行い、JSONB内部へDB CHECK制約を設けない既存方針を維持する。

`draft_candidates` は正式記録ではなく一時データである。
正式保存成功後は `conversation_sessions` 自体を削除するため、JSONBも残さない。

---

### 6.6 `conversation_records（正式な会話記録）`

家族が最終確認して保存した「1回の会話」の正式記録。

| カラム | 日本語 | 型 | NULL | 制約・補足 |
|---|---|---|---|---|
| `id` | 会話記録ID | UUID | 不可 | PK |
| `source_session_id` | 元の途中会話ID | UUID | 不可 | UNIQUE、FKにはしない |
| `person_id` | 本人ID | UUID | 不可 | FK → `persons.id`, ON DELETE RESTRICT |
| `selected_item_id` | 選択した小項目／STEP ID | SMALLINT | 不可 | FK → `acp_items.id`, ON DELETE RESTRICT |
| `conversation_note` | 会話後の振り返り原文 | TEXT | 不可 | 正式保存時必須 |
| `opening_phrase` | AIが提示した話しかけ方 | TEXT | 不可 | 会話提案のスナップショット |
| `follow_up_phrases` | AIが提示した次の一歩 | JSONB | 不可 | 空配列可 |
| `invalidated_at` | 取消日時 | TIMESTAMPTZ | 可 | NULL = 有効 |
| `created_at` | 記録日時 | TIMESTAMPTZ | 不可 | 正式保存日時 |

#### 持たないデータ

- `updated_at（更新日時）`
- `conversation_date（実際の会話日）`
- `theme_id（テーマID）`
- `trigger（今回のきっかけ）`
- `selected_past_record_id（参照した過去記録ID）`

テーマは以下の経路で取得する。

```text
conversation_records.selected_item_id
↓
acp_items.theme_id
↓
acp_themes
```

#### `source_session_id（元の途中会話ID）`

冪等性のために使用する。

- UUID
- NOT NULL
- UNIQUE
- FKにはしない

同じ途中会話から正式記録を複数作成できないようにする。

---

### 6.7 `acp_records（ACP記録）`

正式保存された以下を保持する。

- 大切なことば
- 家族の気づき

| カラム | 日本語 | 型 | NULL | 制約・補足 |
|---|---|---|---|---|
| `id` | ACP記録ID | UUID | 不可 | PK |
| `conversation_record_id` | 会話記録ID | UUID | 不可 | FK → `conversation_records.id`, ON DELETE RESTRICT |
| `category` | 分類 | VARCHAR | 不可 | CHECK制約 |
| `text` | 記録内容 | TEXT | 不可 | 家族確認済み |
| `sort_order` | 表示順 | SMALLINT | 不可 | CHECK `sort_order >= 1` |

#### `category（分類）`

正式保存できるのは以下のみ。

- `person_words（大切なことば）`
- `family_insight（家族の気づき）`

正式DBには以下を保存しない。

- `uncertain（AIでは判断できない）`
- `source_type（情報源種類）`
- AI初期分類
- AI初期候補

#### 表示順制約

```text
UNIQUE(conversation_record_id, sort_order)
```

同じ会話内で同一の表示順が重複することを防止する。

#### 持たないデータ

- `created_at`
- `updated_at`
- `invalidated_at`
- `theme_id`
- `selected_item_id`

記録日時・テーマ・項目・取消状態は親の `conversation_records（正式な会話記録）` から取得する。

1件の `conversation_record` に対して `acp_records` は0件以上とする。

振り返り原文のみを正式保存するケースも正常な状態とする。

---

### 6.8 ACP固定マスタ初期データ

`acp_themes` および `acp_items` はMVPで使用する固定マスタとする。
本節を本番マスタ値の正本とし、本番実装時のseed等では、本節に定義した名称・code・item_type・sort_orderを基準とする。
PoC資料は検証用資料であり、本番マスタ値の正本とはしない。

#### `acp_themes`：6テーマ

| id | code | name | sort_order |
|---:|---|---|---:|
| 1 | `theme_1` | 大切にしていること・自分らしさ | 1 |
| 2 | `theme_2` | 気がかり・心配なこと | 2 |
| 3 | `theme_3` | これからの自分・これからやりたいこと | 3 |
| 4 | `theme_4` | これからの暮らし・過ごし方 | 4 |
| 5 | `theme_5` | 重い病気になったときに大切にしたいこと | 5 |
| 6 | `theme_6` | 信頼できる人・伝えておきたいこと | 6 |

`acp_themes.id`・`sort_order` は上記順とする。`code` は内部識別用であり、利用者向け画面には表示しない。

#### `acp_items`：全22項目

##### テーマ1｜大切にしていること・自分らしさ

| theme_id | code | name | item_type | sort_order |
|---:|---|---|---|---:|
| 1 | `theme_1_item_1` | 大切にしている時間や過ごし方 | `subtopic` | 1 |
| 1 | `theme_1_item_2` | 大切な人とのつながり | `subtopic` | 2 |
| 1 | `theme_1_item_3` | 自分らしいと感じること | `subtopic` | 3 |
| 1 | `theme_1_item_4` | 自分で決めたい・大切にしたいこと | `subtopic` | 4 |
| 1 | `theme_1_item_5` | 自分が担っている役割 | `subtopic` | 5 |

##### テーマ2｜気がかり・心配なこと

| theme_id | code | name | item_type | sort_order |
|---:|---|---|---|---:|
| 2 | `theme_2_item_1` | これから気がかりなこと | `subtopic` | 1 |
| 2 | `theme_2_item_2` | できなくなると困ること | `subtopic` | 2 |
| 2 | `theme_2_item_3` | 人に頼ることへの気がかり | `subtopic` | 3 |

##### テーマ3｜これからの自分・これからやりたいこと

| theme_id | code | name | item_type | sort_order |
|---:|---|---|---|---:|
| 3 | `theme_3_item_1` | これからやってみたいこと | `subtopic` | 1 |
| 3 | `theme_3_item_2` | これから楽しみにしていること | `subtopic` | 2 |
| 3 | `theme_3_item_3` | これからどんなふうに過ごしていきたいか | `subtopic` | 3 |

##### テーマ4｜これからの暮らし・過ごし方

| theme_id | code | name | item_type | sort_order |
|---:|---|---|---|---:|
| 4 | `theme_4_item_1` | 暮らしの中で守りたいこと | `subtopic` | 1 |
| 4 | `theme_4_item_2` | 手助けを受けるときに大切なこと | `subtopic` | 2 |
| 4 | `theme_4_item_3` | 過ごす場所で大切にしたいこと | `subtopic` | 3 |
| 4 | `theme_4_item_4` | 暮らしが変わったときに優先したいこと | `subtopic` | 4 |

##### テーマ5｜重い病気になったときに大切にしたいこと

| theme_id | code | name | item_type | sort_order |
|---:|---|---|---|---:|
| 5 | `theme_5_step_1` | 「もしものとき」について考えた経験 | `step` | 1 |
| 5 | `theme_5_step_2` | 重い病気になっても大切にしたいこと | `step` | 2 |
| 5 | `theme_5_step_3` | 自分らしく過ごすうえで大切なこと・つらいと感じる状態 | `step` | 3 |
| 5 | `theme_5_step_4` | 命の長さと過ごし方について大切にしたいこと | `step` | 4 |

##### テーマ6｜信頼できる人・伝えておきたいこと

| theme_id | code | name | item_type | sort_order |
|---:|---|---|---|---:|
| 6 | `theme_6_step_1` | 自分のことを分かっていてほしい人について考える | `step` | 1 |
| 6 | `theme_6_step_2` | その人に何を、どこまで伝えておきたいか | `step` | 2 |
| 6 | `theme_6_step_3` | 自分が話せないとき、どのように考えてほしいか | `step` | 3 |

#### codeとIDの扱い

- テーマのcode：`theme_1`〜`theme_6`
- 小項目のcode：`theme_{theme_id}_item_{sort_order}`（例：`theme_1_item_1`）
- STEPのcode：`theme_{theme_id}_step_{sort_order}`（例：`theme_5_step_1`）

`acp_items.id` はDB上のPKであり、小項目・STEPの意味を識別する業務上のcodeとは分離する。
本節では `theme_id`・`code`・`name`・`item_type`・`sort_order` を本番マスタの意味上の正本とし、`acp_items.id` の具体的な採番値は固定しない。
FrontendやAI処理は、特定の `acp_items.id` の数値そのものに意味を依存させない。seed実装時のPK採番方法はBackend実装時に決定する。

API ResponseはDBマスタの正式な `name` を返し、利用者向け画面でも正式名称を表示する。

#### 小項目・STEPの位置づけ

テーマ1〜4の小項目は、本人へそのまま提示する固定質問文ではなく、今回、本人のどのような想いや価値観について話すかを家族が選ぶための「会話の方向性」とする。
具体的な話しかけ方はAI会話提案で生成し、質問文そのものを `acp_items` の固定マスタへ保存しない既存方針を維持する。

テーマ5・6のSTEPは、会話を少しずつ深めるための基本ルートとし、以下を維持する。

- 完了管理しない
- 進捗管理しない
- 順番をシステム上強制しない
- 全STEPを実施させない
- すでに話した内容を重複して質問させない

`sort_order` は表示順（STEPでは基本ルートの順序）を表し、完了状態や重要度を表さない。

---

## 7. テーブル間の関係・FK

| 親 | 子 | 関係 | FK |
|---|---|---|---|
| `users（ユーザー）` | `persons（本人）` | 1:N | `persons.user_id` |
| `acp_themes（ACPテーマ）` | `acp_items（ACP項目）` | 1:N | `acp_items.theme_id` |
| `persons（本人）` | `conversation_sessions（途中会話）` | 1:0..1 | `conversation_sessions.person_id` |
| `acp_items（ACP項目）` | `conversation_sessions（途中会話）` | 1:N | `conversation_sessions.selected_item_id` |
| `acp_records（ACP記録）` | `conversation_sessions（途中会話）` | 1:N | `conversation_sessions.selected_past_record_id` |
| `persons（本人）` | `conversation_records（正式な会話記録）` | 1:N | `conversation_records.person_id` |
| `acp_items（ACP項目）` | `conversation_records（正式な会話記録）` | 1:N | `conversation_records.selected_item_id` |
| `conversation_records（正式な会話記録）` | `acp_records（ACP記録）` | 1:0..N | `acp_records.conversation_record_id` |

正式データに関わるFKの削除ルールは原則 `ON DELETE RESTRICT` とする。

`ON DELETE CASCADE` は正式記録系では基本使用しない。

---

## 8. NULL可否の考え方

途中保存テーブルでは、処理段階によってまだ値が存在しない状態が正常に発生する。

そのため、

> `NULL可 = ユーザー入力が任意`

とは限らない。

例：

`conversation_sessions.conversation_note（振り返り原文）`

- 画面11時点：まだ存在しないためNULL可
- 正式保存時：必須

各項目について、「DB上のNULL可否」と「正式保存時の必須条件」を分けて考える。

---

## 9. 一時保存と正式保存

### 9.1 一時保存

`conversation_sessions（途中会話）` は、UI-010から実行した会話提案AIの生成成功後に作成し、正式保存までの作業中データを保持する。

```text
UI-010 今回のきっかけ入力
↓
POST /persons/{person_id}/conversation-sessions
↓
会話提案AI実行
↓
AI生成成功
↓
conversation_sessions作成
current_stage = proposal
↓
UI-011 AI会話提案を表示
↓
本人との会話（アプリ外）
↓
画面12 振り返り入力
↓
画面13 AI整理結果の確認・修正
↓
画面14 最終確認
```

UI-006〜UI-010で選択・入力している間は、新しいsessionはまだ存在しない。sessionはUI-011の表示前に作成する。
AI生成に失敗した場合はsessionを作成せず、UI-010の入力内容をFrontendで保持し、既存の再試行方針を維持する。

### 9.2 正式保存

画面14で家族が「この内容で保存」を実行した時点で、

- `conversation_records（正式な会話記録）`
- `acp_records（ACP記録）`

へ変換する。

正式保存成功後、元の `conversation_sessions（途中会話）` を削除する。

---

## 10. 正式保存・トランザクション・冪等性

### 10.1 AI通信前の途中保存

画面12で家族が「AIで整理する」を実行した場合、

1. `conversation_note（振り返り原文）` を途中保存
2. 会話整理AIへ通信

の順とする。

AI通信に失敗しても、振り返り原文は保持する。

### 10.2 正式保存

正式保存は `transaction（トランザクション）` で実行する。

```text
transaction開始
↓
conversation_records作成
↓
acp_records作成
↓
conversation_sessions削除
↓
commit
```

途中で失敗した場合：

```text
rollback
↓
conversation_sessionsは保持
↓
再保存可能
```

### 10.3 冪等性

保存成功後に通信だけ失敗し、同じ保存処理が再試行されても二重保存しないようにする。

```text
conversation_records.source_session_id
UNIQUE
```

同じ `source_session_id` から正式記録を複数作成できないようにする。

---

## 11. 保存後編集・取消

### 11.1 正式保存後の編集

以下は原則UPDATEしない。

- `conversation_records（正式な会話記録）`
- `acp_records（ACP記録）`

本人の考えが変化した場合は、新しい会話記録として追加する。

### 11.2 取消

誤登録時は `conversation_records.invalidated_at（取消日時）` を設定する。

- 物理削除しない
- 配下の `acp_records` はDB上に残す
- 親が取消済みの場合、配下のACP記録も通常表示・利用対象外とする

MVPでは取消済み記録の復帰UI・復帰機能は実装しない。

ただし、論理削除のため将来的に復帰可能なデータ構造とする。

---

## 12. CHECK / UNIQUE / INDEX

### 12.1 CHECK制約

#### `persons.relationship`

許可値：

```text
mother
father
spouse
other
```

#### `acp_items.item_type`

許可値：

```text
subtopic
step
```

#### `conversation_sessions.current_stage`

許可値：

```text
proposal
reflection
review
confirmation
```

#### `acp_records.category`

許可値：

```text
person_words
family_insight
```

#### 表示順

```text
acp_themes.sort_order >= 1
acp_items.sort_order >= 1
acp_records.sort_order >= 1
```

### 12.2 UNIQUE制約

```text
users.firebase_uid
acp_themes.code
acp_themes.sort_order
acp_items.code
(acp_items.theme_id, acp_items.sort_order)
conversation_sessions.person_id
conversation_records.source_session_id
(acp_records.conversation_record_id, acp_records.sort_order)
```

### 12.3 INDEX

通常Indexとして以下を定義する。

```text
conversation_records(person_id, created_at)
```

`acp_records` の `UNIQUE(conversation_record_id, sort_order)` によってPostgreSQLがIndexを作成するため、同一列・同一順序の通常Indexは別途作成しない。UNIQUE制約自体は維持する。

取消済み記録専用の部分インデックス等はMVPでは作成しない。

---

## 13. 過去の「大切なことば」の取得・検証

次回の会話提案で使用できる過去記録は、以下を満たすものに限定する。

- 同じ本人
- 同じテーマ
- `category = person_words`
- 親の `conversation_record.invalidated_at IS NULL`

`conversation_sessions.selected_past_record_id` はFKだけでは上記条件を保証できない。

そのためFastAPI側で以下を検証する。

```text
同じ本人か
↓
person_wordsか
↓
親会話記録が有効か
↓
今回と同じテーマか
```

すべて満たす場合のみ選択可能とする。

---

## 14. PoCデータと本番保存データの境界

### 14.1 会話提案AI

PoCでは以下を使用するが、本番DBへ恒久保存しない。

- `conversation_direction（会話方向）`
- `trigger_handling（きっかけの扱い）`
- `past_words_handling（過去のことばの扱い）`

本番記録へ残すAI提案：

- `opening_phrase（AIが提示した話しかけ方）`
- `follow_up_phrases（AIが提示した次の一歩）`

### 14.2 会話整理AI

PoC / AI整理時には以下を使用する。

- AI初期 `candidates`
- `uncertain`
- `source_type`
- AI初期分類

これらは正式DBへ恒久保存しない。

正式保存するのは、家族が確認・修正した以下のみ。

- `person_words（大切なことば）`
- `family_insight（家族の気づき）`

---

## 15. データ取得・表示上のルール

### 15.1 記録日時

`acp_records（ACP記録）` 自体には日時を持たせない。

記録日時は親の、

```text
conversation_records.created_at
```

を参照する。

### 15.2 テーマ・項目

`acp_records` や `conversation_records` に `theme_id` を重複保存しない。

```text
selected_item_id
↓
acp_items.theme_id
↓
acp_themes
```

の経路で取得する。

### 15.3 取消済み記録

`conversation_records.invalidated_at IS NOT NULL` の会話記録は通常表示対象外とする。

その配下の `acp_records` も通常表示・過去のことば選択・AI入力対象から除外する。

---

## 16. 決済・利用資格の保持要件と未確定事項

### 16.1 採用済みの保持・整合性要件

[要件定義5.1節](requirements.md)の業務ルールを実現するため、以下を保持・保証する。保持要件を16.1節、採用済みの物理構造・競合制御を16.2節に定める。

| 対象 | 保持・整合性要件 |
| --- | --- |
| 支払いとの対応 | 認証利用者、購入、Stripeの支払い、付与した利用期間を対応付ける。他利用者の購入・本人を混在させない |
| 期間の根拠 | 対応する `payment_intent.succeeded` のイベントID・生成日時、開始・終了日時を保持。開始日時は再送・再確認で変更しない。UTC保存、日本時間の暦で翌年を計算し、終了時刻ちょうどから無料とする |
| 無料対象 | 初回登録本人と、有料期間終了後に確定した1名を識別できる。どの有料利用後の選択かを区別し、先に正常に確定した1名を後着要求で上書きしない。閲覧用 `selected_person_id` 等で代用しない |
| 購入・反映の重複 | 並行した購入開始と同じ支払いの重複反映を防止する。古い通知や結果不明からの再試行で現在の利用期間・無料対象を巻き戻さず、二重に期間を加算しない |
| 障害復旧 | 支払い・利用資格の反映が一部だけ確定しないよう整合させ、反映失敗後も同じ支払いから復旧できる。Frontendで画面を閉じたことを未払い・無料対象未確定の根拠にしない |
| ACPデータ | 期間終了だけで本人・正式記録・途中会話を削除しない。無料対象外は途中会話を保持し再購入後に再開する。新規開始が拒否される前に途中会話を破棄しない |

無料1名・有料最大3名は既決の人数方針の反映であり、旧プランからのデータ移行を新設するものではない。既存migrationの履歴を書き換えず、16.2節のスキーマ追加は実装Issueで扱う。

### 16.2 採用済みの決済テーブル・競合制御

2026-09-27、担当者承認により3テーブル・型・制約・ロック順序を採用した。設計上はACPの7テーブルと合わせて10テーブルとする。実装済みテーブル数・migration適用済みを意味しない。

```mermaid
erDiagram
    USERS ||--o| USER_PLAN_STATES : "has plan state"
    USERS ||--o{ PAYMENT_PURCHASES : "purchases"
    PERSONS |o--o| USER_PLAN_STATES : "free person (same user)"
    PAYMENT_PURCHASES |o--o| USER_PLAN_STATES : "latest fulfilled purchase (same user)"
    PAYMENT_PURCHASES ||--o{ STRIPE_WEBHOOK_EVENTS : "verified events"
```

既存ACPの7テーブルに以下の3テーブルを追加する。`VARCHAR` のStripe IDはprefixを固定長へ切り詰めない。日時は `TIMESTAMPTZ`、UUIDは既存モデルに合わせBackend生成。表中でnullableとした項目以外はNOT NULLとする。

アプリ利用者とStripe上の決済情報は、`payment_purchases.user_id`（`users.id`への外部キー）を介して紐付ける。購入ごとにStripe Checkout Session ID・PaymentIntent IDを保持し、決済との対応を管理する。

Stripe Customerの明示的な作成・管理、および`stripe_customer_id`の永続化・利用者との恒久的な紐付けは、本MVPの対象外とする。Firebase UIDは認証後にアプリ利用者を特定するために使用し、Stripeとの直接の紐付けキーとして使用しない。購入作成・決済照合は[API設計17.2.4〜17.2.5節](api-design.md)に従う。

| テーブル | 型・初期値・NULL条件 |
| --- | --- |
| `user_plan_states` | `user_id UUID PK/FK`、`latest_purchase_id UUID nullable`、`selection_epoch BIGINT DEFAULT 0 CHECK >= 0`、`free_person_id UUID nullable`、`free_selection_epoch BIGINT nullable`、`updated_at TIMESTAMPTZ` |
| `payment_purchases` | `id UUID PK`、`user_id UUID FK`、`status VARCHAR CHECK`、`amount INTEGER CHECK = 500`、`currency VARCHAR CHECK = 'jpy'`、`stripe_price_id VARCHAR`、`stripe_checkout_session_id VARCHAR nullable UNIQUE`、`stripe_payment_intent_id VARCHAR nullable UNIQUE`、`stripe_idempotency_key VARCHAR UNIQUE`、`checkout_expires_at TIMESTAMPTZ nullable`、`payment_success_event_id VARCHAR nullable UNIQUE`、`paid_at / valid_until / fulfilled_at TIMESTAMPTZ nullable`、`created_at / updated_at TIMESTAMPTZ` |
| 購入に追加する復旧情報 | `checkout_request_params JSONB`、`stripe_api_version VARCHAR`、`first_create_attempt_at TIMESTAMPTZ nullable`、`review_reason VARCHAR nullable`。下記の用途に限定 |
| `stripe_webhook_events` | `event_id VARCHAR PK`、`event_type VARCHAR CHECK`、`stripe_object_id VARCHAR`、`purchase_id UUID FK`、`event_created_at TIMESTAMPTZ`、`received_at TIMESTAMPTZ`、`processed_at TIMESTAMPTZ nullable` |

有料期間は購入行に保存し、`user_plan_states.latest_purchase_id` から参照する。現在のplanを別カラムへ重複保存せず、サーバー時刻と期間から判定する。購入行のpaid_atをAPIのvalid_fromへ対応付ける。

`payment_purchases.paid_at` には、対応する `payment_intent.succeeded` イベントの `created`（イベント生成日時）を保存する。Webhook受信日時・DB反映日時・再確認日時では代用せず、再送・再確認でも保存済みの成功日時を変更しない。

`payment_purchases.status` の許可値はcreating／open／pending／fulfilled／expired／failed／review_required。noneはAPIの「購入なし」を表すだけでDBへ保存しない。`event_type` はAPI設計17.2.5節の3イベントとする。

**成功イベントの最小情報は、支払反映の前にも保存可能とする。** 署名または認証済みStripe APIの結果と対象購入を照合してから保存し、未反映なら `processed_at=null`。これにより、受信済みの成功日時を後日の復旧にも使える。イベント行の存在だけで処理済みと扱わない。受信済み日時は初回値を保持し、Webhook本文全体は保存しない。

`checkout_request_params` は金額をユーザーから受け取る仕組みではない。同じ冪等キーの再送時に**初回と同じ要求**を再現するため、Backendが設定したmode、Price ID、数量、支払方法、locale、税／割引設定、固定success/cancel URL、購入ID metadata等の許可項目だけを保存する。Token、Secret、本人情報、カード情報、任意のRequest／Response本文は保存しない。`first_create_attempt_at` は最初の外部要求前に保存・commitし、再送で更新しない。`review_reason` は定型コードとし、Stripeの生エラー本文を格納しない。

制約とトランザクションは次のとおり。

1. 既存 `persons` と新規 `payment_purchases` に `(user_id,id)` UNIQUEを設ける。利用状態から無料本人・反映済み購入へのFKは利用者IDを含む複合FKとし、他利用者の値を参照できないようにする。既存どおり削除はRESTRICT。
2. free_person_idとfree_selection_epochは両方nullまたは両方非null。番号は `0 <= free_selection_epoch <= selection_epoch`。古い番号の本人は現在の無料対象にしない。
3. creating／open／pending／review_requiredは利用者ごとに最大1行となる部分UNIQUE。fulfilledでは成功イベントID・paid_at・valid_until・fulfilled_atがすべて非null、`valid_until > paid_at`。成功日時を得たが不一致調査中の場合はfulfilledにしない。
4. `users` 行→利用状態→対象購入の順にロックを統一。初回本人登録・無料対象確定・購入予約・購入反映がこの順序を共有する。利用状態行の未作成時もusers行を基準に競合を防ぐ。外部API通信中はロックを保持しない。
5. 利用者同期で状態行を冪等に用意する。初回本人登録と無料対象設定は同じtransaction。既存開発データの有無はmigration時に確認し、複数本人への割当やデータ削除を自動で行う移行仕様は追加しない。
6. 支払反映は購入のfulfilled更新・最新反映済み購入への参照・selection_epochの加算・該当イベントのprocessed_at更新を同じtransactionで行う。既にfulfilledなら期間・epochを再更新しない。
7. 新しい購入はその作成時に過去の進行中購入なし・有料期間外を確認済みであることが前提。反映時に別の有効購入や、より新しい反映済み購入との矛盾が見つかればreview_requiredに隔離する。イベントの到着順やcreatedの大小だけで現在の資格を上書きしない。

初期ACP migrationは書き換えず、実装Issueで追加migrationを作成する。期限判定のための定期DB更新は不要。3テーブルの存在だけで二重課金を防げるわけではなく、API設計17.2.4〜17.2.5節の照合・競合処理と一体で実装する。

#### 無料対象の選択期間

1. `user_plan_states` は利用者同期時に1行用意する。既に利用者行がある環境への初期化は実装時の状態を確認して扱い、複数本人を持つデータに推測で無料対象を割り当てない。これは「以前の無料プランからの移行」を前提とするものではない。
2. 最初の無料本人登録では、本人保存と同じトランザクションで無料対象を保存する。購入前の初期 `selection_epoch` は0とする。
3. 新しい購入を初めて反映するときだけ `selection_epoch` を1増やす。以前の無料対象の値は保持するが、`free_selection_epoch` が現在の番号と異なる間は、今回の無料対象として利用しない。有料期間中は選択を要求しない。
4. 有料期間終了後、GETは現在の番号と未選択状態を返す。期限切れ時にDBを書き換える定期処理は不要。
5. 確定APIは利用者の行をロックし、所有者・無料利用中・番号一致を確認して保存する。同じ番号・同じ本人の再送は200、別本人への変更は409。古い番号の要求は409とし、最新状態を取得させる。
6. 無料対象の保存成功後の画面遷移は画面設計6.21節どおり。通信結果不明時は成功とみなして移動せず、次の操作時にGETで確認する。

### 16.3 未確定事項・将来拡張

以下はMVPコアDB設計では未確定、または将来検討とする。

- VARCHARの具体的な長さ
- 既存ACP領域のUUID生成方針の記述整理（決済の新規UUIDは16.2節のBackend生成に従う）
- `created_at` / `updated_at` の設定方式・DBデフォルト値（作成・更新時の論理要件は2.3で定義済み）
- 取消済み記録の復帰機能
- 会話記録内のACP記録1件単位での取消
- 実際の会話日 `conversation_date` の保持
- 取消済み記録向け部分インデックス等の追加最適化

これらは、API設計・決済設計・実装・ユーザーフィードバックを踏まえて必要に応じて追加する。
