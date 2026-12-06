# API設計

## 1. 概要

本ドキュメントは、ACP支援アプリMVPにおけるAPI設計の正本として使用する。

Stripe決済はMVP全体のMUST要件である。17.1節に採用済みの決済・利用資格の動作要件を記録する。担当者採用済みのエンドポイント・入出力・追加エラー・Webhook復旧契約は17.2節、残る設定と確認事項は17.3節に記録する。

本APIは、Frontend（Next.js）とBackend（FastAPI）の責務を分離し、以下を実現する。

- Firebase Authenticationによる認証済みユーザーの確認
- 本人プロフィールの登録・取得・修正
- ACPテーマ・小項目／STEPの取得
- 会話提案AIの実行と途中会話の作成
- 途中会話の再開
- 会話後の振り返り原文の保存
- 会話整理AIの実行
- 家族による整理候補の確認・修正
- 正式保存
- 記録一覧・詳細取得
- 過去の「大切なことば」取得
- 会話記録の取消
- 技術的失敗時の再試行
- 正式保存時のトランザクション・冪等性

APIは画面数に合わせて1画面1APIとせず、**処理の責務単位**で設計する。

---

## 2. API設計方針

MVPではRESTfulなHTTP APIを採用し、HTTP MethodとResource指向のEndpointを使用する。Request / Responseのデータ形式は原則JSONとし、GraphQL / RPC等は採用しない。共通Base Pathは既存仕様どおり `/api/v1` とする。既存Endpointの設計は維持する。

### 2.1 Backendの責務

FastAPIは以下を担当する。

- Firebase ID Tokenの検証
- ログインユーザーとDBユーザーの紐づけ
- 認可
- 入力値検証
- DBアクセス
- ACPデータの整合性確認
- LLM API連携
- 一時保存
- 正式保存
- トランザクション
- 冪等性
- 取消処理
- エラーレスポンス

### 2.2 Frontendの責務

Next.jsは以下を担当する。

- 画面表示
- ユーザー入力
- Firebase AuthenticationのログインUI
- API呼び出し
- APIレスポンスに応じた画面遷移
- `current_stage（現在の段階）` に応じた再開画面の判定
- 技術的エラー時の再試行UI
- 確認ダイアログの表示

#### 画面12・13の途中保存

画面12「振り返り入力」と画面13「AI整理結果の確認・修正」では、編集中の内容を `conversation_sessions（途中会話）` へ保存する。

通常の自動保存は、最後の入力・修正から1000ms操作がなかった時点で、Frontendから以下のAPIを実行する（debounce）。

- 画面12：`PATCH /conversation-sessions/{session_id}/reflection`
- 画面13：`PATCH /conversation-sessions/{session_id}/draft`

以下の操作時は、未保存変更があればdebounceを待たず最新内容を保存する。

- 次画面へ進むとき
- 「AIで整理する」を実行するとき
- 「内容を確認する」を実行するとき
- その他、画面内で明示的な遷移操作を行うとき

### 2.3 API Base Path・バージョニング

MVPの共通Base Pathは `/api/v1` とする。

本設計書に記載するEndpointは、特記がない限り共通Base Path `/api/v1` からの相対パスとして記載する。各API詳細の `/me`、`/persons` 等の表記にはBase Pathを付けない。

実際のAPI URLの例：

- GET `/api/v1/me`
- POST `/api/v1/me/sync`
- GET `/api/v1/persons`
- POST `/api/v1/persons`
- POST `/api/v1/persons/{person_id}/conversation-sessions`

#### バージョニング方式

URL Path Versioningを採用し、MVPでは `v1` のみ運用する。

- 後方互換性を保てる変更は、原則 `v1` のままとする。
- Request / Response構造やEndpointの意味を破壊する変更は、将来 `v2` 等の新バージョンを検討する。
- MVP期間中に複数バージョンを並行運用する予定はない。

#### 環境ごとのBase URL

Backendのホスト名・ドメインは環境によって異なるため、Frontendでは共通Base Pathを含むBase URLを環境変数で管理する。

例：

- 開発環境：`http://localhost:8000/api/v1`
- 本番環境：`https://<backend-domain>/api/v1`

本番ドメイン自体は今回固定しない。

### 2.4 OpenAPI管理方針

MVPではOpenAPI YAML / JSONを手書きで別管理せず、FastAPIのEndpoint定義・Pydantic Schema等からOpenAPI Schemaを自動生成する。管理用のOpenAPIファイルは別途新規作成しない。

| 管理対象 | 役割・管理する内容 |
| --- | --- |
| `docs/design/api-design.md` | 人が読むAPI設計の正本。業務ルール、状態遷移、認証・認可、Validation、エラー時の挙動、再試行・冪等性、AI固有のルール等を管理する |
| FastAPI生成OpenAPI | 実装済みAPIの機械可読な契約。Endpoint、Method、Request Schema、Response Schema、Parameter、Status等の確認に使用する |

FastAPI実装後は、本設計書と自動生成されたOpenAPI Schemaに矛盾がないことを確認する。

#### Swagger UI

FastAPIが提供するSwagger UIを開発・API確認用途として利用可能とする。通常の開発環境では `/docs` から確認できる想定とする。このパスは開発用Swagger UIのパスであり、2.3の業務APIの相対パス表記とは区別する。

本番環境でSwagger UIを公開するかどうかは、セキュリティ設計・デプロイ設定側で決定する。本API設計書では本番公開を必須としない。

---

## 3. 認証・認可

### 3.1 認証

認証はFirebase Authenticationを使用し、特記がない限り全APIで認証必須とする。`POST /webhooks/stripe` はFirebase認証の例外として、17.2.5節のStripe署名検証を行う。その他の例外を追加する場合は対象Endpointに明記する。

FrontendからBackendへリクエストする際は、Firebase ID TokenをAuthorization Headerへ付与する。

```http
Authorization: Bearer <Firebase ID Token>
```

BackendはTokenを検証して認証済みユーザーを特定し、以下を行う。

```text
Firebase ID Token
↓
トークン検証
↓
firebase_uid（FirebaseユーザーID）取得
↓
users（ユーザー）と紐づけ
```

本人・途中会話・正式記録等のユーザー所有リソースへアクセスするAPIでは、認証に加えて3.3の既存の所有者確認・認可を行う。既存の401 / 403の扱いは変更しない。

### 3.2 DBユーザーの初期同期

Firebase Authenticationで認証済みのユーザーを、`POST /me/sync` によってPostgreSQLの `users（ユーザー）` と同期する。

BackendはFirebase ID Tokenから取得した `firebase_uid` で既存ユーザーを検索し、存在すれば既存userを返し、存在しなければ新規作成する。同じユーザーから繰り返し呼び出されても重複作成しない冪等な処理とする。

`GET /me` は読み取り専用とし、DBユーザーを新規作成しない。対応するDBユーザーが存在しない場合は `404 Not Found` を返す。

#### 新規登録

```text
Firebase Authenticationでアカウント作成
↓
Firebase ID Token取得
↓
POST /me/sync
↓
DBユーザー作成
↓
本人プロフィール登録へ
```

#### 既存ログイン

```text
Firebase Authenticationでログイン
↓
Firebase ID Token取得
↓
POST /me/sync
↓
既存DBユーザーを取得
↓
アプリ利用開始
```

Frontendは、DBユーザーが既に存在するかを `POST /me/sync` 実行前に判定する必要はない。

### 3.3 認可

本人・途中会話・正式記録へアクセスするAPIでは、必ずBackend側で以下を確認する。

```text
対象データ
↓
persons.user_id
↓
ログインユーザーID
```

ログインユーザー自身に紐づかないデータは閲覧・更新できない。

IDを知っているだけで他ユーザーの記録へアクセスできないようにする。

---

## 4. 共通レスポンス・エラー方針

### 4.1 成功時

各APIの用途に応じて、必要なリソースをJSONで返す。

### 4.2 エラー形式

以下を正式な共通Error Response形式とし、エラー時はこの形式で返す。

```json
{
  "error": {
    "code": "CONVERSATION_SESSION_EXISTS",
    "message": "途中の会話があります。"
  }
}
```

- `error.code`：文字列。Frontendが処理分岐に利用できる機械判定用コードとし、`UPPER_SNAKE_CASE` で表す。
- `error.message`：文字列。ユーザー表示またはFrontendでの表示判断に使用できる文言とする。Frontend側で画面文言へ変換してもよい。

FastAPI / Pydanticの入力Validation Errorも、Frontendへ返す際はこの共通形式へ統一する。

Requestの型・必須項目・形式・許可値等のValidation Errorは、原則として `422 Unprocessable Entity`、`error.code = VALIDATION_ERROR` とする。

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "入力内容を確認してください。"
  }
}
```

各APIで定義済みの業務ValidationのStatus・codeは維持する。Statusのみ記載されていた401 / 403 / 404 / 422 / 500には、4.6の共通コードを適用する。既存の業務固有codeは共通コードへ置き換えず、HTTP Status自体も変更しない。

Errorの `message` には、詳細な内部例外や秘密情報を含めない。

#### 対応するcodeが定義されていないHTTPステータスの扱い

FastAPI / Starlette等のフレームワークが返すErrorや、4.6で対応するcodeが定義されていないHTTPステータスのErrorも、共通Error Response形式で返す。`error.code` は、以下の順序で決める。

1. **既存の定義を優先する。** 各APIで定義済みの業務固有code、AI失敗code（`AI_PROPOSAL_FAILED` / `AI_ORGANIZATION_FAILED`）、`RATE_LIMIT_EXCEEDED`（429）、および401 / 403 / 404 / 422 / 500の共通codeは、そのまま使用し、以下のcodeへ置き換えない。
2. **1で対応するcodeがない場合に限り**、以下を使用する。

| HTTP Status | error.code | error.message |
| --- | --- | --- |
| 405 | `METHOD_NOT_ALLOWED` | この操作は許可されていません。 |
| 上記以外で対応するcodeが未定義の4xx | `BAD_REQUEST` | リクエストを処理できません。 |
| 上記以外で対応するcodeが未定義の5xx | `INTERNAL_SERVER_ERROR` | 処理中にエラーが発生しました。 |

- **HTTP Statusは元の値を維持する。** `BAD_REQUEST` を使う場合も、一律に400へ変更しない。未定義の5xxに `INTERNAL_SERVER_ERROR` を使う場合も、500へ変更しない。
- **`error.message` は上表の固定文言を使用する。** 共通形式で包むだけでなく、`HTTPException.detail` や内部例外の文字列を、`error.message` などの応答項目へ転記しない。
- 405の `Allow` Headerなど、元のResponseが持つ必要なHeaderは、共通形式へ変換する際も維持する。
- 同じ `detail` や内部例外の文字列は、Backendログにも無加工で出力しない（[ログ設計](logging-design.md)6・8章）。

```json
{
  "error": {
    "code": "METHOD_NOT_ALLOWED",
    "message": "この操作は許可されていません。"
  }
}
```

これらはフレームワーク由来のErrorや実装上の想定外への対応であり、Frontendが通常の操作で受け取ることを想定しない。元のHTTP Statusは維持されるため、画面での扱いは、画面設計5.3節のStatusごとの方針に従う。

#### CORSプリフライトの拒否は対象外

許可していないOrigin・Method・HeaderによるCORSプリフライト（`OPTIONS` Request）の拒否応答は、上記の共通Error Response形式・本節の適用順序の対象外とする。ブラウザはこの拒否応答の本文をJavaScriptへ渡さないため、Frontendのエラー処理・画面表示には影響しない。この応答をBackend実装で共通形式へ変換する対応は不要である。

### 4.3 主なHTTPステータスコード

| Status                      | 日本語               | 使用例                                         |
| --------------------------- | -------------------- | ---------------------------------------------- |
| `200 OK`                    | 成功                 | GET / PATCH / 再試行済み正式保存の既存結果返却 |
| `201 Created`               | 作成成功             | 本人登録、途中会話作成、正式記録新規作成       |
| `204 No Content`            | 成功・本文なし       | 途中会話の破棄                                 |
| `400 Bad Request`           | 不正なリクエスト     | 業務ルール上処理できない入力                   |
| `401 Unauthorized`          | 未認証               | Firebase Tokenなし／無効                       |
| `403 Forbidden`             | 権限なし             | 他ユーザーの本人・記録へのアクセス             |
| `404 Not Found`             | 対象なし             | 本人・途中会話・記録が存在しない               |
| `409 Conflict`              | 状態競合             | 既に途中会話がある、現在stageと要求処理が競合  |
| `422 Unprocessable Entity`  | バリデーションエラー | Pydanticによる入力値検証失敗                   |
| `429 Too Many Requests`     | レート制限超過       | LLM呼び出しのユーザー単位レート制限超過        |
| `500 Internal Server Error` | 内部エラー           | 想定外のBackendエラー                          |
| `502 Bad Gateway`           | 外部APIエラー        | 受信したLLM Responseを正常な結果として利用できない |
| `503 Service Unavailable`   | 一時利用不可         | LLM接続失敗・timeout・provider側の一時的な利用制限等 |

#### LLMエラーとHTTP Statusの対応

会話提案AIでは `AI_PROPOSAL_FAILED`、会話整理AIでは `AI_ORGANIZATION_FAILED` を使用し、502 / 503で障害の種類を区別する。

| Status | 判定・対象例 | error.code |
| --- | --- | --- |
| `502 Bad Gateway` | 外部LLMへの呼び出し自体は行えたが、取得したResponseを正常なアプリデータとして採用できない。providerのエラー応答、期待する構造との不一致、Structured Output / Pydantic Validation失敗、必須項目欠落、AI出力の文字数上限超過等 | Endpointに応じて `AI_PROPOSAL_FAILED` / `AI_ORGANIZATION_FAILED` |
| `503 Service Unavailable` | 外部LLMを一時的に利用できず処理を正常に完了できない。接続失敗、providerの一時的障害、timeout、一時的な利用制限・レート制限等。Redisへの接続失敗・timeout等により、アプリ自身のLLMレート制限を判定できない場合も含む(この場合、LLMは呼び出さない。12.3参照) | Endpointに応じて `AI_PROPOSAL_FAILED` / `AI_ORGANIZATION_FAILED` |
| `429 Too Many Requests` | Redisによるアプリ自身の1ユーザーあたり最大10回 / 1分のLLMレート制限超過のみ | `RATE_LIMIT_EXCEEDED` |
| `500 Internal Server Error` | API Key設定不備、Backend内部の想定外例外、アプリケーション設定不備等、Backend側の問題と判断できる場合 | `INTERNAL_SERVER_ERROR` |

providerがエラー応答を返した場合でも、一時的障害・利用制限に該当する場合は503とする。特にprovider側の429相当の制限は、Frontendへ `429 RATE_LIMIT_EXCEEDED` として返さず、503とEndpointに対応するAI失敗codeへ変換する。Backend側の問題と判断できる場合は500とする。

Redisの障害によりアプリ自身のレート制限を判定できない場合も、Backend側の設定不備・想定外例外とは区別し、503とEndpointに対応するAI失敗codeを返す。`429 RATE_LIMIT_EXCEEDED` は、実際に回数上限を超えた場合に限定する。Redis接続設定の不足やBackend内部の想定外例外は、503にまとめず、既存どおり `500 INTERNAL_SERVER_ERROR` とする。

502の会話提案AIのError Response例：

```json
{
  "error": {
    "code": "AI_PROPOSAL_FAILED",
    "message": "会話提案の生成に失敗しました。"
  }
}
```

502の会話整理AIのError Response例：

```json
{
  "error": {
    "code": "AI_ORGANIZATION_FAILED",
    "message": "AIによる整理に失敗しました。"
  }
}
```

provider固有の細かなエラーコードから502 / 503 / 500への変換実装はBackend実装時に決定する。ただし、Frontendへ返す最終的なHTTP Statusとerror.codeは本節の契約に従う。既存のAI再試行・バックオフ方針は変更しない。

[セキュリティ設計8.2節](security-design.md)のprovider条件（学習なし・ZDR）を満たすendpointがなくOpenRouterが拒否した場合（404等）は、providerのエラー応答として502とEndpointに対応するAI失敗codeを返す。条件を緩めて再送しない。会話提案ではsessionを作成せず、会話整理では保存済みの最新原文と `current_stage = reflection` を保持し、`draft_candidates` を作成・更新しない。

### 4.4 共通データ型・JSON表現

各APIのRequest / Responseには以下の共通契約を適用する。Endpoint固有の必須条件・NULL可否・業務Validationは各APIの定義に従う。

#### ID

- UUID型のIDはJSONでは文字列として送受信する。対象は `person_id`、`session_id`、`record_id`、`selected_past_record_id`、およびユーザー・本人・途中会話・正式記録・ACP記録の `id` など。
- UUID形式が不正な場合は `422 Unprocessable Entity` とする。
- `theme_id`、`selected_item_id`、ACPテーマ・ACP項目の `id` など、DB上のSMALLINT系IDはJSONでは整数とする。
- `firebase_uid` は文字列であり、DBのUUID型IDとは区別する。
- `draft_id` はUUID形式の文字列とする。画面13で候補を識別・編集するための一時識別子であり、正式なACP記録IDとは区別する（詳細は12.2）。

```json
{
  "person_id": "550e8400-e29b-41d4-a716-446655440000",
  "theme_id": 1
}
```

Path / Query ParameterのIDもUUIDまたは整数として形式を検証し、不正な場合は `422 Unprocessable Entity` とする。

既存の例にある `user-uuid`、`session-uuid`、`uuid` 等はIDのプレースホルダーであり、実際には有効なUUID文字列を使用する。

#### 日時

日時はタイムゾーン情報を含むISO 8601形式の文字列で返す。DBでは `TIMESTAMPTZ` を使用する。

対象は `created_at`、`updated_at`、`invalidated_at`、`recorded_at` などとする。

```json
{
  "created_at": "2026-09-20T13:00:00+09:00"
}
```

既存例の日時にある `...` はプレースホルダーであり、実際のResponseでは上記形式を使用する。

#### その他の基本型

- `display_name`、`relationship`、`trigger`、`conversation_note`、`opening_phrase`、`text`、`category`、`current_stage`、マスタの `code` / `name` は文字列とする。NULLを許可する場合は、別途定義するNULL可否に従う。
- `include_in_record`、`has_reflection_only` はJSONの真偽値（`true` / `false`）とする。
- `sort_order` は整数とする。
- `theme`、`selected_item`、`conversation_suggestion` はオブジェクトとする。途中会話取得の `session` はオブジェクトまたは `null` とする。
- 固定選択値は各APIに記載した許可値を使用し、今回新しい許可値は追加しない。

#### 配列

配列は0件の場合に `[]` を返し、原則として配列項目を `null` で返さない。

```json
{
  "person_words": [],
  "family_insights": []
}
```

- `follow_up_phrases` は文字列の配列とする。
- `persons`、`themes`、`items`、`past_words`、`records` は各APIで定義したオブジェクトの配列とする。
- 記録一覧の `person_words` は文字列の配列、記録詳細の `person_words` / `family_insights` は各APIで定義したオブジェクトの配列とする。
- 保存済みの `draft_candidates` は候補オブジェクトの配列とする。空配列 `[]` は既存仕様どおり正常値とする。

**既存仕様の例外・確認事項：** 途中会話取得では、まだ生成・保存されていない `draft_candidates` を `null` で返す既存仕様がある。未生成・未保存の `null` と保存済み0件の `[]` はstage Validationでも区別しているため、今回 `null` を `[]` へ変更しない。配列を `null` で返さない共通ルールの例外として保持する。

#### Responseのnullable項目

Responseスキーマ上NULLを許可している項目は、値が存在しない場合、原則としてキーを省略せずJSONの `null` を返す。

```json
{
  "conversation_note": null
}
```

DB上のNULL可否を、そのままRequestのNULL可否や全Responseへの項目追加の根拠にはしない。各APIが返す項目の範囲は既存仕様を維持する。

### 4.5 Requestの省略・null・空文字

#### PATCHの更新ルール

| Requestの指定 | 扱い |
| --- | --- |
| 項目省略 | その項目を変更しない |
| 明示的な `null` | そのAPIのRequestでNULLを許可している項目のみ受け付ける |
| NULL不可項目への `null` | `422 Unprocessable Entity` / `VALIDATION_ERROR` |

「省略した項目は変更しない」という更新ルールと、Requestとして受け付けるための必須条件は区別する。特定フィールドの更新を目的とする専用Endpointで、そのフィールドがRequest必須として定義されている場合は、省略すると `422 Unprocessable Entity` とする。省略されたフィールドを更新するわけではなく、必須条件を満たさないRequestを拒否するため、共通のPATCH更新ルールとは矛盾しない。

stageの `current_stage`、reflectionの `conversation_note`、draftの `draft_candidates` はこの必須条件に該当する。また、本人プロフィールPATCHの空Request Bodyも既存仕様どおりエラーとする。

本人プロフィールPATCHの `display_name` / `relationship` は省略時に変更せず、`null` は受け付けない。空文字・空白のみや許可値の検証は、既存の各項目のValidationを維持する。

#### `trigger`

`trigger` は任意項目とする。省略・`null`・空文字・空白のみは、いずれも「今回のきっかけなし」として扱い、保存時に `null` へ正規化する。

#### UUID型の任意項目

`selected_past_record_id` などの任意UUID項目は、省略・`null` を「未選択」として扱う。

空文字やUUIDとして不正な文字列は、`422 Unprocessable Entity` / `VALIDATION_ERROR` とする。

#### `conversation_note`

- reflection途中保存ではRequestの `conversation_note` を必須とし、省略は422とする。通常の文字列はその内容を保存し、空文字・空白のみは `null` に正規化して保存する。明示的な `null` も受け付け、`null` として保存する。
- organize実行時は必須とし、`null`・空文字・空白のみを許可しない。
- 正式保存時も保存データの `conversation_note` は必須とし、`null`・空文字・空白のみを許可しない。completeのRequest Bodyは既存仕様どおり使用しない。

### 4.6 `error.code` 一覧

| code | HTTP Status | 用途・使用箇所 |
| --- | --- | --- |
| `AUTHENTICATION_REQUIRED` | 401 | Authorization Headerがない、Firebase ID Tokenが無効、またはToken検証に失敗 |
| `ACCESS_DENIED` | 403 | 認証済みだが対象リソースへの権限がない。他ユーザーに紐づくperson / session / record等へのアクセス |
| `NOT_FOUND` | 404 | 対象リソースが存在しない等、既存の個別仕様で404と定義している場合 |
| `INTERNAL_SERVER_ERROR` | 500（対応するcodeが未定義の5xxでは元のStatusを維持） | Backend内部・DB等で発生し既存の業務Errorへ分類できない想定外エラー、Backend設定不備等。あわせて、4.2に従い、対応するcodeが定義されていない5xxにも、元のStatusを維持したまま使用する |
| `PERSON_LIMIT_REACHED` | 409 | 本人登録時に既に3名登録されている |
| `CONVERSATION_SESSION_EXISTS` | 409 | 会話開始時に対象本人の途中会話が既に存在する |
| `INVALID_PAST_RECORD` | 400 | 会話開始時に選択した過去記録が利用条件を満たさない |
| `INVALID_STAGE_TRANSITION` | 409 | stage APIで現在stageから指定stageへの遷移が許可されていない |
| `INVALID_STAGE` | 409 | reflection / organize / draft / completeで処理に必要なstageではない |
| `AI_PROPOSAL_FAILED` | 502 / 503 | 会話提案AIの技術的失敗 |
| `AI_ORGANIZATION_FAILED` | 502 / 503 | 会話整理AIの技術的失敗・AI出力構造不正 |
| `AI_PROCESSING` | 409 | 同一sessionですでにAI整理処理が進行中 |
| `CONVERSATION_NOTE_CHANGED` | 409 | organizeのAI整理中に振り返り原文が更新され、整理結果を保存しなかった（10.5） |
| `RECORD_INVALIDATED` | 409 | complete再送時に、`source_session_id` に対応する既存正式記録が取消済み |
| `METHOD_NOT_ALLOWED` | 405 | 許可されていないHTTP methodでのRequest。フレームワーク由来で、4.2の「対応するcodeが定義されていないHTTPステータスの扱い」に従い、対応する既存codeがない場合にのみ使用する |
| `BAD_REQUEST` | 4xx（元のStatusを維持） | 上記のいずれにも対応しない4xx。4.2に従い、対応する既存codeがない場合にのみ使用し、一律に400へ変更しない |
| `VALIDATION_ERROR` | 422 | 必須項目不足、型・UUID形式・許可値の不正、文字数上限超過、NULL不可項目へのnull等のValidation不正。保存済みデータ検証を含む、既存のcode未定義の422にも適用 |
| `RATE_LIMIT_EXCEEDED` | 429 | LLM呼び出しのユーザー単位レート制限超過 |
| `FREE_PERSON_SELECTION_REQUIRED` | 409 | 記録操作の無料対象が未選定。判定・操作中の扱いは17.2.3 |
| `FAMILY_PLAN_REQUIRED` | 403 | 無料枠を超える本人登録、無料対象外の記録操作。所有権違反のACCESS_DENIEDとは区別する（17.2.3） |
| `FREE_PERSON_ALREADY_SELECTED` | 409 | 同じ選択期間で別の本人が確定済み（17.2.1） |
| `PLAN_STATE_CHANGED` | 409 | プラン・選択期間・対象購入の状態が変化。最新状態を確認する（17.2.1・17.2.5） |
| `FAMILY_PLAN_ACTIVE` | 409 | 有料期間中の購入要求（17.2.1） |
| `PERSON_REGISTRATION_REQUIRED` | 409 | 本人未登録の購入要求（17.2.1） |
| `PURCHASE_PENDING` | 409 | 購入の結果待ち・復旧条件を満たさない状態。新規作成せず再確認する（17.2.1・17.2.5） |
| `PAYMENT_STATUS_UNAVAILABLE` | 503 | Stripe照会・作成要求の結果を取得できない（17.2.1） |

`METHOD_NOT_ALLOWED` と `BAD_REQUEST` は、4.2の適用順序に従い、対応する既存codeがない場合にのみ使用する。既存の業務固有コードの名称は変更・統合しない。`INVALID_STAGE_TRANSITION` と `INVALID_STAGE` はともに状態に関する409だが、前者は遷移可否、後者は処理実行stageの検証に使用する。

各APIで401 / 403 / 404 / 422 / 500のみを記載しcodeが未定義だった箇所には、上記の対応する共通コードを適用する。既存の業務固有codeがある場合はそちらを維持する。決済・利用制限の応答は17.2.1・17.2.3・17.2.5に従い、HTTP Statusだけで共通コードへ置き換えない。

`NOT_FOUND` の対象にはperson、conversation_session、conversation_record、acp_theme、acp_item、`selected_past_record_id` が参照するrecord等を含む。取消済み記録の詳細取得等、既存の個別仕様で404と確定している場合もStatusを変えず適用する。途中会話が存在しない場合の `200 OK` / `session: null` は維持する。

共通Error Response例：

401 Unauthorized：

```json
{
  "error": {
    "code": "AUTHENTICATION_REQUIRED",
    "message": "認証が必要です。"
  }
}
```

403 Forbidden：

```json
{
  "error": {
    "code": "ACCESS_DENIED",
    "message": "このリソースへアクセスする権限がありません。"
  }
}
```

404 Not Found：

```json
{
  "error": {
    "code": "NOT_FOUND",
    "message": "対象のリソースが見つかりません。"
  }
}
```

500 Internal Server Error：

```json
{
  "error": {
    "code": "INTERNAL_SERVER_ERROR",
    "message": "処理中にエラーが発生しました。"
  }
}
```

### 4.7 IDの形式・存在・操作条件の検証

| 判定 | HTTP Status |
| --- | --- |
| UUID / 整数として形式が不正 | `422 Unprocessable Entity` / `VALIDATION_ERROR` |
| 形式は正しいが対象リソースが存在しない | `404 Not Found` |
| 対象リソースは存在するが今回の操作条件に合わない | 既存の400 / 409等の業務Validationを維持する |

認証・認可および各API固有の検証条件は維持する。本人が存在し途中会話だけが存在しない場合の `200 OK`・`session: null` も既存仕様どおりとする。

会話開始の `selected_past_record_id` も、UUID形式不正は422、形式が正しくても参照先の `acp_records` が存在しない場合は404とする。参照先が存在したうえで同一本人・同一テーマ・分類・取消状態などの既存の利用条件を満たさない場合は、`400 INVALID_PAST_RECORD` を維持する。

### 4.8 文字数上限・Validation

MVPでは以下の文字数上限をAPI / Pydantic層で管理し、Backend Validationで保証する。PostgreSQLの既存カラム型は変更しない。

| 項目 | 通常利用・生成の目安 | 最大文字数 |
| --- | --- | --- |
| `display_name（呼び名）` | — | 30文字（前後の空白除去後） |
| `trigger（今回のきっかけ）` | 会話の背景を簡潔に入力 | 200文字 |
| `conversation_note（振り返り原文）` | — | 800文字 |
| `draft_candidates[].text（整理候補）` | 1件の「大切なことば」または「家族の気づき」 | 1候補あたり300文字 |
| `opening_phrase（おすすめの話しかけ方）` | 120文字程度 | 200文字 |
| `follow_up_phrases[]（次の一歩）` | 1件あたり120文字程度 | 1件あたり200文字 |

#### 入力・保存データのValidation

- `display_name` は保存前に前後の空白を除去し、除去後0文字または30文字超過は `422 Unprocessable Entity` / `VALIDATION_ERROR` とする。登録・編集の両方に適用する。
- `trigger` は既存仕様どおり、省略・`null`・空文字・空白のみを `null` に正規化する。内容がある場合は最大200文字とする。
- `conversation_note` はreflection途中保存・organize実行時・正式保存時のいずれも最大800文字とする。reflectionのRequest必須・明示的な `null` の許容・空文字／空白のみの `null` 正規化、およびorganize／正式保存時の必須・`null`／空文字／空白のみ不可は4.5の既存仕様を維持する。
- `draft_candidates[].text` は必須で、空文字・空白のみを許可せず、1候補あたり最大300文字とする。家族が編集・手動追加した候補にも同じ上限を適用する。

入力・保存データが文字数上限を超えた場合は、`422 Unprocessable Entity` / `VALIDATION_ERROR` とする。Backendは内容を自動で切り詰めない。ACPでは文末や条件表現の削除によって意味・曖昧さ・ニュアンスが変わる可能性があるため、silent truncationは行わない。

#### AI出力のValidation

BackendはStructured Output / Pydantic等のSchemaで、`opening_phrase` が200文字以内、`follow_up_phrases` の各要素が200文字以内、整理候補の `text` が300文字以内であることを検証する。

AI出力が上限を超えてSchema Validationに失敗した場合は、入力超過時の422ではなく、既存のAI処理失敗として扱う。4.3に従い、会話提案AIは `502 AI_PROPOSAL_FAILED`、会話整理AIは `502 AI_ORGANIZATION_FAILED` とし、出力を自動で切り詰めず、一部だけを採用しない。既存のAI失敗処理・再試行方針を維持する。

#### Frontendでの確認

Frontendでも文字数を確認する。`conversation_note` の文字数カウンターは `128 / 800文字` 等、現在の入力文字数と上限800文字のみを表示し、通常文字数の目安は表示しない。正式な制約はBackend Validationで保証し、カウンターの具体的な見た目・配置は後続のFrontend共通UI設計で決定する。

#### 採用理由

これらは外部LLMプロバイダの制限値をそのまま採用したものではなく、各項目の役割に基づくMVPのアプリ側初期値である。長文化・大量テキストの誤貼り付け・LLM入出力の不必要な肥大化を抑える目的も持つ。

- `conversation_note` は会話全文の書き起こしや議事録ではなく、本人が話した内容・前後の文脈・家族の補足や気づきをAI整理前に入力する欄である。通常文字数の目安は設定せず、最大800文字のみを文字数上限とする。必要な範囲で自由に入力でき、短い入力でも問題ない。
- `opening_phrase` / `follow_up_phrases` は実際に口に出せる自然な会話提案として、通常はそれぞれ120文字程度を目安に生成する。200文字は通常の生成量ではなく、過去の「大切なことば」の再確認や、慎重なテーマで説明が必要な場合の余裕として設定する。
- `trigger` は会話の背景を簡潔に入力する欄であり、長文の振り返り欄ではない。
- 整理候補の `text` は、1件の「大切なことば」または「家族の気づき」として扱う粒度を維持する。

### 4.9 `request_id`・共通Response Header

MVPではBackendが各HTTP Requestに対して一意な `request_id` を生成する。UUID形式を基本とし、すべての正常Response・Error ResponseにHTTP Response Header `X-Request-ID` として付与する。本文を持たない204のResponseにも付与する。

```http
X-Request-ID: 550e8400-e29b-41d4-a716-446655440000
```

`request_id` はJSON Bodyには追加せず、既存のRequest / Response JSON Schemaを維持する。Backendログにも同一IDを付与し、API Requestとログの紐付け、障害調査、Error発生時の追跡、Frontendから問い合わせ対象Requestを特定するための補助情報に使用する。ACPの入力内容や本人の発言そのものをIDへ含めない。

生成ライブラリ等はBackend実装時に決定する。ログフォーマット・保存方法・検索方法等の方針と未確定事項は、[ログ設計](logging-design.md)で管理する。

---

## 5. API一覧

| Method | Endpoint                                       | 日本語                       | 主な画面         |
| ------ | ---------------------------------------------- | ---------------------------- | ---------------- |
| GET    | `/me`                                          | ログインユーザー取得         | 03               |
| POST   | `/me/sync`                                     | 認証済みユーザーのDB同期     | 02, 03           |
| POST   | `/persons`                                     | 本人登録                     | 04               |
| GET    | `/persons`                                     | 本人一覧                     | 18               |
| GET    | `/persons/{person_id}`                         | 本人詳細取得                 | 04, 05           |
| PATCH  | `/persons/{person_id}`                         | 本人プロフィール修正         | 04（編集モード） |
| GET    | `/acp-themes`                                  | ACPテーマ一覧取得            | 06, 16           |
| GET    | `/acp-themes/{theme_id}/items`                 | 小項目／STEP一覧取得         | 07, 08           |
| GET    | `/persons/{person_id}/past-words`              | 過去の大切なことば候補取得   | 09               |
| POST   | `/persons/{person_id}/conversation-sessions`   | 会話提案生成・途中会話開始   | 10→11            |
| GET    | `/persons/{person_id}/conversation-session`    | 現在の途中会話取得           | 05, 11〜14再開   |
| PATCH  | `/conversation-sessions/{session_id}/stage`    | 現在段階の更新               | 11→12, 13→14, 14→13 |
| PATCH  | `/conversation-sessions/{session_id}/reflection` | 振り返り原文の途中保存     | 12               |
| POST   | `/conversation-sessions/{session_id}/organize` | 振り返り保存・AI整理         | 12→13            |
| PATCH  | `/conversation-sessions/{session_id}/draft`    | 整理候補の確認・修正内容の途中保存 | 13          |
| POST   | `/conversation-sessions/{session_id}/complete` | 正式保存                     | 14→15            |
| DELETE | `/conversation-sessions/{session_id}`          | 途中会話の破棄               | 新規会話開始時   |
| GET    | `/persons/{person_id}/conversation-records`    | 記録一覧取得                 | 16, 05           |
| GET    | `/conversation-records/{record_id}`            | 記録詳細取得                 | 17, 15           |
| POST   | `/conversation-records/{record_id}/invalidate` | 記録取消                     | 17               |
| GET | `/me/plan` | 利用状態の取得 | プラン・利用条件の案内 |
| PUT | `/me/free-person` | 無料対象の確定 | 本人ホーム・選択モーダル |
| POST | `/me/purchases` | 購入開始・同じCheckoutの再開 | プラン |
| POST | `/me/purchases/{purchase_id}/reconcile` | Stripe状態の再確認・反映 | プラン |
| POST | `/webhooks/stripe` | Stripe通知の受信・反映 | 画面に依存しない |

---

## 6. 画面 × API × DB 対応表

| #   | 画面                       | 主なAPI / 外部処理                                                                    | 主なDB                                                                    | R/W |
| --- | -------------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- | --- |
| 01  | トップ                     | なし                                                                                  | なし                                                                      | -   |
| 02  | アカウント作成             | Firebase Authentication / `POST /me/sync`                                             | `users`                                                                   | R/W |
| 03  | ログイン                   | Firebase Authentication / `POST /me/sync`                                             | `users`                                                                   | R/W |
| 04  | 本人プロフィール登録・編集 | `POST /persons` / `GET /persons/{id}` / `PATCH /persons/{id}`                         | `persons`                                                                 | R/W |
| 05  | 本人ホーム                 | `GET /persons/{id}` / `GET .../conversation-session` / `GET .../conversation-records` | `persons`, `conversation_sessions`, `conversation_records`, `acp_records` | R   |
| 06  | テーマ選択                 | `GET /acp-themes`                                                                     | `acp_themes`                                                              | R   |
| 07  | 小項目選択                 | `GET /acp-themes/{id}/items`                                                          | `acp_items`                                                               | R   |
| 08  | STEP選択                   | `GET /acp-themes/{id}/items`                                                          | `acp_items`                                                               | R   |
| 09  | 過去の「大切なことば」選択 | `GET /persons/{id}/past-words`                                                        | `conversation_records`, `acp_records`, `acp_items`                        | R   |
| 10  | 今回のきっかけ入力         | `POST /persons/{id}/conversation-sessions`                                            | `acp_items`, `acp_records`, `conversation_sessions`                       | R/W |
| 11  | AI会話提案                 | 初回POST結果 / 再開GET / stage PATCH                                                  | `conversation_sessions`                                                   | R/W |
| 12  | 会話の振り返り入力         | `PATCH /conversation-sessions/{id}/reflection` / `POST .../organize`                  | `conversation_sessions`                                                   | R/W |
| 13  | AI整理結果の確認・修正     | `PATCH /conversation-sessions/{id}/draft` / stage PATCH                               | `conversation_sessions`                                                   | R/W |
| 14  | 最終確認・保存             | stage PATCH / `POST .../complete`                                                     | `conversation_sessions`, `conversation_records`, `acp_records`            | R/W |
| 15  | 保存完了                   | complete結果 / 必要に応じて記録詳細GET                                                | `conversation_records`                                                    | R   |
| 16  | これまでの記録一覧         | `GET /persons/{id}/conversation-records` / `GET /acp-themes`                          | `conversation_records`, `acp_records`, `acp_items`, `acp_themes`          | R   |
| 17  | 記録詳細                   | `GET /conversation-records/{id}` / `POST .../invalidate`                              | `conversation_records`, `acp_records`, `acp_items`, `acp_themes`          | R/W |
| 18  | 本人切り替え               | `GET /persons`                                                                        | `persons`                                                                 | R   |
| 19  | メニュー・設定（UI-005上の右Drawer） | 開閉はなし / Firebase Authentication signOut / 遷移先の既存API | なし（Drawer自体） | - |
| 20  | 人生会議（ACP）と、このアプリについて | なし（Frontend固定UI） | なし | - |
| UI-021 | プラン | GET /me/plan、POST /me/purchases・reconcile | user_plan_states、payment_purchases、stripe_webhook_events | R/W |
| モーダル | 無料対象選択 | PUT /me/free-person | persons、user_plan_states、payment_purchases | R/W |

UI-019はUI-005からのみ開く右Drawerであり、表示・開閉に `GET /me` 等のBackend APIは使用しない。UI-020はUI-019からのみ進み、「ホームへ戻る」でUI-005へ戻る。説明の表示・離脱にもBackend APIは使用しない。
本人プロフィール編集・本人切り替えは遷移先の既存APIを利用する。ログアウト時のFrontend状態・DBデータ保持は画面設計の既存仕様に従う。既存APIへの利用資格判定・summary追加と新規決済APIは17.2節に従う。

利用者同期はuser_plan_statesも冪等に作成し、初回本人登録は無料対象を同じtransactionで保存する。本人ホームの途中会話GETはsummaryを用いる。各会話操作の利用資格判定ではuser_plan_states・payment_purchasesも参照する。上表のACPデータ操作と決済の参照・更新を併用し、詳細は17.2節・DB設計16.2節に従う。

`R = Read（読み取り）`
`W = Write（書き込み）`

---

## 7. ユーザー・本人API

### 7.1 `GET /me`

ログイン中ユーザーのアプリ内ユーザー情報を取得する。

Firebase Authenticationによる認証済みユーザーを前提とし、BackendでFirebase ID Tokenを検証したうえで、`firebase_uid（FirebaseユーザーID）` に紐づく `users（ユーザー）` を取得する。

本APIは読み取り専用とし、DBユーザーの新規作成などの副作用は持たせない。

#### Backend Validation

以下を確認する。

- Firebase ID Tokenが有効であること
- Tokenから取得した `firebase_uid` に紐づく `users（ユーザー）` が存在すること

#### Response

`200 OK`

```json
{
  "id": "user-uuid",
  "firebase_uid": "firebase-uid"
}
```

#### Error

- `401 Unauthorized` / `AUTHENTICATION_REQUIRED`
  - Firebase ID Tokenがない、または無効
- `404 Not Found` / `NOT_FOUND`
  - Firebase Authentication上では認証済みだが、PostgreSQLに対応する `users（ユーザー）` が存在しない

> DBユーザーの初期同期は `POST /me/sync` で行う。

---

### 7.2 `POST /persons`

ログインユーザーに紐づく本人プロフィールを登録する。

MVPでは、1利用者の本人登録枠を無料プラン1名・つなぐプラス最大3名とする。有料期間終了後も既存の2・3人目を保持し、無料で登録済み1名以上なら追加登録は許可しない。

#### Request

| 項目           | 日本語         | 必須 | 内容                                          |
| -------------- | -------------- | ---- | --------------------------------------------- |
| `display_name` | 呼び名         | 必須 | 本人をアプリ内で識別するための呼び名          |
| `relationship` | 利用者との関係 | 必須 | `mother / father / spouse / other` のいずれか |

```json
{
  "display_name": "さちこ",
  "relationship": "mother"
}
```

`display_name（呼び名）` は空文字・空白のみを許可しない。

#### Backend Validation

以下を確認する。

- ログインユーザーが認証済みであること
- Backendで確認した現在のプランの登録上限（無料1名・有料最大3名）に達していないこと
- `display_name` が入力されていること
- `display_name` は保存前に前後の空白を除去し、除去後1文字以上30文字以内であること（0文字・上限超過は422 / `VALIDATION_ERROR`）
- `relationship` が許可値であること

#### Backend処理

```text
ログインユーザー確認
↓
現在のプラン・本人登録数を確認
↓
無料で0名、または有料期間中で3名未満
→ personsを作成（初回無料登録は無料対象も確定）

無料で1名以上、または3名登録済み
→ 登録拒否
```

プラン別の本人登録上限はDBトリガーではなく、FastAPI側で制御する。Frontendのボタン制御だけでは完結させない。

#### 同時リクエスト時の競合制御

同一ユーザーから本人登録が同時実行された場合でも、プラン・本人件数の確認と作成を競合制御し、無料1名・有料最大3名の上限を超えないようにする。

3名の上限を超えるRequestには既存の `409 PERSON_LIMIT_REACHED` を返す。無料枠超過は `403 FAMILY_PLAN_REQUIRED` とする。17.2.3の追加応答を適用し、人数確認と登録はDB設計16.2節の利用者単位の排他制御で行う。

#### Response

`201 Created`

```json
{
  "id": "person-uuid",
  "display_name": "さちこ",
  "relationship": "mother",
  "created_at": "2026-09-20T10:00:00+09:00",
  "updated_at": "2026-09-20T10:00:00+09:00"
}
```

#### Error

- `401 Unauthorized` / `AUTHENTICATION_REQUIRED`
  - 未認証
- `403 FAMILY_PLAN_REQUIRED`
  - 無料利用中に既存の1〜2名へ本人を追加しようとした
- `404 Not Found` / `NOT_FOUND`
  - Firebase Authentication上では認証済みだが、対応する `users（ユーザー）` がPostgreSQLに存在しない（`POST /me/sync` 前）
- `409 PERSON_LIMIT_REACHED`
  - 既に本人を3名登録している
- `422 Unprocessable Entity` / `VALIDATION_ERROR`
  - `display_name` が未指定、空文字、空白のみ
  - `relationship` が未指定、または許可値ではない

---

### 7.3 `GET /persons`

ログインユーザーに紐づく本人一覧を取得する。

本人切り替え画面等で使用する。

#### Backend Validation

- ログインユーザーが認証済みであること

#### Backend処理

```text
ログインユーザーIDを取得
↓
user_id が一致する persons を取得
↓
本人一覧を返す
```

#### Response

`200 OK`

```json
{
  "persons": [
    {
      "id": "person-uuid",
      "display_name": "さちこ",
      "relationship": "mother"
    },
    {
      "id": "person-uuid-2",
      "display_name": "たかし",
      "relationship": "father"
    }
  ]
}
```

本人が0名の場合は空配列を返す。

```json
{
  "persons": []
}
```

#### Error

- `401 Unauthorized` / `AUTHENTICATION_REQUIRED`
  - 未認証
- `404 Not Found` / `NOT_FOUND`
  - Firebase Authentication上では認証済みだが、対応する `users（ユーザー）` がPostgreSQLに存在しない（`POST /me/sync` 前）

---

### 7.4 `GET /persons/{person_id}`

指定した本人プロフィールを取得する。

本人ホーム、本人プロフィール編集画面等で使用する。

#### Backend Validation

以下を確認する。

- 対象の `person（本人）` が存在すること
- 対象personがログインユーザーに紐づく本人であること

#### Response

`200 OK`

```json
{
  "id": "person-uuid",
  "display_name": "さちこ",
  "relationship": "mother",
  "created_at": "2026-09-20T10:00:00+09:00",
  "updated_at": "2026-09-20T10:00:00+09:00"
}
```

#### Error

- `401 Unauthorized` / `AUTHENTICATION_REQUIRED`
  - 未認証
- `403 Forbidden` / `ACCESS_DENIED`
  - 他ユーザーに紐づく本人へのアクセス
- `404 Not Found` / `NOT_FOUND`
  - 対象の `person（本人）` が存在しない
  - Firebase Authentication上では認証済みだが、対応する `users（ユーザー）` がPostgreSQLに存在しない（`POST /me/sync` 前）

---

### 7.5 `PATCH /persons/{person_id}`

本人プロフィールの登録内容を修正する。

誤登録訂正を目的とし、画面04「本人プロフィール登録」を編集モードでも再利用する。

#### Request

以下の項目を更新可能とする。

| 項目           | 日本語         | 必須 | 内容                               |
| -------------- | -------------- | ---- | ---------------------------------- |
| `display_name` | 呼び名         | 任意 | 本人の呼び名                       |
| `relationship` | 利用者との関係 | 任意 | `mother / father / spouse / other` |

例：

```json
{
  "display_name": "さちこさん"
}
```

または、

```json
{
  "relationship": "mother"
}
```

PATCHのため、変更する項目のみ送信できる。

ただしRequest Bodyが空の場合はエラーとする。

#### 更新可能

- `display_name（呼び名）`
- `relationship（利用者との関係）`

#### 更新不可

- `id（本人ID）`
- `user_id（ユーザーID）`
- ACP記録
- 会話記録

#### Backend Validation

以下を確認する。

- 対象の `person（本人）` が存在すること
- 対象personがログインユーザーに紐づく本人であること
- `display_name` が指定されている場合、保存前に前後の空白を除去し、除去後1文字以上30文字以内であること（0文字・上限超過は422 / `VALIDATION_ERROR`）
- `relationship` が指定されている場合、許可値であること
- 少なくとも1項目が指定されていること

#### Backend処理

更新成功時に `updated_at（更新日時）` を更新する。

本人プロフィールの修正は、別人の情報へ変更する目的では使用しない。

また、本APIによって過去の `conversation_records（正式な会話記録）` や `acp_records（ACP記録）` の内容は変更しない。

#### Response

`200 OK`

```json
{
  "id": "person-uuid",
  "display_name": "さちこさん",
  "relationship": "mother",
  "created_at": "2026-09-20T10:00:00+09:00",
  "updated_at": "2026-09-20T12:00:00+09:00"
}
```

#### Error

- `401 Unauthorized` / `AUTHENTICATION_REQUIRED`
  - 未認証
- `403 Forbidden` / `ACCESS_DENIED`
  - 他ユーザーに紐づく本人へのアクセス
- `404 Not Found` / `NOT_FOUND`
  - 対象の `person（本人）` が存在しない
  - Firebase Authentication上では認証済みだが、対応する `users（ユーザー）` がPostgreSQLに存在しない（`POST /me/sync` 前）
- `422 Unprocessable Entity` / `VALIDATION_ERROR`
  - Request Bodyが空
  - `display_name` が空文字・空白のみ
  - `relationship` が許可値ではない

---

### 7.6 `POST /me/sync`

Firebase Authenticationで認証済みのユーザーを、アプリDBの `users（ユーザー）` と同期する。

#### 認証

Authorization HeaderのFirebase ID Tokenを必須とする。

```http
Authorization: Bearer <Firebase ID Token>
```

BackendでTokenを検証し、Tokenから `firebase_uid（FirebaseユーザーID）` を取得する。

#### Request

Request Bodyは不要。

#### Backend処理

```text
Firebase ID Token検証
↓
firebase_uid取得
↓
users.firebase_uid で既存ユーザーを検索

既存ユーザーあり
→ 新規作成しない
→ 既存userを返す
→ 200 OK

既存ユーザーなし
→ usersを新規作成
→ 作成したuserを返す
→ 201 Created
```

`users.firebase_uid` のUNIQUE制約を利用し、同一Firebaseユーザーの重複作成を防止する。

同じユーザーから繰り返し呼び出されても、ユーザーを重複作成しない冪等な処理とする。

#### Response

新規作成時：

`201 Created`

```json
{
  "id": "user-uuid",
  "firebase_uid": "firebase-uid",
  "created_at": "2026-09-20T10:00:00+09:00"
}
```

既存ユーザー時：

`200 OK`

```json
{
  "id": "user-uuid",
  "firebase_uid": "firebase-uid",
  "created_at": "2026-09-20T10:00:00+09:00"
}
```

#### Error

- `401 Unauthorized` / `AUTHENTICATION_REQUIRED`
  - Firebase ID Tokenがない、または無効
- `500 Internal Server Error` / `INTERNAL_SERVER_ERROR`
  - ユーザー同期処理中の想定外エラー

---

## 8. ACPマスタAPI

### 8.1 `GET /acp-themes`

ACPの6テーマ一覧を取得する。

画面06「テーマ選択」と、画面16「これまでの記録一覧」のテーマ別フィルターで使用する。

#### Backend処理

```text
acp_themes（ACPテーマ）を取得
↓
sort_order（表示順）ASCで並び替え
↓
テーマ一覧を返す
```

ACPテーマは固定マスタのため、本APIでは作成・更新・削除を行わない。

#### Response

`200 OK`

```json
{
  "themes": [
    {
      "id": 1,
      "code": "theme_1",
      "name": "大切にしていること・自分らしさ",
      "sort_order": 1
    },
    {
      "id": 2,
      "code": "theme_2",
      "name": "気がかり・心配なこと",
      "sort_order": 2
    }
  ]
}
```

`themes` は `sort_order（表示順）` の昇順で返す。

#### Error

- `401 Unauthorized` / `AUTHENTICATION_REQUIRED`
  - 未認証
- `404 Not Found` / `NOT_FOUND`
  - Firebase Authentication上では認証済みだが、対応する `users（ユーザー）` がPostgreSQLに存在しない（`POST /me/sync` 前）
- `500 Internal Server Error` / `INTERNAL_SERVER_ERROR`
  - テーマ一覧取得時の想定外エラー

---

### 8.2 `GET /acp-themes/{theme_id}/items`

指定したACPテーマに紐づく小項目／STEP一覧を取得する。

画面07「小項目選択」および画面08「STEP選択」で使用する。

①〜④では `subtopic（小項目）`、
⑤⑥では `step（STEP）`
を返す。

#### Path Parameters

| パラメータ | 日本語      | 必須 | 内容               |
| ---------- | ----------- | ---- | ------------------ |
| `theme_id` | ACPテーマID | 必須 | 取得対象のテーマID |

#### Backend Validation

以下を確認する。

- 指定された `theme_id` に該当する `acp_theme（ACPテーマ）` が存在すること

#### Backend処理

```text
theme_id に該当する acp_theme を取得
↓
acp_items（ACP項目）を取得
↓
sort_order（表示順）ASCで並び替え
↓
テーマ情報＋項目一覧を返す
```

#### Response

`200 OK`

①〜④の小項目の場合：

```json
{
  "theme": {
    "id": 1,
    "code": "theme_1",
    "name": "大切にしていること・自分らしさ"
  },
  "items": [
    {
      "id": 1,
      "code": "theme_1_item_1",
      "name": "大切にしている時間や過ごし方",
      "item_type": "subtopic",
      "sort_order": 1
    },
    {
      "id": 2,
      "code": "theme_1_item_2",
      "name": "大切な人とのつながり",
      "item_type": "subtopic",
      "sort_order": 2
    }
  ]
}
```

⑤⑥のSTEPの場合：

```json
{
  "theme": {
    "id": 5,
    "code": "theme_5",
    "name": "重い病気になったときに大切にしたいこと"
  },
  "items": [
    {
      "id": 15,
      "code": "theme_5_step_1",
      "name": "「もしものとき」について考えた経験",
      "item_type": "step",
      "sort_order": 1
    }
  ]
}
```

`items` は、同一テーマ内で `sort_order（表示順）` の昇順で返す。

#### STEPの扱い

⑤⑥のSTEPは、本人との会話を少しずつ深めるための会話前ガイドとして扱う。

本APIはSTEP一覧を返すのみであり、

- STEPの完了／未完了
- 進捗状況
- 選択済み状態

などは管理しない。

また、STEPの順番をシステム上強制しない。

#### Error

- `401 Unauthorized` / `AUTHENTICATION_REQUIRED`
  - 未認証
- `404 Not Found` / `NOT_FOUND`
  - 指定された `acp_theme（ACPテーマ）` が存在しない
  - Firebase Authentication上では認証済みだが、対応する `users（ユーザー）` がPostgreSQLに存在しない（`POST /me/sync` 前）
- `500 Internal Server Error` / `INTERNAL_SERVER_ERROR`
  - ACP項目一覧取得時の想定外エラー

---

## 9. 過去の「大切なことば」API

### 9.1 `GET /persons/{person_id}/past-words`

次回の会話提案で任意選択する、過去の `person_words（大切なことば）` 候補を取得する。

画面09「過去の『大切なことば』選択」で使用する。

過去のことばは、本人の現在の確定意思として扱うものではなく、現在の気持ちを改めて確認するための会話材料として使用する。

#### Path Parameters

| パラメータ  | 日本語 | 必須 | 内容                       |
| ----------- | ------ | ---- | -------------------------- |
| `person_id` | 本人ID | 必須 | 過去記録を取得する対象本人 |

#### Query Parameters

| パラメータ | 日本語      | 必須 | 内容                   |
| ---------- | ----------- | ---- | ---------------------- |
| `theme_id` | ACPテーマID | 必須 | 今回選択しているテーマ |

例：

```http
GET /persons/{person_id}/past-words?theme_id=4
```

#### Backend Validation

以下を確認する。

- 対象の `person（本人）` が存在すること
- 対象personがログインユーザーに紐づく本人であること
- 指定された `theme_id` に該当する `acp_theme（ACPテーマ）` が存在すること

#### 取得条件

以下をすべて満たす `acp_records（ACP記録）` のみ取得対象とする。

- 対象本人の記録であること
- 指定されたテーマに属する会話記録であること
- `category = person_words（大切なことば）` であること
- 親の `conversation_record（正式な会話記録）` が取消されていないこと
  - `invalidated_at IS NULL`
- 新しい記録から順に取得する
- 最大3件まで取得する

テーマは以下の経路で判定する。

```text
acp_records
↓
conversation_records
↓
selected_item_id
↓
acp_items.theme_id
↓
acp_themes
```

#### Backend処理

```text
person取得
↓
認可確認
↓
theme取得
↓
対象本人の有効なconversation_recordsを確認
↓
指定themeに属する記録へ絞り込み
↓
category = person_words のacp_recordsを取得
↓
親conversation_record.created_at DESC
↓
同一会話内ではacp_records.sort_order ASC
↓
最大3件
↓
候補一覧を返す
```

#### Response

`200 OK`

```json
{
  "past_words": [
    {
      "id": "acp-record-uuid",
      "text": "庭の手入れは、できるだけ続けたい",
      "recorded_at": "2026-09-17T10:00:00+09:00"
    },
    {
      "id": "acp-record-uuid-2",
      "text": "友達との時間は続けたい",
      "recorded_at": "2026-09-10T10:00:00+09:00"
    }
  ]
}
```

`id` は `acp_records.id（ACP記録ID）` とする。

Frontendは、ユーザーが選択した `id` を
`selected_past_record_id（選択した過去の大切なことばID）`
として会話提案開始APIへ送信する。

該当する過去の「大切なことば」がない場合は、空配列を返す。

```json
{
  "past_words": []
}
```

この場合、画面09はスキップして画面10「今回のきっかけ入力」へ進む。

#### 取消済み記録の扱い

親の `conversation_record.invalidated_at` が設定されている場合、その会話に紐づく `person_words（大切なことば）` は候補へ含めない。

```text
有効な会話記録
→ 過去のことば候補として利用可能

取消済みの会話記録
→ 過去のことば候補から除外
→ 会話提案AIにも渡さない
```

#### 過去のことばの位置づけ

本APIで返す「大切なことば」は、過去のある時点で家族が本人のことばとして確認・保存した記録である。

以下のようには扱わない。

- 現在も同じ意思である
- 本人の価値観が確定している
- 今回の会話で必ず使用すべき情報である

会話提案AIでは、今回の話題と自然につながる場合のみ、過去の発言であることを明示したうえで現在の気持ちを再確認するために使用する。

#### Error

- `401 Unauthorized` / `AUTHENTICATION_REQUIRED`
  - 未認証
- `403 Forbidden` / `ACCESS_DENIED`
  - 他ユーザーに紐づく本人の過去記録へのアクセス
- `404 Not Found` / `NOT_FOUND`
  - 対象の `person（本人）` が存在しない
  - 指定された `acp_theme（ACPテーマ）` が存在しない
  - Firebase Authentication上では認証済みだが、対応する `users（ユーザー）` がPostgreSQLに存在しない（`POST /me/sync` 前）
- `422 Unprocessable Entity` / `VALIDATION_ERROR`
  - `theme_id` が未指定、または形式が不正

---

## 10. 途中会話API

本章の開始・再開・更新・AI・正式保存・破棄には17.1節の利用可否ルールを適用する。既存の本文Schemaは維持し、追加応答とsummary取得は17.2.3節に従う。

### 10.1 `POST /persons/{person_id}/conversation-sessions`

会話提案AIを実行し、成功後に途中会話を作成する。

#### Request

| 項目                      | 日本語                       | 必須 | 内容                                                |
| ------------------------- | ---------------------------- | ---- | --------------------------------------------------- |
| `selected_item_id`        | 選択した小項目／STEP ID      | 必須 | 今回の会話方向として選択したACP項目                 |
| `trigger`                 | 今回のきっかけ               | 任意 | 今回この話をしようと思った理由・現在の会話文脈      |
| `selected_past_record_id` | 選択した過去の大切なことばID | 任意 | 今回の会話提案で参考にする過去の「大切なことば」1件 |

```json
{
  "selected_item_id": 10,
  "trigger": "最近、母が庭仕事をする時間が減ってきた。",
  "selected_past_record_id": "uuid"
}
```

`selected_item_id（選択した小項目／STEP ID）` は必須とする。

`trigger（今回のきっかけ）`、`selected_past_record_id（選択した過去の大切なことばID）` は任意とし、入力・選択せずに会話提案へ進むことができる。

型・省略・`null`・空文字の扱いは4.4〜4.5の共通契約に従う。

`trigger` に内容がある場合は最大200文字とし、超過時は4.8に従って422 / `VALIDATION_ERROR` とする。会話提案AIの出力文字数も4.8・12.1に従ってBackendで検証する。

`selected_item_id` は整数形式を検証し、形式不正は `422 Unprocessable Entity`、形式が正しくても対象の `acp_items` が存在しない場合は `404 Not Found` とする。

#### Backend処理

```text
ログインユーザー・person認可
↓
既存conversation_session確認
↓
selected_item取得
↓
theme取得
↓
selected_past_record_idがある場合は妥当性検証
↓
LLM呼び出し直前にRedisで共通レート制限を確認
├─ 超過：LLMを実行せず429を返して終了（conversation_sessionsは作成しない）
└─ 実行可能：1回としてカウント
↓
会話提案AI実行
↓
成功
↓
opening_phrase / follow_up_phrases取得
↓
conversation_sessions作成
current_stage = proposal
```

会話提案AIの生成に成功した場合のみ、`conversation_sessions（途中会話）` を作成する。

AI提案が技術的理由で失敗した場合は、途中会話を作成しない。

レート制限の確認は、認証・認可・Request Validation・既存途中会話や過去記録等の業務Validationを通過した後、LLM呼び出しの直前に行う。共通仕様は12.3に従う。

#### 同時リクエスト時の競合制御

同一personに対して会話開始が同時実行された場合でも、`conversation_sessions.person_id` のUNIQUE制約によりsessionを1件だけ作成する。

このUNIQUE制約に競合したRequestは、DBエラーを `500 Internal Server Error` として返さず、`409 CONVERSATION_SESSION_EXISTS` として扱う。

409後は、既存の復旧手順どおり `GET /persons/{person_id}/conversation-session` で現在のsessionを取得して再開し、同じAI生成を自動で繰り返さない。

#### 過去記録の検証

`selected_past_record_id` が未選択（省略・`null`）でない場合、UUID形式が不正なら `422 Unprocessable Entity`、形式は正しいが対象の `acp_records` 自体が存在しない場合は `404 Not Found` とする。

対象recordが存在する場合、以下の利用条件を確認する。

- ログインユーザーに紐づく同じ本人の記録であること
- `category = person_words（大切なことば）` であること
- 親の `conversation_record（正式な会話記録）` が取消されていないこと
- 今回選択した項目と同じテーマに属する記録であること

対象recordが存在していても、いずれかの利用条件を満たさない場合は `400 INVALID_PAST_RECORD` としてRequestを拒否し、会話提案AIを実行しない。

#### Response

`201 Created`

```json
{
  "id": "session-uuid",
  "person_id": "person-uuid",
  "selected_item_id": 10,
  "opening_phrase": "最近、庭で過ごす時間はどう？",
  "follow_up_phrases": ["どんなところが好きなの？"],
  "current_stage": "proposal"
}
```

`follow_up_phrases（AIが提示した次の一歩）` がない場合は、空配列 `[]` を返す。

#### Error

- `409 CONVERSATION_SESSION_EXISTS`
  - 対象本人に既存の途中会話が存在する
- `404 Not Found` / `NOT_FOUND`
  - 対象の `person（本人）` が存在しない
  - `selected_item_id` に対応する `acp_items（ACP項目）` が存在しない
  - `selected_past_record_id` が指定され、その参照先の `acp_records（ACP記録）` が存在しない
  - Firebase Authentication上では認証済みだが、対応する `users（ユーザー）` がPostgreSQLに存在しない（`POST /me/sync` 前）
- `400 INVALID_PAST_RECORD`
  - `selected_past_record_id` が過去記録の利用条件を満たさない
- `422 Unprocessable Entity` / `VALIDATION_ERROR`
  - `selected_item_id` が未指定、またはRequestの入力値が不正
- `429 RATE_LIMIT_EXCEEDED`
  - 認証ユーザー単位の共通LLMレート制限を超過した
- `502 AI_PROPOSAL_FAILED`
  - providerのエラー応答、AI出力構造不正・必須項目欠落・文字数上限超過等、Responseを正常結果として利用できない（4.3参照）
- `503 AI_PROPOSAL_FAILED`
  - 接続失敗・timeout・providerの一時的障害や利用制限等（4.3参照）
  - Redisの障害によりアプリ自身のレート制限を判定できない（12.3参照）
- `500 INTERNAL_SERVER_ERROR`
  - API Key設定不備・Backend内部の想定外例外等、Backend側の問題（4.3参照）

#### レート制限超過時

- LLMを実行しない
- `conversation_sessions（途中会話）` を作成しない
- `429 Too Many Requests` を返す（共通Error Response・`Retry-After` の扱いは12.3参照）
- 画面10の入力内容はFrontendで保持する
- 制限解除後、同じ入力で再実行可能とする

Frontendは自動で連続再試行せず、待ってから再実行できることを案内する。正常生成後の「別案を出すための再生成」は、既存仕様どおり許可しない。

#### レート制限を判定できない場合（Redis障害時）

- LLMを実行しない
- `conversation_sessions（途中会話）` を作成しない
- `503 Service Unavailable` / `AI_PROPOSAL_FAILED` を返す
- 画面10の入力内容はFrontendで保持する
- 自動再試行は行わず、ユーザーの明示的な操作による再試行とする

#### AI提案失敗時

AI会話提案が、4.3で定義する502 / 503の技術的理由で失敗した場合のみ、同一入力で再試行可能とする。Backend内部の想定外例外・設定不備等は `500 INTERNAL_SERVER_ERROR` として区別する。

再試行は14章の共通方針に従い、ユーザーの明示的な操作で行う。Frontend・BackendによるLLM APIの自動再試行は行わない。

```text
AI会話提案失敗
↓
conversation_sessionsは作成しない
↓
画面10の入力内容をFrontend側で保持
↓
「もう一度試す」
↓
同じ入力内容で本APIを再実行
```

正常にAI会話提案が生成された後に、別案を得ることを目的として再生成する機能はMVPでは提供しない。

#### 処理成功後のResponse未受信からの復旧

BackendでAI生成・session作成まで成功したが、ResponseだけFrontendへ届かなかった場合、Frontendが同じRequestを再送すると、既存仕様どおり `409 CONVERSATION_SESSION_EXISTS` となる。

この場合、Frontendは `GET /persons/{person_id}/conversation-session` を実行し、現在のsessionを取得する。`session` が存在する場合は、`session.current_stage` に応じて既存の途中会話を再開する。

409をAI生成失敗として扱わず、同じAI生成を自動で繰り返さない。AI処理自体の技術的失敗である `502 / 503 AI_PROPOSAL_FAILED` は、既存仕様どおり再試行可能とする。

---

### 10.2 `GET /persons/{person_id}/conversation-session`

本人の現在の途中会話を取得する。

以下は `view` 省略時／`view=full` の通常再開用Responseである。未選定・無料対象外の存在案内には `view=summary` を使用する。本文の取得制限・追加応答・結果不明からの復旧は17.2.3節に従う。

本人1人につき最大1件。

#### Backend Validation

- Firebase認証済みであること
- 対象の `person（本人）` が存在すること
- 対象personがログインユーザーに紐づく本人であること

認証・対象personの存在・認可を確認した後に、対象personの `conversation_sessions（途中会話）` を取得する。

途中会話が存在しないこと自体はErrorとしない。

#### Response

本人が存在し、途中会話も存在する場合：

`200 OK`

```json
{
  "session": {
    "id": "session-uuid",
    "person_id": "person-uuid",
    "selected_item_id": 10,
    "opening_phrase": "...",
    "follow_up_phrases": [],
    "conversation_note": null,
    "draft_candidates": null,
    "current_stage": "proposal",
    "created_at": "...",
    "updated_at": "..."
  }
}
```

本人は存在するが、途中会話が存在しない場合：

`200 OK`

```json
{
  "session": null
}
```

初回利用時・正式保存後・途中会話破棄後などに正常に発生する状態として扱う。

Frontendは以下のように判定する。

- `session != null`：「前回の続き」等の再開導線を表示する
- `session == null`：再開導線を表示しない

途中会話が存在する場合は、`session.current_stage（現在の段階）` を参照し、再開画面を判断する。

#### Error

- `401 Unauthorized` / `AUTHENTICATION_REQUIRED`
  - 未認証
- `403 Forbidden` / `ACCESS_DENIED`
  - 他ユーザーに紐づく本人へのアクセス
- `404 Not Found` / `NOT_FOUND`
  - 対象の `person（本人）` が存在しない
  - Firebase Authentication上では認証済みだが、対応する `users（ユーザー）` がPostgreSQLに存在しない（`POST /me/sync` 前）

---

### 10.3 `PATCH /conversation-sessions/{session_id}/stage`

途中会話の `current_stage（現在の段階）` のみを更新する。

画面遷移に伴う状態更新に使用し、`conversation_note（振り返り原文）` や `draft_candidates（整理候補）` など、その他の途中データは本APIでは変更しない。

#### Request

| 項目            | 日本語     | 必須 | 内容          |
| --------------- | ---------- | ---- | ------------- |
| `current_stage` | 現在の段階 | 必須 | 遷移先のstage |

```json
{
  "current_stage": "reflection"
}
```

`current_stage（現在の段階）` は必須とする。

#### Frontendから許可する遷移

本APIをFrontendから呼び出して更新できる遷移は以下とする。

```text
proposal（会話提案）
↓
reflection（振り返り入力）

review（AI整理結果の確認・修正）
↓
confirmation（最終確認）

confirmation（最終確認）
↓
review（AI整理結果の確認・修正）
```

利用場面：

- 画面11「AI会話提案」から画面12「会話の振り返り入力」へ進む
- 画面13「AI整理結果の確認・修正」から画面14「最終確認」へ進む
- 画面14「最終確認」から画面13「AI整理結果の確認・修正」へ戻る

画面13から画面14へ進む際は、未保存変更があればdebounceを待たず `PATCH /conversation-sessions/{session_id}/draft` で最新の候補を保存してから、本APIを実行する。

以下の状態遷移は、会話整理AIの成功時にBackend内部で更新する。

```text
reflection
↓ POST /conversation-sessions/{session_id}/organize 成功
review
```

#### Backend Validation

以下を確認する。

- 対象の `conversation_session（途中会話）` が存在すること
- 対象sessionがログインユーザーに紐づく本人のデータであること
- Requestの `current_stage` が許可された値であること
- 現在のstageからRequestで指定されたstageへの遷移が許可されていること

`review → confirmation` の場合は、正式保存へ進める状態かをBackendで検証する。

- `draft_candidates（整理候補一覧）` が保存済みであり、`null` ではないこと
- 空配列 `[]` は正常値として許可し、候補1件以上を必須としないこと
- `category = uncertain` かつ `include_in_record = true` の候補が存在しないこと
- 保存対象候補のデータ形式が正しいこと

これにより、ACP記録0件で `conversation_note（振り返り原文）` のみ正式保存できる既存仕様を維持する。

`uncertain` の候補については、最終確認へ進む前に家族が以下のいずれかを行う。

- `person_words` へ分類変更する
- `family_insight` へ分類変更する
- `include_in_record = false` として正式保存対象から外す

Frontendから任意のstageへ自由に変更することはできない。

例えば、以下の遷移は許可しない。

```text
proposal
↓
confirmation
```

また、本APIではAI処理の成功を伴うstage遷移を直接指定できない。

例：

```text
reflection → review
```

は `POST /conversation-sessions/{session_id}/organize` のAI整理成功時にBackend内部で更新する。

`review → confirmation` は、本APIのValidationに成功した場合に更新する。`PATCH /conversation-sessions/{session_id}/draft` ではstageを変更しない。

#### Response

`200 OK`

```json
{
  "id": "session-uuid",
  "current_stage": "reflection",
  "updated_at": "2026-09-20T10:30:00+09:00"
}
```

#### Error

- `401 Unauthorized` / `AUTHENTICATION_REQUIRED`
  - 未認証
- `403 Forbidden` / `ACCESS_DENIED`
  - 他ユーザーに紐づく途中会話へのアクセス
- `404 Not Found` / `NOT_FOUND`
  - 対象の `conversation_session` が存在しない
  - Firebase Authentication上では認証済みだが、対応する `users（ユーザー）` がPostgreSQLに存在しない（`POST /me/sync` 前）
- `409 INVALID_STAGE_TRANSITION`
  - 現在のstageから指定stageへの遷移が許可されていない
- `422 Unprocessable Entity` / `VALIDATION_ERROR`
  - `current_stage` が未指定、または許可されていない値
  - `review → confirmation` 時に `draft_candidates` が未保存、または `null`（空配列 `[]` はエラーにしない）
  - `review → confirmation` 時に `include_in_record = true` の候補に `uncertain` が残っている
  - `review → confirmation` 時に保存対象候補のデータ形式が不正

---

### 10.4 `PATCH /conversation-sessions/{session_id}/reflection`

画面12で編集中の `conversation_note（振り返り原文）` のみを途中保存する。

本APIではAI整理を実行せず、`current_stage（現在の段階）` は `reflection（振り返り入力）` のままとする。

画面12では、最後の入力から1000ms操作がなかった時点でFrontendから本APIを実行する。画面遷移や「AIで整理する」実行時など、画面内で明示的な遷移操作を行う際は、未保存変更があればdebounceを待たず最新内容を保存する。

#### Request

| 項目                | 日本語               | 必須 | 内容                         |
| ------------------- | -------------------- | ---- | ---------------------------- |
| `conversation_note` | 会話後の振り返り原文 | 必須 | 文字列または `null`。空文字・空白のみも可。項目省略は不可 |

```json
{
  "conversation_note": "母は「できれば家で暮らしたいかな」と話していた。"
}
```

本APIの途中保存では、`conversation_note（振り返り原文）` を以下のように扱う。ユーザーが入力内容をすべて削除した状態も保存できるようにする。

| Requestの指定 | 扱い |
| --- | --- |
| 通常の文字列 | その内容を保存する |
| 空文字・空白のみ | `null` に正規化して保存する |
| 明示的な `null` | `null` として保存する |
| `conversation_note` 自体を省略 | `422 Unprocessable Entity` |

ただし、`POST /conversation-sessions/{session_id}/organize` および正式保存時は、従来どおり `conversation_note` を必須とし、`null`・空文字・空白のみは許可しない。

#### Backend Validation

- ログインユーザーが認証済みであること
- 対象の `conversation_session（途中会話）` が存在すること
- 対象sessionがログインユーザーに紐づく本人のデータであること
- `current_stage = reflection（振り返り入力）` であること
- `conversation_note` がRequestに指定されていること（文字列または `null`。空文字・空白のみも可）
- `conversation_note` の内容が最大800文字以内であること（4.8参照）

#### Backend処理

```text
認証・対象sessionの存在・所有者・入力値・stageを確認
↓
conversation_note が空文字・空白のみの場合は null に正規化し、明示的な null はそのまま扱う
↓
conversation_note を conversation_sessions へ保存
↓
current_stage = reflection のまま
```

#### Response

`200 OK`

```json
{
  "id": "session-uuid",
  "conversation_note": "母は「できれば家で暮らしたいかな」と話していた。",
  "current_stage": "reflection"
}
```

空文字・空白のみ、または明示的な `null` を保存した場合も `200 OK` とし、`current_stage = reflection` を維持する。

```json
{
  "id": "session-uuid",
  "conversation_note": null,
  "current_stage": "reflection"
}
```

#### Error

- `401 Unauthorized` / `AUTHENTICATION_REQUIRED`
  - 未認証
- `403 Forbidden` / `ACCESS_DENIED`
  - 他ユーザーに紐づく途中会話へのアクセス
- `404 Not Found` / `NOT_FOUND`
  - 対象の `conversation_session` が存在しない
  - Firebase Authentication上では認証済みだが、対応する `users（ユーザー）` がPostgreSQLに存在しない（`POST /me/sync` 前）
- `409 INVALID_STAGE`
  - `current_stage` が `reflection（振り返り入力）` ではない
- `422 Unprocessable Entity` / `VALIDATION_ERROR`
  - `conversation_note` が未指定

---

### 10.5 `POST /conversation-sessions/{session_id}/organize`

家族が入力した `conversation_note（振り返り原文）` を途中保存した後、会話整理AIを実行する。

AI整理に失敗した場合でも、家族が入力した振り返り原文を失わず、同じ内容で再試行できるようにする。

#### Request

| 項目                | 日本語               | 必須 | 内容                         |
| ------------------- | -------------------- | ---- | ---------------------------- |
| `conversation_note` | 会話後の振り返り原文 | 必須 | 家族が会話後に入力した自然文 |

```json
{
  "conversation_note": "母は「できれば家で暮らしたいかな」と話していた。畑の様子も気になっているのかな、と私は感じた。"
}
```

`conversation_note（振り返り原文）` は必須とし、空文字・空白のみの入力は許可しない。

#### Backend Validation

以下を確認する。

- 対象の `conversation_session（途中会話）` が存在すること
- 対象sessionがログインユーザーに紐づく本人のデータであること
- `conversation_note（振り返り原文）` が入力されていること
- `conversation_note` が空文字・空白のみではないこと
- `conversation_note` が最大800文字以内であること（4.8参照）
- `current_stage = reflection（振り返り入力）` であること

`current_stage` が `reflection` 以外の場合は、会話整理AIを実行しない。

#### 同時リクエスト時の競合制御

同一sessionについて、AI整理処理は同時に1件のみ実行可能とする。原文保存・AI整理・結果反映の一連の処理を同一session内で排他制御する。

既に同一sessionのAI整理処理が実行中の場合、後から来たRequestは処理へ進めず、AIを実行せずに `409 Conflict` / `AI_PROCESSING` を返す。

```json
{
  "error": {
    "code": "AI_PROCESSING",
    "message": "AIによる整理処理を実行中です。しばらくしてから現在の状態を確認してください。"
  }
}
```

排他制御はsessionごとのRedis lock（`SET NX`＋有効期限）で行う。lockを取得できない後続Requestは、`conversation_note` の保存もAI実行も行わずに `409 AI_PROCESSING` を返す。Redisの障害でlockを取得できない場合は、AIを実行せず、12.3のRedis障害時と同様に `503 AI_ORGANIZATION_FAILED` とする。lockの有効期限はLLM呼び出しのtimeoutより十分長くし、処理終了時は自Requestが取得したlockだけを解放する。新しい `current_stage` は追加しない。

`PATCH /conversation-sessions/{session_id}/reflection` はこのlockの対象外とする。AI整理の結果を保存する際は、対象sessionの行ロック下で、DB上の最新 `conversation_note` がAIへ渡した原文と一致するかを確認する。AI処理中に原文が更新されていた場合は、古い原文から生成した候補を最新の原文と組み合わせて保存しないよう、`draft_candidates` と `current_stage` を更新せず（`reflection` のまま、最新の原文は保持）、`409 CONVERSATION_NOTE_CHANGED` を返す。最新の原文によるAI整理は、利用者の操作で再実行する。

#### Backend処理

```text
conversation_note を conversation_sessions へ保存
↓
LLM呼び出し直前にRedisで共通レート制限を確認
├─ 超過：LLMを実行せず429を返して終了
│         conversation_noteは保持、draft_candidatesは作成・更新しない
│         current_stage = reflection のまま
└─ 実行可能：1回としてカウント
↓
会話整理AIを実行
↓
AI出力全体の構造を検証
↓
行ロック下で、最新のconversation_noteがAIへ渡した原文と一致するか確認
├─ 不一致：409 CONVERSATION_NOTE_CHANGED（draft_candidates・current_stageは更新しない）
└─ 一致：次へ
↓
成功（候補0件も正常）
├─ AI出力をアプリ用 draft_candidates へ変換
├─ Backendで各候補にUUID形式の draft_id と分類別の include_in_record 初期値を付与
├─ draft_candidates を保存
└─ current_stage = review

失敗（AI出力構造不正を含む）
├─ conversation_note は保持
├─ draft_candidates は新規作成・更新しない
└─ current_stage = reflection のまま
```

AI通信より先に `conversation_note（振り返り原文）` を保存する。

認証・認可・Request Validation・stage等の業務Validationを通過した後、最新の `conversation_note` を保存し、その後LLM呼び出し直前にレート制限を確認する。共通仕様は12.3に従う。

画面12では `PATCH /conversation-sessions/{session_id}/reflection` による途中保存を行うが、本APIの実行時にもRequestの最新 `conversation_note` を保存してからAI処理を行う。

これにより、AI整理が技術的理由で失敗した場合でも、家族が入力した振り返り原文を失わず、同じ内容でAI整理を再試行できるようにする。

再試行時にFrontendから新しい `conversation_note` が送信された場合は、その内容で途中保存データを更新したうえで、最新版の原文を会話整理AIへ送信する。

#### AI出力の検証・候補変換

AI出力全体をStructured Output / PydanticのSchemaで検証した後、12.2のルールに従って `draft_candidates` へ変換する。各候補の `text` が300文字を超える場合もSchema Validation失敗とする（4.8参照）。

必須項目欠落、`text` の型不正、`category` の許可値違反、Schema不適合などは正常なAI整理結果として扱わず、4.3に従って `502 AI_ORGANIZATION_FAILED` とする。この場合、`conversation_note` は保持し、`draft_candidates` は作成・更新せず、`current_stage = reflection` のままとする。部分的に正しい候補だけを採用して保存しない。既存のAI整理再試行方針を維持する。

#### 状態遷移

AI整理に成功した場合のみ、

```text
reflection（振り返り入力）
↓
review（AI整理結果の確認・修正）
```

へ進める。

AI整理に失敗した場合は、

```text
current_stage = reflection
```

のままとし、次の段階へ進めない。

#### Response

AI整理に成功した場合：

`200 OK`

```json
{
  "draft_candidates": [
    {
      "draft_id": "550e8400-e29b-41d4-a716-446655440001",
      "text": "できれば家で暮らしたいかな",
      "category": "person_words",
      "include_in_record": true
    },
    {
      "draft_id": "550e8400-e29b-41d4-a716-446655440002",
      "text": "畑の様子も気になっているのかな、と感じた",
      "category": "family_insight",
      "include_in_record": true
    }
  ],
  "current_stage": "review"
}
```

ACP記録として切り出せる候補が0件の場合も正常なAI整理成功とし、`200 OK` で以下を返す。

```json
{
  "draft_candidates": [],
  "current_stage": "review"
}
```

家族は画面13で確認し、必要に応じて候補を手動追加できる。追加しなければ、既存の確認手順を経て振り返り原文のみの正式保存へ進める。候補0件をAIエラーとして扱わない。

#### Error

- `401 Unauthorized` / `AUTHENTICATION_REQUIRED`
  - 未認証
- `403 Forbidden` / `ACCESS_DENIED`
  - 他ユーザーに紐づく途中会話へのアクセス
- `404 Not Found` / `NOT_FOUND`
  - 対象の `conversation_session` が存在しない
  - Firebase Authentication上では認証済みだが、対応する `users（ユーザー）` がPostgreSQLに存在しない（`POST /me/sync` 前）
- `409 INVALID_STAGE`
  - `current_stage` が `reflection（振り返り入力）` ではない
- `422 Unprocessable Entity` / `VALIDATION_ERROR`
  - `conversation_note` が未指定、空文字、または空白のみ
- `409 AI_PROCESSING`
  - 同一sessionですでにAI整理処理が進行中
- `409 CONVERSATION_NOTE_CHANGED`
  - AI整理中に `PATCH .../reflection` で振り返り原文が更新されたため、整理結果を保存しなかった
- `429 RATE_LIMIT_EXCEEDED`
  - 認証ユーザー単位の共通LLMレート制限を超過した
- `502 AI_ORGANIZATION_FAILED`
  - providerのエラー応答、AI出力の必須項目欠落・型不正・許可値違反・Schema不適合・文字数上限超過等（4.3参照）
- `503 AI_ORGANIZATION_FAILED`
  - 接続失敗・timeout・providerの一時的障害や利用制限等（4.3参照）
  - Redisの障害によりアプリ自身のレート制限を判定できない（12.3参照）
- `500 INTERNAL_SERVER_ERROR`
  - API Key設定不備・Backend内部の想定外例外等、Backend側の問題（4.3参照）

AI整理が技術的理由で失敗した場合：

- `conversation_note（振り返り原文）` は保存済みの状態を保持する
- `draft_candidates（確認・修正中の整理候補）` は新規作成・更新しない
- `current_stage（現在の段階）` は `reflection（振り返り入力）` のままとする
- ユーザーは同じ振り返り原文で「もう一度試す」ことができる

#### レート制限超過時

- LLMを実行しない
- `429 Too Many Requests` を返す（共通Error Response・`Retry-After` の扱いは12.3参照）
- 保存済みの最新 `conversation_note（振り返り原文）` は保持する
- `current_stage` は `reflection` のままとする
- `draft_candidates` は作成・更新しない
- 制限解除後、最新の `conversation_note` で再実行可能とする

Frontendは自動で連続再試行せず、待ってから再実行できることを案内する。

#### レート制限を判定できない場合（Redis障害時）

- LLMを実行しない
- `503 Service Unavailable` / `AI_ORGANIZATION_FAILED` を返す
- 判定前に保存した最新の `conversation_note（振り返り原文）` は保持する
- `current_stage` は `reflection` のままとする
- `draft_candidates` は作成・更新しない
- 自動再試行は行わず、ユーザーの明示的な操作による再試行とする

#### 再試行

AI整理の技術的失敗後は、本APIを再実行できる。

再試行は14章の共通方針に従い、ユーザーの明示的な操作で行う。Frontend・BackendによるLLM APIの自動再試行は行わない。

```text
AI整理失敗
↓
conversation_note は保存済み
↓
current_stage = reflection
↓
「もう一度試す」
↓
同じ、または画面12で修正した最新版の原文でAI整理を再実行
```

正常にAI整理が完了し、`draft_candidates` が生成されて `current_stage = review` へ進んだ後は、別案を得ることを目的とした再生成はMVPでは提供しない。

#### 処理成功後のResponse未受信からの復旧

BackendでAI整理・`draft_candidates` 保存・`current_stage = review` への更新まで成功したが、ResponseだけFrontendへ届かなかった場合、Frontendがorganizeを再送すると、stageが既に `review` のため、既存仕様どおり `409 INVALID_STAGE` となる。

この場合、Frontendは `GET /persons/{person_id}/conversation-session` を実行し、対象本人の現在状態を取得する。`session.current_stage = review` であれば、前回のAI整理は成功済みとして、保存済みの内容を使用して画面13「AI整理結果の確認・修正」から再開する。AI整理を再実行しない。

409をAI整理自体の失敗として扱わず、AI処理を自動再実行しない。AI処理自体の技術的失敗である `502 / 503 AI_ORGANIZATION_FAILED` は、既存仕様どおり再試行可能とする。

---

### 10.6 `PATCH /conversation-sessions/{session_id}/draft`

画面13で家族が確認・修正している `draft_candidates（整理候補一覧）` のみを途中保存する。

`current_stage（現在の段階）` は `review（AI整理結果の確認・修正）` のままとし、本APIでは `confirmation（最終確認）` へ進めない。

画面13では、最後の修正から1000ms操作がなかった時点でFrontendから本APIを実行する。「内容を確認する」やその他の画面内で明示的な遷移操作を行う際は、未保存変更があればdebounceを待たず最新内容を保存する。

#### Request

| 項目               | 日本語       | 必須 | 内容                                   |
| ------------------ | ------------ | ---- | -------------------------------------- |
| `draft_candidates` | 整理候補一覧 | 必須 | 家族が確認・修正した現在の整理候補一覧 |

```json
{
  "draft_candidates": [
    {
      "draft_id": "550e8400-e29b-41d4-a716-446655440001",
      "text": "できれば家で暮らしたいかな",
      "category": "person_words",
      "include_in_record": true
    },
    {
      "draft_id": "550e8400-e29b-41d4-a716-446655440002",
      "text": "畑の様子も気になっているのかな、と感じた",
      "category": "family_insight",
      "include_in_record": false
    }
  ]
}
```

`draft_candidates（整理候補一覧）` 自体は必須とする。

ただし、すべての候補を「今回は残さない」とした場合など、正式保存するACP記録が0件になることを許可するため、空配列 `[]` も有効な値とする。

各候補では、以下を必須とする。

- `draft_id（一時候補ID）`
- `text（候補文）`
- `category（分類）`
- `include_in_record（正式記録に残すか）`

`sort_order（表示順）` はFrontendから送信しない。

#### 画面13での編集・候補追加

家族は以下を行える。

- `text` の修正
- `category` の変更
- `include_in_record` の変更
- 候補の追加

MVPでは候補を物理的に削除する専用操作は必須とせず、保存しない候補は `include_in_record = false` とする。

手動追加する候補には、Frontendが候補追加時にUUID形式の一意な `draft_id` を生成して付与し、初期値を `category = uncertain`、`include_in_record = false` とする。Backendでは `draft_id` の必須・UUID形式・同一配列内重複を検証する。家族が内容を確認し、`person_words` または `family_insight` に分類したうえで保存対象へ変更できる。

手動追加候補も現在の `draft_candidates` に含めて本APIへ送信し、正式保存時にはAI生成候補と同じValidationを適用する。

候補追加によって `review → confirmation` のValidationは変更しない。`draft_candidates = null` は不可、`[]` は正常とし、`uncertain` かつ `include_in_record = true` の候補、または保存対象候補の構造不正がある場合は進めない。

#### Validation

一時候補の `category（分類）` として、以下を許可する。

- `person_words（大切なことば候補）`
- `family_insight（家族の気づき候補）`
- `uncertain（AIでは判断できない）`

編集中の内容を途中保存するため、以下の組み合わせも許可する。

```text
category = uncertain
AND
include_in_record = true
```

この組み合わせを拒否するValidationは、本APIでは行わず、`PATCH /conversation-sessions/{session_id}/stage` で `review → confirmation` へ進む際に行う。

`include_in_record = false` の候補は正式保存対象外とする。

また、`text（候補文）` は空文字・空白のみを許可しない。

#### Backend Validation

以下を確認する。

- 対象の `conversation_session（途中会話）` が存在すること
- 対象sessionがログインユーザーに紐づく本人のデータであること
- `current_stage = review（AI整理結果の確認・修正）` であること
- `draft_candidates` が指定されていること
- 各候補に `draft_id / text / category / include_in_record` が存在すること
- 各候補の `draft_id` がUUID形式の文字列であること
- 同一 `draft_candidates` 内で `draft_id` が重複していないこと
- `category` が許可された値であること
- `text` が空文字・空白のみではないこと
- 各候補の `text` が最大300文字以内であること（手動追加候補も同じ。4.8参照）

#### Backend処理

```text
家族が確認・修正している draft_candidates を保存
↓
current_stage = review のまま
```

画面13から「内容を確認する」で画面14へ進む際は、未保存変更があれば本APIで最新内容を保存した後、`PATCH /conversation-sessions/{session_id}/stage` を `current_stage = confirmation` で実行する。

本APIでは、`sort_order（表示順）` の採番は行わない。

正式保存時に、`include_in_record = true` の候補を `draft_candidates` の配列順に取り出し、Backend側で `sort_order` を `1, 2, 3...` と連番で付与して `acp_records（ACP記録）` へ保存する。

この `sort_order` は重要度や優先順位を表すものではなく、同一会話内の表示順としてのみ使用する。

#### Response

`200 OK`

```json
{
  "draft_candidates": [
    {
      "draft_id": "550e8400-e29b-41d4-a716-446655440001",
      "text": "できれば家で暮らしたいかな",
      "category": "person_words",
      "include_in_record": true
    },
    {
      "draft_id": "550e8400-e29b-41d4-a716-446655440002",
      "text": "畑の様子も気になっているのかな、と感じた",
      "category": "family_insight",
      "include_in_record": false
    }
  ],
  "current_stage": "review"
}
```

空配列の場合も正常とする。

```json
{
  "draft_candidates": [],
  "current_stage": "review"
}
```

#### Error

- `401 Unauthorized` / `AUTHENTICATION_REQUIRED`
  - 未認証
- `403 Forbidden` / `ACCESS_DENIED`
  - 他ユーザーに紐づく途中会話へのアクセス
- `404 Not Found` / `NOT_FOUND`
  - 対象の `conversation_session` が存在しない
  - Firebase Authentication上では認証済みだが、対応する `users（ユーザー）` がPostgreSQLに存在しない（`POST /me/sync` 前）
- `409 INVALID_STAGE`
  - `current_stage` が `review（AI整理結果の確認・修正）` ではない
- `422 Unprocessable Entity` / `VALIDATION_ERROR`
  - `draft_candidates` が未指定
  - 各候補の必須項目が不足している
  - `draft_id` がUUID形式ではない、または同一 `draft_candidates` 内で重複している
  - `category` が許可値ではない
  - `text` が空文字・空白のみ

---

### 10.7 `POST /conversation-sessions/{session_id}/complete`

途中会話を正式な会話記録として保存する。

家族が画面14「最終確認・保存」で内容を確認し、「この内容で保存」を実行した場合に使用する。

正式保存は `conversation_records（正式な会話記録）` と `acp_records（ACP記録）` を一連の処理として保存し、すべて成功した場合のみ確定する。

#### Request

Request Bodyは使用しない。

正式保存する内容は、対象の `conversation_sessions（途中会話）` に保存されている以下の情報を使用する。

- `person_id（本人ID）`
- `selected_item_id（選択した小項目／STEP ID）`
- `conversation_note（振り返り原文）`
- `opening_phrase（AIが提示した話しかけ方）`
- `follow_up_phrases（AIが提示した次の一歩）`
- `draft_candidates（確認・修正済み整理候補）`

`draft_id` は正式保存対象データに含めず、`acp_records.id` に引き継がない。AI生成候補・手動追加候補とも同じValidationを適用し、`include_in_record = true` かつ `category` が `person_words` または `family_insight` の候補のみをACP記録として保存する。`uncertain` は正式保存しない。

#### 冪等性確認

正式保存処理を開始する前に、まず

`conversation_records.source_session_id = session_id`

の正式記録がすでに存在するか確認する。

- 既に存在する場合
  - 既存の `conversation_record` がログインユーザーに紐づく本人の記録であることを確認する
  - 認可できない場合は `403 Forbidden` とする
  - 新しい正式記録は作成しない
  - `invalidated_at IS NULL` の場合は、有効な既存の `conversation_record` を `200 OK` で返す
  - `invalidated_at IS NOT NULL` の場合は、`409 Conflict` / `RECORD_INVALIDATED` を返す
  - 取消済みの場合も、取消を解除せず、sessionを復活させず、同じ内容を再保存しない
- 存在しない場合
  - `conversation_sessions` を取得する
  - 取得した `conversation_session` がログインユーザーに紐づく本人のデータであることを確認する
  - 認可できない場合は `403 Forbidden` とする
  - 通常の正式保存処理へ進む

これにより、正式保存自体は成功していたものの、通信エラー等でFrontendが成功レスポンスを受け取れず再試行した場合でも、同じ会話記録が二重保存されることを防ぐ。

また、冪等性確認によって既存記録が見つかった場合でも、認可確認を省略せず、他ユーザーの記録を返さないようにする。

`409 RECORD_INVALIDATED` は、以前の正式保存自体は成功しているが、その正式記録がその後取り消された状態を表す。

#### 同時保存時のUNIQUE競合

`source_session_id` による冪等性は、正式保存の同時実行時にも維持する。

2つのRequestが同時に既存recordなしと判定し、INSERT時に `conversation_records.source_session_id` のUNIQUE競合が発生した場合は、以下の順で処理する。

1. 重複recordを新規作成・確定しない
2. 競合したtransactionを適切にrollbackする
3. `source_session_id` で既存の `conversation_record` を再取得する
4. 既存recordがログインユーザーに紐づく本人の記録であることを確認する
5. 認可できる場合は取消状態を確認し、有効な既存recordは `200 OK`、取消済みrecordは `409 RECORD_INVALIDATED` を返す。認可できない場合は既存仕様どおり `403 Forbidden` とする

このUNIQUE競合を `500 Internal Server Error` としてFrontendへ返さない。200のResponse形式は、既存の冪等性による既存記録返却時と同じとする。

#### 保存前検証

以下を確認する。

- 対象の `conversation_session（途中会話）` が存在すること
- 対象sessionがログインユーザーに紐づく本人のデータであること
- `conversation_note（振り返り原文）` が存在すること
- `conversation_note` が空文字・空白のみではないこと
- `conversation_note` が最大800文字以内であること（4.8参照）
- `current_stage = confirmation（最終確認）` であること
- `draft_candidates（整理候補一覧）` が存在すること
- `include_in_record = true` の候補に `uncertain` が残っていないこと
- `include_in_record = true` の候補が0件でも可

`draft_candidates = []` の場合や、すべての候補が `include_in_record = false` の場合も正式保存可能とする。

この場合、`conversation_records（正式な会話記録）` のみを作成し、`acp_records（ACP記録）` は0件となる。

#### 保存処理内の再確認・draft更新／session破棄との競合

正式保存時には、事前の保存前検証だけに依存せず、保存処理内でsessionの最新状態・`current_stage`・保存対象データを再確認する。

正式保存とdraft更新または途中会話破棄が競合した場合も、保存処理時点の最新session状態に対して、既存の存在確認・stage・保存データのValidationを適用する。

- sessionが既に存在しない場合は `404 Not Found` とする。ただしcompleteで同じ `source_session_id` の正式記録が存在する場合は、既存の冪等性確認を優先し、所有者確認後、有効な既存recordは200、取消済みrecordは `409 RECORD_INVALIDATED` を返す
- stage条件のある処理で期待するstageではない場合は、既存の `409 INVALID_STAGE` を使用する
- draftの `review`、completeの `confirmation` という既存の条件を維持し、session破棄には新しいstage条件を追加しない

具体的なDBロック方式はBackend実装時に決定する。正式記録・ACP記録の作成とsession削除を同一transactionで行う基本方針は変更しない。

#### `sort_order（表示順）` の採番

Frontendから `sort_order（表示順）` は送信しない。

正式保存時に、`draft_candidates` から `include_in_record = true` の候補のみを配列順に取り出し、Backend側で `sort_order` を `1, 2, 3...` と連番で付与する。

例：

```text
draft_candidates

1. 候補A
   include_in_record = true

2. 候補B
   include_in_record = false

3. 候補C
   include_in_record = true
```

正式保存：

```text
候補A → sort_order = 1
候補C → sort_order = 2
```

`sort_order` は「大切さ」や「優先順位」を表すものではなく、同一会話内の表示順としてのみ使用する。

#### Backend処理

```text
source_session_id = session_id の正式記録を確認
↓
既に存在
├─ 認可確認
└─ 取消状態確認
   ├─ invalidated_at IS NULL：既存の conversation_record を返す（200 OK）
   └─ invalidated_at IS NOT NULL：409 RECORD_INVALIDATED（新規作成・取消解除・session復活・再保存はしない）

存在しない
↓
conversation_sessions取得
↓
認可確認
↓
保存前検証
↓
transaction開始
↓
sessionの最新状態・current_stage・保存対象データを再確認
↓
conversation_records作成
↓
include_in_record = true の候補を抽出
↓
Backend側で sort_order を1から採番
↓
acp_recordsを0件以上作成
↓
conversation_sessions削除
↓
commit
```

#### トランザクション

以下は同一トランザクション内で実行する。

- `conversation_records（正式な会話記録）` の作成
- `acp_records（ACP記録）` の作成
- `conversation_sessions（途中会話）` の削除

途中でいずれかの処理に失敗した場合は `rollback（ロールバック）` し、正式保存側の変更をすべて取り消す。

その場合、`conversation_sessions（途中会話）` は保持する。

これにより、家族が入力・確認した内容を失わず、正式保存を再試行できるようにする。

#### Response

新規に正式保存した場合：

`201 Created`

```json
{
  "record_id": "record-uuid",
  "created_at": "2026-09-20T10:00:00+09:00"
}
```

正式保存成功後の通信エラー等により再試行され、同じ `source_session_id` の正式記録が既に存在し、所有者確認済みかつ `invalidated_at IS NULL` の場合：

`200 OK`

```json
{
  "record_id": "record-uuid",
  "created_at": "2026-09-20T10:00:00+09:00"
}
```

既存記録がある場合は新しい正式記録を作成しない。

同じ `source_session_id` の正式記録が既に存在し、所有者確認済みかつ `invalidated_at IS NOT NULL` の場合：

`409 Conflict`

```json
{
  "error": {
    "code": "RECORD_INVALIDATED",
    "message": "この記録はすでに取り消されています。"
  }
}
```

この場合、新規recordを作成せず、取消を解除せず、sessionを復活させず、同じ内容を再保存しない。

#### Error

- `401 Unauthorized` / `AUTHENTICATION_REQUIRED`
  - 未認証
- `403 Forbidden` / `ACCESS_DENIED`
  - 他ユーザーに紐づく途中会話または正式記録へのアクセス
- `404 Not Found` / `NOT_FOUND`
  - 対象の途中会話も、同じ `source_session_id` の正式記録も存在しない
  - Firebase Authentication上では認証済みだが、対応する `users（ユーザー）` がPostgreSQLに存在しない（`POST /me/sync` 前）
- `409 INVALID_STAGE`
  - `current_stage` が `confirmation（最終確認）` ではない
- `409 RECORD_INVALIDATED`
  - `source_session_id` に対応する既存正式記録が取消済み
- `422 Unprocessable Entity` / `VALIDATION_ERROR`
  - `conversation_note` が存在しない、または空文字・空白のみ
  - 正式保存対象の候補に `uncertain` が残っている
  - 正式保存データの形式が不正
- `500 Internal Server Error` / `INTERNAL_SERVER_ERROR`
  - 正式保存処理中の想定外エラー

#### 保存失敗時

正式保存中にエラーが発生した場合：

```text
正式保存失敗
↓
transactionをrollback
↓
conversation_records / acp_records は確定しない
↓
conversation_sessions は保持
↓
ユーザーは「もう一度保存」できる
```

保存失敗によって、家族が入力した振り返り原文や確認・修正済み候補を失わせない。

#### 再試行

正式保存が失敗した場合は、保持されている `conversation_sessions（途中会話）` を使用して本APIを再実行できる。

正式保存自体は既に成功していたものの、通信エラーによってFrontendが成功レスポンスを受け取れなかった場合は、`source_session_id（元の途中会話ID）` による冪等性確認を行う。所有者確認後、有効な既存正式記録は200で返し、取消済みの場合は `409 RECORD_INVALIDATED` を返す。

同一の途中会話から正式記録を二重作成しない。

---

### 10.8 `DELETE /conversation-sessions/{session_id}`

正式保存前の `conversation_session（途中会話）` を破棄する。

本APIは、ユーザーが現在の途中会話を終了し、新しい会話を始めることを明示的に選択した場合に使用する。

`conversation_sessions（途中会話）` は正式記録ではないため、ユーザー確認後であれば物理削除してよい。

#### 使用場面

対象本人に途中会話が存在する状態で、新しい会話を始めようとした場合に使用する。

Frontendでは、削除APIを実行する前に確認ダイアログを表示する。

例：

> 現在の途中の会話を終了して、新しい会話を始めますか？\
> 保存前の振り返りや修正中の内容も削除されます。

ユーザーが明示的に了承した場合のみ、本APIを実行する。

#### Backend Validation

以下を確認する。

- 対象の `conversation_session（途中会話）` が存在すること
- 対象sessionがログインユーザーに紐づく本人のデータであること

#### Backend処理

```text
conversation_session取得
↓
認可確認
↓
conversation_sessionsを物理削除
↓
完了
```

`conversation_sessions（途中会話）` に含まれる以下の一時データも、sessionの削除とともに失われる。

- `trigger（今回のきっかけ）`
- `selected_past_record_id（選択した過去の大切なことばID）`
- `opening_phrase（AIが提示した話しかけ方）`
- `follow_up_phrases（AIが提示した次の一歩）`
- `conversation_note（振り返り原文）`
- `draft_candidates（確認・修正中の整理候補）`
- `current_stage（現在の段階）`

本APIでは、`conversation_records（正式な会話記録）` および `acp_records（ACP記録）` は削除しない。

#### Response

削除成功時：

`204 No Content`

Response Bodyは返さない。

#### Error

- `401 Unauthorized` / `AUTHENTICATION_REQUIRED`
  - 未認証
- `403 Forbidden` / `ACCESS_DENIED`
  - 他ユーザーに紐づく途中会話へのアクセス
- `404 Not Found` / `NOT_FOUND`
  - 対象の `conversation_session` が存在しない
  - Firebase Authentication上では認証済みだが、対応する `users（ユーザー）` がPostgreSQLに存在しない（`POST /me/sync` 前）

#### 正式記録との違い

正式保存済みの記録は本APIでは削除しない。

```text
conversation_sessions（途中会話）
→ 保存前の下書き
→ ユーザー確認後に物理削除可能

conversation_records（正式な会話記録）
acp_records（ACP記録）
→ 保存後の正式記録
→ 物理削除しない
→ 誤登録時は invalidate（取消）を使用
```

#### 注意事項

途中会話の破棄は取り消しできない。

そのため、Frontendでは必ず確認ダイアログを表示し、ユーザーが破棄することを明示的に選択した場合のみ実行する。

---

## 11. 記録API

### 11.1 `GET /persons/{person_id}/conversation-records`

本人の有効な会話記録一覧を取得する。

画面16「これまでの記録」では、対象本人の有効な会話記録を新しい順で取得する。

また、本人ホームの「最近の大切なことば」を表示する場合は、`has_person_words=true` と `limit=1` を組み合わせ、**大切なことばを1件以上含む有効な会話記録のうち最新1件**を取得する。

#### Query Parameters

| パラメータ         | 日本語                       | 必須 | 内容                                                                            |
| ------------------ | ---------------------------- | ---- | ------------------------------------------------------------------------------- |
| `limit`            | 取得件数                     | 任意 | 取得する会話記録の最大件数。1以上の整数                                         |
| `has_person_words` | 大切なことばを含む記録に限定 | 任意 | `true` の場合、`person_words（大切なことば）` を1件以上含む会話記録のみ取得する |

`limit` を指定しない場合は、対象本人の有効な会話記録を新しい順で取得する。

`has_person_words=true` の場合は、`acp_records（ACP記録）` に `category = person_words（大切なことば）` が1件以上存在する会話記録のみを取得する。

#### 記録一覧での利用

画面16「これまでの記録」では、対象本人の有効な会話記録を新しい順で取得する。
テーマによる絞り込みは、取得済みの会話記録を `theme.id` でFrontend側で行い、`theme_id` クエリパラメータは追加しない。

```http
GET /persons/{person_id}/conversation-records
```

取得条件：

```text
person_id = 対象本人
AND invalidated_at IS NULL
ORDER BY created_at DESC
```

#### 本人ホームでの利用

本人ホームの「最近の大切なことば」では、**大切なことばを1件以上含む有効な会話記録のうち最新1件**を取得する。

```http
GET /persons/{person_id}/conversation-records?has_person_words=true&limit=1
```

取得条件：

```text
person_id = 対象本人
AND invalidated_at IS NULL
AND category = person_words のACP記録が1件以上存在
ORDER BY created_at DESC
LIMIT 1
```

取得した会話記録に複数の `person_words（大切なことば）` がある場合は、`sort_order（表示順）` の昇順で並べる。

本人ホームでは、そのうち先頭の1件のみを表示する。

この `sort_order` は「大切さ」や「優先順位」を表すものではなく、同一会話内の表示順として機械的に使用する。

本人ホームには以下を表示する。

- テーマ
- 最新の `person_words（大切なことば）` 1件
- 記録日時
- 記録詳細への導線

以下は本人ホームには表示しない。

- `family_insight（家族の気づき）`
- `conversation_note（振り返り原文）`
- AIが提示した会話提案

#### Backend Validation

以下を確認する。

- 対象の `person（本人）` が存在すること
- 対象personがログインユーザーに紐づく本人であること
- `limit` が指定されている場合、1以上の整数であること
- `has_person_words` が指定されている場合、真偽値として解釈可能であること

#### Backend処理

```text
person取得
↓
認可確認
↓
invalidated_at IS NULL の会話記録を取得
↓
has_person_words=true の場合
person_wordsを1件以上含む記録だけに絞り込み
↓
created_at DESC で並び替え
↓
limit がある場合は件数を制限
↓
一覧画面に必要な最小データを返す
```

`person_words（大切なことば）` は、同一会話内では `sort_order（表示順）` の昇順で返す。

#### Response

`200 OK`

```json
{
  "records": [
    {
      "id": "record-uuid",
      "created_at": "2026-09-20T10:00:00+09:00",
      "theme": {
        "id": 4,
        "name": "これからの暮らし・過ごし方"
      },
      "selected_item": {
        "id": 10,
        "name": "暮らしの中で守りたいこと"
      },
      "person_words": ["できれば家で暮らしたいかな"],
      "has_reflection_only": false
    }
  ]
}
```

一覧画面に必要な最小データを返す。

対象personが存在し、認可確認を通過したうえで取得対象の正式記録が0件の場合も正常応答とし、`200 OK` で以下を返す。共通仕様どおり、配列0件は `[]` とする。

```json
{
  "records": []
}
```

`has_reflection_only` は、`conversation_note（振り返り原文）` のみが正式記録として残っており、その会話に紐づく `acp_records（ACP記録）` が1件も存在しないかを表すbooleanとする。

| 保存されているACP記録 | `has_reflection_only` |
| --- | --- |
| `acp_records` が0件 | `true` |
| `person_words（大切なことば）` が1件以上 | `false` |
| `family_insight（家族の気づき）` が1件以上 | `false` |

保存内容を分類別に表すと、`person_words = []` かつ `family_insights = []` の場合のみ `true` とする。`person_words = []` でも `family_insights = ["家族の気づき"]` のように家族の気づきが存在する場合は `false` とする。

この値は「大切なことばが存在するか」ではなく、「ACP記録がなく、振り返り原文のみの記録か」を表す。判定は、その会話に紐づくACP記録全体を対象とする。

ACP記録が0件で、振り返り原文のみを保存した会話記録も通常の記録一覧には含める。

その場合：

```json
{
  "person_words": [],
  "has_reflection_only": true
}
```

とする。

ただし、`has_person_words=true` を指定した場合は、このような記録は取得対象外となる。

#### Error

- `401 Unauthorized` / `AUTHENTICATION_REQUIRED`
  - 未認証
- `403 Forbidden` / `ACCESS_DENIED`
  - 他ユーザーに紐づく本人の記録一覧へのアクセス
- `404 Not Found` / `NOT_FOUND`
  - 対象の `person（本人）` が存在しない
  - Firebase Authentication上では認証済みだが、対応する `users（ユーザー）` がPostgreSQLに存在しない（`POST /me/sync` 前）
- `422 Unprocessable Entity` / `VALIDATION_ERROR`
  - `limit` が1未満、整数ではない等の不正な値
  - `has_person_words` の値が不正

#### ページネーション

MVPではページネーションは実装しない。

`limit` は、本人ホーム等で必要な件数のみ取得するための単純な取得件数制限として使用する。

データ量増加時に、ページネーションの追加を将来検討する。

---

### 11.2 `GET /conversation-records/{record_id}`

本人の正式な会話記録の詳細を取得する。

記録詳細画面では、本人の「大切なことば」を中心に、その会話に紐づく家族の気づき・振り返り原文・AIが提示した会話提案を確認できるようにする。

#### Backend Validation

以下を確認する。

- 対象の `conversation_record（正式な会話記録）` が存在すること
- 対象記録がログインユーザーに紐づく本人の記録であること
- `invalidated_at（取消日時）` が `NULL` であり、有効な記録であること

取消済み記録は通常の記録詳細取得対象としない。

#### Backend処理

```text
conversation_record取得
↓
認可確認
↓
取消状態確認
↓
selected_item取得
↓
theme取得
↓
紐づくacp_recordsをsort_order順で取得
↓
categoryごとに整理
↓
記録詳細Responseを返す
```

`acp_records（ACP記録）` は `sort_order（表示順）` の昇順で取得する。

#### Response

`200 OK`

```json
{
  "id": "record-uuid",
  "person_id": "person-uuid",
  "created_at": "2026-09-20T10:00:00+09:00",
  "theme": {
    "id": 4,
    "name": "これからの暮らし・過ごし方"
  },
  "selected_item": {
    "id": 10,
    "name": "暮らしの中で守りたいこと"
  },
  "conversation_note": "母は「できれば家で暮らしたいかな」と話していた。畑の様子も気になっているのかな、と私は感じた。",
  "person_words": [
    {
      "id": "uuid-1",
      "text": "できれば家で暮らしたいかな",
      "sort_order": 1
    }
  ],
  "family_insights": [
    {
      "id": "uuid-2",
      "text": "畑の様子も気になっているのかな、と感じた",
      "sort_order": 2
    }
  ],
  "conversation_suggestion": {
    "opening_phrase": "最近、庭で過ごす時間はどう？",
    "follow_up_phrases": ["どんなところが好きなの？"]
  }
}
```

#### `person_id（本人ID）`

この記録が紐づく本人のIDを返す。

Frontendは、表示中の記録が選択中の本人（`selected_person_id`）のものか確認するために使用する。一致しない場合は、記録本文・取消操作を表示しない。Backendの認可は従来どおり「ログインユーザーに紐づく本人の記録か」で判定し、本項目の追加によって変更しない。

#### `person_words（大切なことば）`

本人が話した内容として、家族が最終確認して保存した記録を返す。

複数件存在する場合は、`sort_order（表示順）` の昇順で返す。

#### `family_insights（家族の気づき）`

家族が感じたこと・気づいたこととして、最終確認して保存した記録を返す。

複数件存在する場合は、`sort_order（表示順）` の昇順で返す。

#### ACP記録が0件の場合

振り返り原文のみを正式保存した会話記録も正常な状態とする。

その場合は、以下のように空配列を返す。

```json
{
  "person_words": [],
  "family_insights": []
}
```

`conversation_note（振り返り原文）` は通常どおり返す。

#### `conversation_suggestion（そのときの会話提案）`

正式保存時に記録した以下を返す。

- `opening_phrase（AIが提示した話しかけ方）`
- `follow_up_phrases（AIが提示した次の一歩）`

これは、**家族が実際に本人へそのまま質問した内容を意味するものではなく、その時点でAIが家族へ提示した会話提案**として扱う。

画面17「記録詳細」では、主情報である「大切なことば」等より補助的な情報として、トグル／折りたたみ表示を想定する。

`follow_up_phrases` が存在しない場合は、空配列 `[]` を返す。

```json
{
  "conversation_suggestion": {
    "opening_phrase": "最近、庭で過ごす時間はどう？",
    "follow_up_phrases": []
  }
}
```

#### 表示上の優先関係

記録詳細では、以下を区別して表示する。

1. `person_words（大切なことば）`
2. `family_insights（家族の気づき）`
3. `conversation_note（振り返り原文）`
4. `conversation_suggestion（そのときの会話提案）`

`family_insights（家族の気づき）` を本人のことばとして表示しない。

#### Error

- `401 Unauthorized` / `AUTHENTICATION_REQUIRED`
  - 未認証
- `403 Forbidden` / `ACCESS_DENIED`
  - 他ユーザーに紐づく記録へのアクセス
- `404 Not Found` / `NOT_FOUND`
  - 対象の `conversation_record` が存在しない
  - 対象記録が取消済みで、通常表示対象ではない
  - Firebase Authentication上では認証済みだが、対応する `users（ユーザー）` がPostgreSQLに存在しない（`POST /me/sync` 前）

---

### 11.3 `POST /conversation-records/{record_id}/invalidate`

正式な会話記録を取り消す。

画面17「記録詳細」に「この記録を取り消す」導線と確認ダイアログを設ける。

取消は物理削除ではなく、`conversation_records.invalidated_at（取消日時）` を設定する論理削除として扱う。

#### Backend処理

```text
対象記録を取得
↓
ログインユーザーの記録であることを確認
↓
invalidated_at を確認

├─ NULL（有効な記録）
│   ↓
│  invalidated_at = 現在日時
│   ↓
│  更新後の記録を返す
│
└─ すでに日時あり（取消済み）
    ↓
   invalidated_at は書き換えない
    ↓
   現在の取消済み状態をそのまま返す
```

すでに取消済みの記録に対して本APIが再実行された場合も、エラーとはせず現在の取消済み状態を返す。

これにより、通信遅延やユーザーの二重操作等によって同じ取消処理が複数回実行されても、最初の取消日時を保持し、状態が不必要に変更されないようにする。

#### 同時リクエスト時の競合制御

同時に取消Requestが実行された場合も、最初に設定された `invalidated_at` を保持する。複数のRequestが更新前に `NULL` を確認していても、後続Requestで取消日時を書き換えないよう競合制御する。

後続Requestには最初に設定された取消日時を含む現在の取消済み状態を返し、既存仕様どおり `200 OK` とする。具体的な競合制御方式はBackend実装時に決定する。

#### Response

取消を実行した場合：

```json
{
  "id": "record-uuid",
  "invalidated_at": "2026-09-20T11:00:00+09:00"
}
```

すでに取消済みの場合も、既存の `invalidated_at` をそのまま返す。

```json
{
  "id": "record-uuid",
  "invalidated_at": "2026-09-20T11:00:00+09:00"
}
```

いずれも `200 OK` とする。

#### Error

- `401 Unauthorized` / `AUTHENTICATION_REQUIRED`
  - 未認証
- `403 Forbidden` / `ACCESS_DENIED`
  - 他ユーザーに紐づく記録へのアクセス
- `404 Not Found` / `NOT_FOUND`
  - 対象の `conversation_record` が存在しない
  - Firebase Authentication上では認証済みだが、対応する `users（ユーザー）` がPostgreSQLに存在しない（`POST /me/sync` 前）

#### 取消後の扱い

取消済みの会話記録は以下から除外する。

- 通常の記録一覧
- 本人ホームの「最近の大切なことば」
- 過去の「大切なことば」選択候補
- 会話提案AIへ渡す過去記録

親の `conversation_records（正式な会話記録）` が取消済みの場合、その配下の `acp_records（ACP記録）` も通常表示・利用対象外とする。

`acp_records` 自体は物理削除しない。

#### 復帰

MVPでは取消済み記録の復帰API・復帰UIは実装しない。

ただしデータ自体は保持するため、将来的に復帰機能を追加できる構造とする。

---

## 12. AI連携

### 12.1 会話提案AI

#### Backendから渡す情報

- `theme（テーマ）`
- `selected_item（小項目／STEP）`
- `trigger（今回のきっかけ・任意）`
- `past_words（過去の大切なことば1件・任意）`

#### PoC出力

- `conversation_direction`
- `opening_phrase`
- `follow_up_phrases`
- `trigger_handling`
- `past_words_handling`

#### 本番で使用・保存

- `opening_phrase（AIが提示した話しかけ方）`
- `follow_up_phrases（AIが提示した次の一歩）`

#### 本番DBへ恒久保存しない

- `conversation_direction`
- `trigger_handling`
- `past_words_handling`

#### AI出力の文字数検証

`opening_phrase` と `follow_up_phrases` の各要素は通常120文字程度を目安に生成し、それぞれ最大200文字とする。Backendで各値をSchema Validationし、上限超過時は4.8に従って `502 AI_PROPOSAL_FAILED` とする。出力を切り詰めず、一部だけを採用せず、途中会話を作成しない。既存のAI失敗処理・再試行方針を維持する。

### 12.2 会話整理AI

#### Backendから渡す情報

- `theme`
- `selected_item`
- `conversation_note`

過去の「大切なことば」や `trigger` は渡さない。

#### PoC出力

```json
{
  "candidates": [
    {
      "text": "string",
      "category": "person_words | family_insight | uncertain",
      "source_type": "direct_quote | reported_speech | null"
    }
  ]
}
```

#### 一時利用

- `text`
- `category`
- `source_type`

AI出力をアプリ用 `draft_candidates` へ変換する。

#### AI出力の構造検証

AI出力全体がStructured Output / PydanticのSchemaに適合していることを確認する。必須項目欠落、`text` の型不正、`category` の許可値違反などがある場合は、正常なAI整理結果として扱わない。

各候補の `text` は最大300文字とし、超過時もSchema Validation失敗として以下と同じ処理を適用する。出力を自動で切り詰めない（4.8参照）。

構造不正時は4.3に従って `502 AI_ORGANIZATION_FAILED` とし、`conversation_note` を保持、`current_stage = reflection` を維持し、`draft_candidates` は作成・更新しない。部分的に正しい候補だけを採用して保存しない。再試行は既存のAI整理再試行方針に従う。

#### `source_type` の組み合わせ補正（Backend）

会話整理AIのPoC完了時の確定事項に基づき、Schema検証を通過したAI出力について、Backendは以下の組み合わせ補正のみを行ってからアプリ用 `draft_candidates` へ変換する。

| AI出力の `category` | AI出力の `source_type` | 補正後の `source_type` |
| --- | --- | --- |
| `person_words` | `direct_quote` / `reported_speech` / `null` | 変更しない |
| `family_insight` / `uncertain` | `direct_quote` / `reported_speech` | `null` |
| `family_insight` / `uncertain` | `null` | `null`（維持） |

`source_type` は本人の発言についてのみ意味を持つため、本人の発言ではない分類に付与された値を `null` へそろえる。補正後の `source_type` は一時利用のみで、`draft_candidates` や本番DBには保存しない。

#### Backend補正とSystem Promptの責務分離

- Backendが補正するのは、上記の `category` と `source_type` の組み合わせのみとする。
- 本人の発言か家族の気づきか判断できない内容を `uncertain` とする等、自然言語の内容に基づく `category`・`text` の判断はBackendで補正せず、採用したSystem Promptで制御する。
- 必須項目欠落・型不正・許可値違反・文字数超過等の構造不正は、上記の補正対象にせず、既存どおりAI処理失敗（`502 AI_ORGANIZATION_FAILED`）として扱う。出力を自動で切り詰めず、一部の候補だけを採用しない。
- 会話整理AIは、OpenRouter経由の `openai/gpt-5-nano` と、PoCで再検証済みのSystem Promptを採用品として使用する。モデル変更や分類ルールに関わるSystem Promptの変更を行う場合は、PoCの重点ケースを含めて再評価する。

#### `draft_id（一時候補ID）`

AI整理成功後、Backendが各候補へ一時識別子として `draft_id` を付与する。

- UUID形式の文字列とする
- 同一 `draft_candidates` 内で重複を許可しない
- 画面13で候補を識別・編集するために使用する
- 正式なACP記録IDではなく、`acp_records.id` に引き継がない
- 正式保存後は保持しない
- AIへ意味情報として渡さない

#### AI生成候補の初期値

Frontend向けの `draft_candidates` へ変換する際、AI出力の分類に応じて以下を設定する。

| `category` | `include_in_record` の初期値 |
| --- | --- |
| `person_words` | `true` |
| `family_insight` | `true` |
| `uncertain` | `false` |

`uncertain` はAIが分類を確定できない候補として画面13へ表示するが、自動的に正式保存対象にはしない。

手動追加候補は、Frontendが候補追加時に一意なUUID形式の `draft_id` を生成して付与し、`category = uncertain`、`include_in_record = false` で開始する。Backendは必須・UUID形式・同一配列内重複を検証する。AI生成候補の `draft_id` は従来どおりBackendが生成する。画面13での編集・追加とValidationは10.6に従う。

#### AI候補0件

ACP記録として切り出せる候補が存在しない場合、`draft_candidates = []` を正常結果として保存し、`current_stage = review` へ進める。家族は画面13で確認・手動追加でき、候補を追加しなければ既存の確認手順を経て原文のみの正式保存へ進める。候補0件をAIエラーとして扱わない。

#### 本番DBへ恒久保存しない

- AI初期candidate
- AI初期category
- `uncertain`
- `source_type`
- `draft_id`

正式保存するのは家族確認後の、

- `person_words（大切なことば）`
- `family_insight（家族の気づき）`

のみ。

---

### 12.3 RedisによるLLMレート制限

#### 対象API

LLMを実行する以下の2APIのみを対象とする。

- `POST /persons/{person_id}/conversation-sessions`：会話提案AI
- `POST /conversation-sessions/{session_id}/organize`：会話整理AI

その他の通常APIは、今回のLLMレート制限の対象外とする。

#### 制限単位・方式

- 認証ユーザー単位で制限する
- 上記2つのLLM APIで共通カウントとする
- 1分間に最大10回とする
- Redisを使用し、1分単位の固定ウィンドウ（fixed window）方式とする
- TTLは60秒を基本とする

キーの例：

```text
llm_rate_limit:{user_id}:{minute_window}
```

`user_id` は認証ユーザーに対応するアプリDBのユーザーID、`minute_window` は対象の1分単位の固定ウィンドウを表す。

10回/分は外部LLMプロバイダの上限値をそのまま採用したものではない。通常利用を妨げない余裕を持たせつつ、誤連打・異常な再試行・実装上のループ等による短時間のLLM消費を抑制するためのMVP初期値とする。

今回の利用フローでは、通常1回の利用で会話提案AI・会話整理AIを数回実行する程度を想定する。10回/分は平均6秒に1回実行できる余裕があり、通常操作を妨げにくいと判断した。

60秒の固定ウィンドウは、MVPではRedisで実装・検証しやすい単純な方式を優先したものである。実運用では、利用状況・コスト・LLMプロバイダ側の制限を踏まえて調整可能とする。

#### カウントタイミング

認証・認可・Request Validation・stage等の業務Validationを通過した後、LLMを呼び出す直前にレート制限を確認する。

- Validation Error等、LLM実行まで到達しないRequestはカウント対象としない
- LLM呼び出しを開始するRequestを1回として扱う
- provider側で結果的に失敗した場合も1回として扱う

organizeでは、既存仕様どおり最新の `conversation_note` を保存した後にレート制限を確認する。

#### Redis障害時

Redisへの接続失敗・timeout等により、レート制限を判定できない場合は、LLMを呼び出さない。MVPでは、LLM利用料と過剰利用の抑制を優先し、「判定できないためLLMを実行する」扱いはしない。

- 会話提案は `503 Service Unavailable` / `AI_PROPOSAL_FAILED`、会話整理は `503 Service Unavailable` / `AI_ORGANIZATION_FAILED` を返す（4.3参照）
- `429 RATE_LIMIT_EXCEEDED` は、実際に回数上限を超えた場合に限定する
- Redis接続設定の不足やBackend内部の想定外例外は、503にまとめず、既存の `500 INTERNAL_SERVER_ERROR` との区別を維持する
- 会話提案では `conversation_sessions（途中会話）` を作成しない
- 会話整理では、保存済みの最新 `conversation_note（振り返り原文）` を保持し、`current_stage` を `reflection` のままとし、`draft_candidates` を作成・更新しない
- 自動再試行は行わない。ユーザーの明示的な操作による再試行とする
- Redis障害でLLMを呼び出さなかったRequestは、LLM呼び出しを開始していないため、カウント対象としない

#### 超過時Response

`429 Too Many Requests`

```json
{
  "error": {
    "code": "RATE_LIMIT_EXCEEDED",
    "message": "短時間にAI機能が繰り返し実行されました。少し待ってから再度お試しください。"
  }
}
```

可能な場合はHTTP `Retry-After` Headerで、再試行可能になるまでのおおよその秒数を返す。

Frontendは自動再試行せず、ユーザーへ待ってから再実行できることを案内する。`Retry-After` が返された場合は、その値が示す再試行可能時間まで再実行させない。制限解除後の入力・状態の扱いは10.1および10.5に従う。

#### AI再試行制御との区別

今回のレート制限は、通常実行・再試行を含むLLM呼び出し回数を制限するものであり、AI再試行回数そのものの上限・バックオフ等とは別の概念として扱う。

MVPでは再試行専用の回数上限を設けず、ユーザー操作による再試行もLLM呼び出しを開始した時点で1回としてカウントする。短時間の再試行を含む共通上限として、既存の1ユーザーあたり最大10回 / 1分を適用する。自動再試行・バックオフの方針は14章に従う。

既存のAI失敗時の再試行方針と、正常生成後に別案を得るための再生成を禁止する方針は変更しない。

Redis障害と回数上限超過は、応答のStatus・error.codeだけでなく、ログでも区別する（[ログ設計](logging-design.md)7章参照）。

#### 実装時決定事項

- Redisクライアント／ライブラリ
- Redisコマンドの具体的な組み方
- `Retry-After` 算出の内部実装

---

## 13. 状態遷移

### 13.1 `current_stage（現在の段階）`

```text
proposal（会話提案）
reflection（振り返り入力）
review（AI整理結果の確認・修正）
confirmation（最終確認）
```

### 13.2 主な遷移

```text
proposal
↓ PATCH /conversation-sessions/{session_id}/stage
reflection
├─ PATCH /conversation-sessions/{session_id}/reflection：原文途中保存（reflectionのまま）
↓ POST /conversation-sessions/{session_id}/organize 成功
review
├─ PATCH /conversation-sessions/{session_id}/draft：候補途中保存（reviewのまま）
↓ PATCH /conversation-sessions/{session_id}/stage（保存対象候補をValidation）
confirmation
↓ POST /conversation-sessions/{session_id}/complete
正式保存
```

戻り：

```text
confirmation
↓ PATCH /conversation-sessions/{session_id}/stage
review
```

### 13.3 stage更新の責務

Frontend操作によってstage専用APIで更新する遷移：

- `proposal → reflection`
- `review → confirmation`（正式保存へ進める状態かをBackendでValidation）
- `confirmation → review`

以下はBackend内部で自動更新する。

- organize成功：`reflection → review`

途中保存APIはstageを変更しない。

- reflection保存：`reflection` のまま
- draft保存：`review` のまま

画面12・13では最後の入力・修正から1000ms操作がなかった時点で途中保存する。次画面への遷移、「AIで整理する」「内容を確認する」、その他の画面内で明示的な遷移操作を行う際は、未保存変更があればdebounceを待たず最新内容を保存する。

---

## 14. 再試行・障害時の挙動

本アプリでは3種類の再試行を区別する。

会話提案AI・会話整理AIでは、「処理成功後のResponse未受信」と「AI処理自体の技術的失敗」を区別する。Responseを受信できなかったことだけを理由に、AI処理が失敗したと判断しない。

#### LLM APIの自動再試行・回数・バックオフ

以下は会話提案AI・会話整理AIを実行する2APIに適用する。

- MVPではFrontend・BackendともにLLM APIの自動再試行を行わない。AI処理が技術的に失敗した場合、Frontendは同じRequestを自動再送せず、エラーと再試行操作を表示する。ユーザーが明示的に操作した場合のみ、同じ入力で再試行する。organizeで原文を修正した場合の扱いは10.5の既存仕様に従う。
- `502 / 503 AI_PROPOSAL_FAILED` / `AI_ORGANIZATION_FAILED` では、入力・途中データを既存仕様どおり保持し、ユーザー操作で再試行可能とする。
- 「最大2回」等の再試行専用の回数上限は設けない。再試行もLLM呼び出しを開始した場合は1回としてカウントし、通常実行と共通の1ユーザーあたり最大10回 / 1分のレート制限を適用する。カウントタイミングは12.3に従う。
- 自動再試行を行わないため、指数バックオフ等の自動バックオフ処理は実装しない。502 / 503には固定の待機秒数も設けない。429による待機とは区別する。

#### 応答ごとの対応

| 対象2APIの応答 | Frontendの対応 |
| --- | --- |
| 409（`CONVERSATION_SESSION_EXISTS` / `INVALID_STAGE`） | `GET /persons/{person_id}/conversation-session` で現在状態を取得して復旧する。AI処理を自動再実行しない |
| 409（`AI_PROCESSING`） | 同一sessionのAI整理処理が進行中。AIを重ねて実行せず、しばらくしてから既存の途中会話取得APIで現在状態を確認する |
| 502 / 503（`AI_PROPOSAL_FAILED` / `AI_ORGANIZATION_FAILED`） | AI処理自体の技術的失敗。入力・途中データを保持し、自動再試行せず、ユーザー操作で再試行可能とする。固定の待機秒数は設けない |
| 429（`RATE_LIMIT_EXCEEDED`） | 自動再試行せず、待機を案内する。`Retry-After` が返された場合は、その値が示す再試行可能時間まで再実行させない。制限解除後にユーザー操作で再実行する |

会話提案では、取得したsessionが存在する場合に `session.current_stage` に応じて再開する。会話整理では、`session.current_stage = review` なら前回のAI整理は成功済みとして画面13から再開し、AI整理を再実行しない。詳細は10.1および10.5の復旧手順に従う。

#### 通信エラー・timeoutでResponseを受信できない場合

FrontendがResponseを受信できず、処理成功・失敗を判定できない場合は、同じLLM Requestを直ちに再送しない。まず `GET /persons/{person_id}/conversation-session` で現在状態を確認する。

- `current_stage` が進んでいる場合は、前回処理が成功済みとして現在の段階から再開する。会話提案では作成済みsessionを再開し、会話整理では `review` なら画面13から再開する。
- `current_stage` が進んでいない場合は、ユーザー操作による再試行を可能とする。会話提案で `session = null` の場合もこれに含む。処理がまだ実行中の場合の `409 AI_PROCESSING` 等、Backend側の既存競合制御は維持する。

Response未受信だけを理由に自動再試行せず、既存の409後の復旧と同じ途中会話取得APIを利用する。

#### 二重送信防止

LLM Request実行中は、Frontendで該当する実行ボタンをdisabledにし、同一操作の連続送信を防止する。Backend側の既存競合制御も維持する。

#### Provider client / SDK

MVPでは1回のアプリケーションRequestにつき、LLM providerへの呼び出しも原則1回とする。利用するHTTPクライアントやSDKに自動再試行機能がある場合は、今回の自動再試行を行わない方針およびRedisレート制限と矛盾しないよう、自動再試行を無効化または明示的に制御する。具体的なライブラリ設定方法はBackend実装時に決定する。

### 14.1 会話提案AIの再試行

技術的失敗時のみ再試行可能。

```text
AI提案失敗
↓
入力内容は画面側で保持
↓
「もう一度試す」
↓
同じ入力で再実行
```

正常生成後に別案を求める再生成機能はMVPでは提供しない。

### 14.2 会話整理AIの再試行

```text
conversation_note保存
↓
AI整理失敗
↓
原文はDBに残る
↓
「もう一度試す」
```

原文を再入力させない。

### 14.3 正式保存の再試行

```text
正式保存失敗
↓
rollback
↓
conversation_sessions保持
↓
「もう一度保存」
```

保存成功済みなのに通信だけ失敗した場合は、`source_session_id` により既存正式記録を確認し、二重保存しない。所有者確認後、有効な既存recordは200で返し、取消済みrecordは `409 RECORD_INVALIDATED` を返す。取消解除・session復活・同じ内容の再保存は行わない。

### 14.4 同時リクエスト・競合制御

同時リクエストでも既存の本人登録上限・session数・stage条件・正式保存の冪等性・取消日時を維持する。

API設計書では、各APIの競合時に保証する結果とHTTP Status / `error.code` を定義する。本人登録は7.2、会話開始は10.1、AI整理は10.5、正式保存およびdraft更新・session破棄との競合は10.7、記録取消は11.3に従う。

決済・無料対象・本人登録のロック順序はDB設計16.2節に従う。その他のDBロック方式、Redis lock実装、SQL文、transaction isolation levelはBackend実装時に決定する。採用済み契約を超えるEndpoint・状態は追加しない。

---

## 15. 取消・削除方針

### 正式記録

- `conversation_records`：DELETEしない
- `acp_records`：DELETEしない
- 誤登録は `invalidate` による会話単位の取消

### 途中会話

- `conversation_sessions`：正式保存前の下書き
- ユーザー確認後は物理削除可能
- 正式保存成功後にも削除する

### 本人

- MVPでは削除APIを作成しない

---

## 16. ログ・機微情報

APIログには以下を原則出力しない。

- 本人の発言内容
- 家族の振り返り原文
- `draft_candidates`
- LLMへ送信するプロンプト全文
- Firebase ID Token
- API Key
- Stripe等の秘密情報

ログの詳細方針は[ログ設計](logging-design.md)、セキュリティ全体の詳細方針は[セキュリティ設計](security-design.md)で管理する。

4.9に従い、BackendがRequestごとに生成した `request_id` を `X-Request-ID` Response HeaderとBackendログへ同一値で付与する。ログフォーマット・保存方法・検索方法等の方針と未確定事項は[ログ設計](logging-design.md)で管理する。

---

## 17. 決済・利用資格と未確定事項

### 17.1 採用済みの動作要件

[要件定義5.1節](requirements.md)の無料1名・つなぐプラス最大3名をBackendで保証する。認証・所有者確認・stage検証・既存の正式保存の冪等性は維持する。本節は動作要件、17.2節は採用済みの詳細契約を定める。

| 操作・接続先 | Backendが守る要件 |
| --- | --- |
| 利用状態の確認 | 現在の有料期間・無料対象・購入の確認状況を画面から確認できる。状態取得失敗を無料・支払失敗と扱わない |
| 無料対象の確定 | 所有する本人1名を確定し、次の有料利用まで固定。同時要求では先に正常に確定した1名を維持。結果不明時は次の操作前に保存状態を確認し、後から上書きしない |
| 購入開始 | 本人登録済み、有料期間外、他の進行中購入と矛盾しないことを確認。本人0名は予約・Checkout作成前に拒否。利用者・総額500円・JPY・対象商品をBackendで照合し、Frontendの申告で資格を付与しない |
| 購入の再試行 | 元の購入の所有者とStripe状態を確認。未払いで支払い可能なら同じCheckoutへ。未払い・期限切れなら有料期間・他の購入も再確認して新規作成。支払済みなら反映・確認へ、結果不明なら別購入を作らない |
| 支払反映・Webhook | ブラウザが戻らなくても通知で反映できる。支払成功・対象購入等を検証して一度だけ利用資格を付与。対応する成功イベント生成日時を開始とし、起点不明では別日時で補わない。重複・順序逆転・再照会・DB失敗後の再試行でも期間を二重付与しない |
| 本人登録（7.2） | プラン別人数の確認と作成を競合制御。初回無料登録の本人を無料対象とする |
| 会話の開始・更新・AI・正式保存（10.1・10.3〜10.7） | 認証・所有者確認後、更新・AI実行前に利用可否を判定。期限前に許可済みの1回の処理は完了させ、次のリクエストで再判定。無料対象外・未選定のまま新たな記録操作を実行しない |
| 途中会話の存在・再開（10.2） | 未選定・無料対象外でも保存済み途中会話の存在を案内できる。本文の通常再開は利用可能な本人に限る。summaryと本文取得を17.2.3節に従って区別する |
| 新規開始前の破棄（10.8） | 新規開始の利用可否と明示確認を先に満たす。対象外の本人の途中会話を先に削除しない |
| 正式保存の再送（10.7） | 所有者確認と `source_session_id` による成功済み結果の確認を維持。期限後でも既存の有効記録は200、取消済みは既存409で扱い、新規保存の拒否で照合まで遮断しない |
| 閲覧・取消・訂正（7.3〜7.5・11章） | 未選定・無料対象外も全員分を所有者確認付きで許可。正式記録の編集・取消からの復帰・本人削除は追加しない |

期限切れ時は保存済みデータを保持する。Frontendが入力を保持・案内・再確認できる応答を設計し、状態不明を成功／失敗に置き換えない。期間・対象外は要件定義5.1節、画面動作は[画面設計6.21節](screen-design.md)、保存要件は[DB設計16.1節](database-design.md)を参照する。

### 17.2 採用済みの決済API・復旧契約

2026-09-27、担当者が5 API・3テーブル・Webhook／再確認／開発者手順による復旧を承認した。[契約の検討記録](payment/payment-api-db-draft.md)9章の内容を本節と[DB設計16.2節](database-design.md)へ反映する。チームレビュー・実装・実接続試験の完了を意味しない。APIパスは `/api/v1` からの相対表記。

#### 17.2.1 利用状態・追加エラー

Webhook以外はFirebase ID Tokenで利用者を特定する。GETはDBの読み取り専用で、Stripe照会・購入作成・資格反映を行わない。以下のPlanStateをGET・無料対象確定・再確認の成功応答で使用する。

| 項目 | 型・意味 |
| --- | --- |
| `plan` | `free` / `family`。利用者向け表示はそれぞれ「無料プラン」／「つなぐプラス」。反映済みの有料期間とサーバー時刻で計算する |
| `valid_from` / `valid_until` | UTCの日時文字列またはnull。最後に反映した購入の利用期間。過去の期限があるだけで有料とは判定しない |
| `free_person_id` | UUIDまたはnull。現在の選択期間で確定した本人。閲覧中の本人とは別 |
| `selection_epoch` | 0以上の整数。無料対象の選択が、どの有料利用後のものかを区別する番号 |
| `free_person_selection_required` | boolean。無料利用中・登録本人あり・当該期間の無料対象が未確定の場合true |
| `person_count` / `can_add_person` | 登録済み人数と、今新たに本人を登録できるか。画面用の案内であり、登録APIでも再判定する |
| `purchase_id` | 進行中の購入を優先し、なければ直近購入のUUID。購入歴がなければnull |
| `purchase_status` | `none` / `creating` / `open` / `pending` / `fulfilled` / `expired` / `failed` / `review_required` |
| `purchase_action` | `create` / `resume` / `retry_creation` / `recheck` / `none`。Backendが案内する次の操作。`retry_creation` は再確認APIが同じ購入の作成復旧を案内する値。実行時も再判定する |

`creating` はStripe作成要求の応答待ち・結果不明、`open` は再開可能と確認済みのCheckout、`pending` は支払結果・反映材料の確認待ち。`fulfilled` は購入に対応する利用期間を保存済みであり、現在も有料という意味ではない。`expired` は未払いのCheckoutが期限切れ、`failed` は支払い可能なCheckoutが残っていないと確認できた作成失敗等に限定する。`review_required` は金額不一致等で安全に自動反映・再購入できない状態とし、新しい専用画面を作らず共通のエラー・再確認へ接続する。

| 表示条件 | プラン画面と操作 |
| --- | --- |
| `plan=family` | 「利用可能」、期限表示。購入操作なし |
| 無料・進行中購入なし | 無料プラン表示。`purchase_action=create` なら購入可能 |
| `creating` | 通常は「確認中」から再確認。再確認APIが `retry_creation` を返した場合だけ、同じUI-021内に「購入手続きを再開する」を表示する（17.2.5）。別購入は作らない |
| `pending` | 「確認中」。再確認のみ。支払結果・反映待ちを作成再試行へ流用しない |
| `open` | 購入はまだ完了していない。同じCheckoutへ戻れると確認した場合のみ `resume` を返す。画面設計6.21節の「購入手続きを続ける」から同じCheckoutを再利用する方針を採用済み |
| `expired` / `failed` | 「購入未完了」状態（画面の見出しは「購入手続きは完了していません」）。新規作成可能かBackendで確認する |
| 通信失敗・`review_required` | 共通エラー・再確認。成功・失敗を断定しない。離脱先は画面設計6.21節の採用ルールに従う |

プラン画面へ入る際はGETで状態を取得し、未完了の購入があれば再確認APIを呼ぶ。単なるGETで購入・反映処理を発生させない。利用者が「状況を確認する」を押した場合も再確認APIへ接続する。

画面への表示文言・配置は[画面設計6.21節](screen-design.md)の採用済みコピーを使用する。確認失敗・状態変更・利用制限を区別し、Backendの生エラーや内部コードを画面にそのまま表示しない。APIのStatus・code・状態遷移は変更しない。

##### 追加エラー

| Status・code | 意味・Frontendの対応 |
| --- | --- |
| `409 FREE_PERSON_ALREADY_SELECTED` | 別の本人で確定済み。GETで確定結果を取得し、共通の案内を表示する。後着要求で変更しない |
| `409 PLAN_STATE_CHANGED` | 選択期間が変わった、または現在は有料で選択できない。最新状態を取得する |
| `409 FAMILY_PLAN_ACTIVE` | 有料期間中の購入要求。最新の利用状況を表示する |
| `409 PERSON_REGISTRATION_REQUIRED` | 本人未登録の購入要求。Checkoutを作成せず、既存UI-004で本人登録を先に案内する。予約・Stripe作成の前に拒否する |
| `409 PURCHASE_PENDING` | 先行する作成・支払いの結果不明。GETと再確認へ接続する |
| `503 PAYMENT_STATUS_UNAVAILABLE` | Stripe照会・作成要求の結果を取得できない。未払いへ変更せず、共通エラー・再確認を表示する |

認証不備・所有者不一致・不存在・不正な入力は既存の401 / 403 / 404 / 422を維持する。アプリ内部のDB障害等は既存の500を利用する。既存の本人登録・会話APIへ追加する利用制限コードは、17.2.3に従う。

#### 17.2.2 入出力・画面との対応

共通：Webhookを除きFirebase認証・DBユーザー確認・所有者確認を行い、既存の401／403／404／422と `error.code` / `error.message` を維持する。決済Responseは `Cache-Control: no-store`。日時はUTCのRFC 3339文字列、IDはUUID、enumは17.2.1・17.2.3の値を用いる。金額・利用者ID等を利用者から受け取らず、未定義の入力は422とする。購入APIは通常は本文なし、作成復旧時だけ下表の `retry_purchase_id` を受け取る。

**PlanState** は17.2.1の項目をすべて常に返し、値なしはnullとする。購入の有無とプランは別に判定する。

```json
{
  "plan": "free",
  "valid_from": null,
  "valid_until": null,
  "free_person_id": "00000000-0000-4000-8000-000000000001",
  "selection_epoch": 0,
  "free_person_selection_required": false,
  "person_count": 1,
  "can_add_person": false,
  "purchase_id": null,
  "purchase_status": "none",
  "purchase_action": "create"
}
```

例は架空の初回無料利用者。`valid_from` / `valid_until` は最新の反映済み購入に対応し、失効後も日時を返す。現在の有料判定は `valid_from <= now < valid_until`。`free_person_id` は `free_selection_epoch = selection_epoch` の場合だけ返し、古い選択値がDBに残っていてもnullとする。有料中は選択を要求しない。

`free_person_selection_required` は無料・本人1名以上・現在の無料対象なしの場合にtrue。`can_add_person` は本人0名、または有料期間中で3名未満の場合だけtrueとする。人数はDBから取得し、Frontendの保持件数を使用しない。

`purchase_id` は進行中購入を優先し、なければ作成日時が最新の購入（同時刻はIDで順序を固定）を返す。`latest_purchase_id` は反映済み購入への参照であり、これと混同しない。本人0名では `purchase_action=none`、有料中も `none`。無料中は、進行中購入なしなら `create`、openなら `resume`、creating／pending／review_requiredなら `recheck`。expired／failedからの `create` は未払い終了の照合済みの場合だけ返す。GETは `retry_creation` を返さず、creatingではまず再確認へ案内する。再確認APIだけが17.2.5の条件を確認して `retry_creation` を返せる。案内は実行許可の予約ではなく、購入APIが改めて確認する。

| API | Request | 成功Response | 主な失敗・競合 |
| --- | --- | --- | --- |
| `GET /me/plan` | 本文なし | `200 PlanState`。DBのみ読み、期限切れを時刻で評価 | DB障害は500。無料・未払いの仮値へ置き換えない |
| `PUT /me/free-person` | `{"person_id":"UUID","selection_epoch":0,"only_if_sole_person":true}`。epochは0以上の整数。`only_if_sole_person`は省略時false | `200 PlanState`。同じepoch・同じ本人の再送も200 | 現在有料／epoch不一致、または `only_if_sole_person=true` でロック取得後の登録本人が1名でなければ `409 PLAN_STATE_CHANGED`。同じepochで別本人が確定済みなら `409 FREE_PERSON_ALREADY_SELECTED` |
| `POST /me/purchases` | 通常は本文なし。手動の作成復旧は `{"retry_purchase_id":"UUID"}`（null不可） | 新しい購入行とCheckoutの取得成功は `201 {"purchase_id":"UUID","checkout_url":"https://…"}`。既存行の作成復旧・同じCheckout再開は同形の200 | 本人0名・有料中は17.2.1の409。結果待ちは `409 PURCHASE_PENDING`。復旧対象不存在404・他利用者403・対象終了や状態変更は `409 PLAN_STATE_CHANGED`。Stripe通信失敗は503 |
| `POST /me/purchases/{purchase_id}/reconcile` | 本文なし | `200 PlanState`。支払結果待ちはpending、作成結果不明はcreatingを維持し、17.2.5の条件を満たせば `retry_creation` を返す。購入・Checkoutを作成せず、作成要求の再送も行わない | 所有者不一致403、不存在404。Stripe照会不能は503。調査が必要な不一致はreview_requiredを保存して200 |
| `POST /webhooks/stripe` | raw body＋`Stripe-Signature` | `200 {"received":true}`。意味は17.2.5の処理結果に従う | 不正署名400、一時障害／処理未完了503、内部例外500。Firebase認証は使用しない |

**作成APIが支払済みを発見した場合**は、URLを返さず、共通反映処理へ接続する。反映後が有料なら `409 FAMILY_PLAN_ACTIVE`、反映材料が未取得なら `409 PURCHASE_PENDING`。FrontendはいずれもGETで最新状態を表示し、エラーを根拠に新しい購入を自動作成しない。古い購入の復旧直後は一旦状態を確認し、次の明示的購入操作で可否を再判定する。

`checkout_url` は当該要求でStripeから確認したopen・unpaidのSession URLだけを返す。保存やログ出力はしない。画面での「状況を確認する」はreconcile、購入・「購入手続きを続ける」は購入APIを呼ぶ。作成応答を失った場合はGETで購入IDを回収し、まずreconcileへ進む。Session ID不明なら17.2.5に従い、再確認応答が `retry_creation` の場合だけ「購入手続きを再開する」を表示する。押下時にその応答の `purchase_id` を `retry_purchase_id` として購入APIへ渡し、同じ作成要求を復旧する。

登録本人が2〜3名の場合、無料対象の候補選択だけではAPIを呼ばない。「この方に決定する」で `only_if_sole_person` を省略したPUTを呼び、成功時だけ採用済みの本人ホームへの遷移を行う。本人が1名だけの場合は、画面設計6.21節に従い会話の開始・再開操作時に `only_if_sole_person=true` でその本人をPUTする。Backendは利用者行のロック取得後も本人が1名であることを確認し、複数名へ変化していれば `409 PLAN_STATE_CHANGED` として確定しない。成功後は選択モーダルを表示せず元の操作を継続する。409／通信結果不明ではGETで確認し、確定済みと確認できた場合だけ継続する。未選定のまま2〜3名になっていれば最新の本人一覧で選択モーダルへ切り替え、別の本人を上書きしない。

##### 既存APIの追加契約

17.2.3のエラーと判定位置を採用する。特に次の2点を固定する。

- UI-005用の `GET /persons/{person_id}/conversation-session?view=summary` は `has_session: boolean`、`session_id: UUID|null`、`current_stage: 既存enum|null`、`updated_at: UTC日時|null`、`recording_access: allowed|select_free_person|family_plan_required` を返す。本文は含めない。sessionなしでも新規会話の利用可否を返す。省略／fullの従来Response形は維持する。
- 正式保存の再送は所有者と保存済みrecordの確認を先に行う。有効な既存recordは200、取消済みは既存409。利用資格による拒否は新規保存にのみ適用する。GET・取消・プロフィール訂正まで一律に課金制限しない。

#### 17.2.3 既存本人・会話APIへの追加契約

7章・10章・11章に以下の追加契約を適用する。採用済みの設計であり、実装済み・修正済みを意味しない。

##### 共通判定とエラー

Backendで認証・所有者確認を行った後、本人に対する記録操作の利用可否を共通処理で判定する。Frontendの本人選択・保存済みプラン表示を認可の根拠にしない。判定結果は次の3種類を基本とする。

| 判定 | 条件 | 操作APIの追加応答 |
| --- | --- | --- |
| `allowed` | 有料期間内、または現在の無料対象本人 | 既存のValidation・処理へ進む |
| `select_free_person` | 無料利用中で現在の無料対象が未選定 | `409 FREE_PERSON_SELECTION_REQUIRED`。無料対象選択へ案内 |
| `family_plan_required` | 無料対象が確定済みで、別の本人への記録操作 | `403 FAMILY_PLAN_REQUIRED`。制限を説明しプラン画面へ案内 |

403は既存の所有者不一致 `ACCESS_DENIED` とコードで区別する。各Responseの形は既存の共通エラー形式を維持する。処理中購入があっても、反映前の利用資格は変えない。無料対象として利用できる1名の操作は継続できる。

##### 本人登録

`POST /persons` は利用者単位の排他制御下で、現在の件数・利用資格を確認して登録する。

| 件数・状態 | 登録APIの応答 |
| --- | --- |
| 0名 | 初回無料登録として1名目の登録を許可し、その本人を無料対象にする。本人登録と無料対象保存を同一トランザクションで行う |
| 1〜2名・有料期間中 | 登録を許可し、最大3名を維持 |
| 1〜2名・無料利用中 | `403 FAMILY_PLAN_REQUIRED`。無料対象が未選定でも、既に本人が存在するため追加登録は許可しない |
| 3名 | 既存の `409 PERSON_LIMIT_REACHED`。有料・無料とも追加不可 |

プロフィール訂正と本人一覧・詳細取得にはこの人数制限を適用しない。本人登録の応答不明時は、既存一覧を再取得して登録済みか確認する。プランの更新に合わせて本人登録の冪等性まで実装済みと扱わない。

##### 途中会話の存在確認と本文取得

現行 `GET /persons/{person_id}/conversation-session` に任意query `view=summary` を追加する。省略時と `view=full` は従来の本文付き取得。未定義の値は422。UI-005はsummaryを利用し、本文取得は通常再開時に行う。

| 取得方法 | 応答・制限 |
| --- | --- |
| `view=summary` | 所有者であれば無料対象外・未選定でも200。`has_session`、`session_id`、`current_stage`、`updated_at`、`recording_access` を返す。本人の発言・振り返り・AI提案・整理候補等の本文は返さない |
| 本文取得・sessionなし | 既存どおり200の `session: null` |
| 本文取得・sessionあり・操作許可あり | 既存の200の `session` 構造を維持 |
| 本文取得・sessionあり・未選定／無料対象外 | 共通判定の409／403。本文付きResponseを返さず、summaryで存在案内を継続できる |

summaryの `recording_access` は前述の3値とする。sessionなしでは `has_session=false`、`session_id`・`current_stage`・`updated_at` はnullであり、`recording_access` は新規開始に対する現在の判定結果を返す。本人の不存在・他利用者所有は既存404／403を維持し、存在情報を返さない。

summaryの段階・更新日時は状態を照合する補助情報であり、特定の入力が保存済みであることの証明にはしない。対象外の途中会話に閲覧専用画面は追加しない。本文を含む既存の通信キャッシュを、プラン変更後の新しい再開操作にそのまま流用しない。操作中の未保存入力は下記の保持方針を優先する。

##### 書き込み・AI・正式保存

| 対象 | 判定の追加位置・維持する動作 |
| --- | --- |
| API 10.1 会話提案・session作成 | 認証・所有者確認後、LLM呼び出し・新規session保存前に判定する。利用不可なら呼び出し・保存を行わない |
| API 10.3・10.4・10.6 段階／振り返り／候補更新 | 認証・所有者確認後、更新前に判定する。stageや本文の既存Validationは維持 |
| API 10.5 AI整理 | 原文更新・LLM呼び出し前に判定する。期限前に許可済みの1回の処理は期限をまたいでも結果反映まで実行 |
| API 10.7 正式保存 | 既存の `source_session_id` による保存済み確認と所有者確認を優先。有効な既存記録は200、取消済みは409を維持。新規保存の場合のみ利用可否を判定 |
| API 10.8 新規開始前の途中会話破棄 | 削除前にも判定する。UIで無料対象選択・利用制限の確認を先に行い、許可された本人についてのみ既存の明示確認→削除へ進む |

新規開始前の破棄と、その後のAI提案は別リクエストである。破棄が許可された後に期限を過ぎた場合、次のAI提案は再判定する。途中会話の復元機能や、会話全体を通した利用権の予約は追加しない。利用不可なのに先に削除する処理と、許可済みの明示的な削除は区別する。

UI-006〜010にはまだ新しいsessionがないため、テーマ選択等の各画面に保存APIを新設しない。画面入口で案内し、実際のAI生成APIで再判定する。各会話画面の直接URLからの再開も本文取得時の判定を通す。

##### 閲覧・取消・訂正と通信結果不明

- 本人一覧・プロフィール取得／訂正、正式記録の一覧・詳細・過去のことば取得・論理取消は、既存の認証・所有者確認付きで利用可能。課金チェックをAPI全体へ一括適用しない。
- 途中会話の更新で `409 FREE_PERSON_SELECTION_REQUIRED`／`403 FAMILY_PLAN_REQUIRED` を受けた場合は、自動保存・AIの自動再試行を止め、保存できない旨を案内し、その画面の未保存入力を保持する。ホーム・プラン画面へ自動遷移しない。
- 応答が届かず成功・失敗が不明な場合、sessionの存在・段階をsummaryで確認する。本文取得が許可されていれば既存の復旧処理へ接続する。未選定なら選択、対象外なら再購入後に本文を取得する。同じAI処理を自動で重ねて実行しない。
- summaryだけで保存内容が確認できなければ「保存済み」と表示しない。通信結果不明時は入力を保持して既存の再確認へ接続する。利用制限が確認された場合は下記のホーム経由とし、入力画面で選択・保存を再試行する導線は追加しない。再読み込みや画面離脱後の未保存入力の復元は追加しない。
- 入力中の画面では無料対象確定APIを呼ばず、利用者がホームへ戻る操作を選んだ場合、未保存入力の離脱確認後に元の本人のUI-005へ戻る。確認取消時は画面と入力を保持する。離脱前に拒否された保存を再実行することを前提にせず、DBの途中会話・stageは削除・変更しない。ホームで開始・再開を選んだ際に最新の利用可否を確認し、未選定で本人が1名ならその本人を確定して元の操作を継続し、2〜3名なら既存モーダルへ接続する。対象外なら既存プラン案内へ接続する。複数名のモーダルで選択を確定した場合は会話を自動実行しない。画面設計6.21節に従い、許可された再開はDB保存済みの内容から行う。

接続確認では、無料対象外の正式記録が閲覧できること、summaryに本文が含まれないこと、直URL・直接APIでも利用不可の更新ができないこと、期限後でも成功済み正式保存の再送結果を確認できることを対象とする。通常はmock／stubとテスト用DBで実施し、今回の文書作成で試験済みとはしない。

有料プランの正式名称は「つなぐプラス」とする。名称変更は利用者向け表示に適用し、既存のAPI契約値 `family`・`family_plan_required`・`FAMILY_PLAN_ACTIVE`・`FAMILY_PLAN_REQUIRED` は維持する。これらの内部識別子を画面のプラン名として表示しない。

#### 17.2.4 購入予約・状態遷移・再試行

認証済みのFirebase UIDからアプリDBの`users.id`を特定し、購入の`payment_purchases.user_id`へ紐付ける。Stripeとの対応は購入ごとのCheckout Session ID・PaymentIntent IDで管理し、照合用metadataには購入IDを使用する。Firebase UIDをStripeとの直接の紐付けキーとして使用しない。

Stripe Customerの明示的な作成・管理、`stripe_customer_id`の永続化・利用者との恒久的な紐付けはMVP対象外とする。Checkout作成・再購入・決済照合にCustomerの作成・再利用を前提とする処理を追加しない。[DB設計16.2節](database-design.md)の購入と利用者の対応を使用し、Webhookでは17.2.5節の照合を維持する。

1. 利用者の行をロックし、本人が1名以上登録済みであること、有料期間中でないこと、進行中購入の有無を確認する。本人0名なら購入開始を拒否し、購入予約・Stripe Checkout作成へ進めない。
2. 新規の場合は、購入ID・期待するPrice ID・金額・通貨・Stripe冪等キー・`creating` をDBへ保存してcommitする。その後StripeへCheckout作成を要求する。単発 `mode=payment`、カード、数量1、総額500円、固定の戻り先（UI-021、`/plan`）をBackendで設定する。成功・中断とも同じ画面を使用し、環境ごとの絶対URLは設定時に確定する。利用者入力の任意URLは使用せず、帰還時はURLだけで支払結果を確定しない。購入IDを照合用metadataへ設定し、PaymentIntentにも引き継ぐ。
3. 同じ作成要求の再送は、保存済みの同じキー・同じパラメータを使う。`retry_purchase_id` がある要求はその購入だけを処理し、行が終了済みでも新規購入へフォールバックしない。本文なしの要求でSession ID不明のcreatingを見つけた場合は `409 PURCHASE_PENDING` とし、再確認・対象を指定した手動再試行へ案内する。作成要求の全パラメータを再現できるよう設定変更の影響も契約化する。別タブからの要求でも、進行中購入に合流する。
4. Stripe応答でSession ID等を保存する際は、Webhookが先に反映した結果を `open` へ戻さない。作成応答を失った場合も `creating` のまま照合し、新しい購入を作らない。
5. 採用済みの再試行方針として、既存Sessionが未払い・`open` で再開可能なら、そのSessionから取得したURLを返す。未払い・`expired` と確認できた場合のみ、元の購入を終了扱いにし、有料期間・他の進行中購入も再確認して新規作成できる。完了済み・結果不明なら照合へ進む。

Checkout作成時の設定は次の採用済み方針に従う。

- テスト用の単発Price（500円・JPY）、数量1、`mode=payment` を指定する。
- `automatic_tax.enabled=false` を明示し、明細の `tax_rates`・`dynamic_tax_rates` は指定しない。独自の税計算・税率マスタを追加しない。
- 割引・プロモーションコード・送料・数量変更を導入せず、表示と支払総額を500円で一致させる。
- `payment_method_types=['card']` を指定し、Linkやカード以外の支払方法を追加しない。テスト環境のStripe設定でApple Pay・Google Pay・Linkを無効化する。`card` の指定だけでウォレットも非表示になるとは扱わず、Stripe側の設定とCheckout表示を確認する。
- 初回要求の設定を `checkout_request_params` の許可項目に保存し、同じ冪等キーの再送で変更しない。これによるAPI入出力・DBテーブルの追加は行わない。

今回の税設定はテスト決済MVPに限り、本番課金の税務判断を確定しない。アカウント設定の適用範囲・APIバージョンとの整合・実画面は実装時に確認する。判断経緯は[決済仕様4.10節](payment/payment-mvp-spec.md#410-税ウォレットの設定方針採用)、検証は[テスト設計3.1節](test-design.md)を参照する。

Stripeの冪等キーは永続的な重複防止台帳ではなく、24時間経過後には削除され得る。同じキーならいつまでも安全と扱わない。Session ID不明のまま保持期間を越えた作成要求は、自動的に作り直さず照合・調査対象にする。既知のSessionは直接取得し、イベント等からも元の購入を確認する。[Stripeの冪等リクエスト](https://docs.stripe.com/api/idempotent_requests)

| 現在の状態・検証結果 | 保存する状態／次の処理 |
| --- | --- |
| 新規購入を予約・commit | creating。その後初回と同じ要求・同じキーでStripe作成 |
| Sessionがopen、unpaid、有効なURLあり | open。同じSessionを再利用 |
| 支払済み、期間起点または照合材料が未取得 | pending。成功イベントの照合へ進む |
| 支払済み、期待値・成功イベント・他購入との整合をすべて確認 | fulfilled。利用期間を一度だけ反映 |
| Sessionがexpiredかつunpaid、既存成功記録なし | expired。別の進行中購入・有料期間も確認してから新規作成可 |
| 作成が実行されずSession未作成と確実に分かる入力エラー等 | failed。設定不備の修正を含め、再試行可能性を確認 |
| timeout、接続切断、Stripe 5xx | 結果不明を維持。failedへ変更しない |
| 金額・商品・環境・購入対応の不一致、重複購入、復旧限界 | review_required。購入・有料化を自動で進めない |

カードが拒否されたことやcancel URLへの帰還だけでfailedにしない。Stripeへの再照会結果を使う。同時のWebhook・購入作成応答・再確認では、DBを再読込してから更新し、後から到着した古いopen／expiredの結果でfulfilledやreview_requiredを巻き戻さない。調査済みのreview_requiredからの解除は17.2.5の復旧手順に限定する。

#### 17.2.5 Webhook・復旧

##### 対象通知と受信

自アカウントのテスト環境・snapshot形式で、`checkout.session.completed`、`payment_intent.succeeded`、`checkout.session.expired` の3種類を採用する。API／Webhookのバージョンは利用環境で対応を確認して固定し、SDKの暗黙の最新版に依存しない。Subscription・Invoice・返金・非カードの遅延決済イベントは追加しない。

raw bodyと署名を検証した後、DBに保存した購入・期待するPrice／数量・総額500円／JPY・mode・テスト環境・SessionとPaymentIntentの対応を照合する。PaymentIntent通知が先なら、購入metadataを手がかりとし、既知のSessionまたはPaymentIntentを指定したSession一覧から対応を確認する。metadata単独で利用資格を付与しない。[Session一覧API](https://docs.stripe.com/api/checkout/sessions/list)

| ケース | HTTPと保持方法 |
| --- | --- |
| 不正署名・raw body不正 | 400。イベント記録・利用資格変更なし |
| 対象外のイベント／このアプリの購入ではない通知 | 200。資格変更なし。対象外イベントの本文を保存しない |
| 対象の成功イベントを取得、照合は未完了 | 対応を確認できたイベントの最小情報のみ保存可能。反映未完了のためprocessed_atはnull、503で再送可能にする |
| 反映／未払い終了の確認が完了 | DB commit後200。重複通知も成功済みを確認して200 |
| 一時的なStripe／DB障害、予算内に照合が終わらない | 503。成功済みとせず、未完了の再送で再開する |
| 対象購入の恒久的不一致 | review_requiredと定型理由を保存して200。自動再送で解決しないため調査対象にする |

処理済みイベントIDで重複排除し、さらに購入単位のfulfilled判定で異なるイベントからの二重反映を防ぐ。事前保存したprocessed_at=nullのイベントは再処理する。恒久的不一致でprocessed_atを設定した場合、復旧時にはイベントの通常重複判定を迂回する**明示的な再照合**を行い、同じ支払照合・transaction処理を通す。DBへ期限だけを手書きして復旧しない。

##### 成功日時の取得と上限

1. 購入に保存済みの成功イベントID／日時、次に同購入の未処理イベント記録を確認する。
2. 取得できなければEvents APIを `type=payment_intent.succeeded`、購入作成時刻の5分前以降〜照会開始時刻で絞る。PaymentIntent IDによる直接検索パラメータはないため、取得したイベントの `data.object.id` を照合する。
3. 1回の画面再確認では1ページ100件・最大3ページ、Stripe通信の合計予算10秒とする。Webhookも無制限のページ走査を行わない。各通信のtimeoutを残り予算以下に設定し、SDK内部の再試行も予算に含める。
4. 上限到達・一致未発見は「未払い」の証明にならない。pendingを維持し、通信不能は503。検索し切れない場合は開発者の調査へ引き継ぎ、利用者の連打で全件検索を繰り返す運用にしない。

Events APIは過去30日までを取得する仕様である。イベントが保持範囲外・不明の場合は別時刻で補わずreview_requiredとして開発者が確認する。**元の成功イベントID／createdを保存済みなら、30日経過後もその値を使える。未保存で回収不能な場合の自動復旧は保証しない。** [Events APIの範囲・フィルター](https://docs.stripe.com/api/events/list)

##### Checkout作成応答を失った場合

- Session IDがDBにあれば直接取得する。取得できたWebhookから対応Sessionを確定できる場合もそのIDを保存する。
- ID不明でも、初回のStripe作成試行から23時間未満なら、明示的な購入再試行で保存済みの**同じ冪等キー・同じ要求パラメータ・同じAPIバージョン**を使うとする。23時間は24時間に対する余裕を置くMVPの採用値であり、Stripeの公式の保証時間ではない。
- 23時間以上は作成POSTを自動再送せずreview_required。開発者が購入ID、作成時間帯、Session一覧、イベントを照合する。作成期間で絞ったSession一覧のmetadataはアプリ側で確認し、APIにmetadata検索があると仮定しない。
- Stripeの冪等キーは24時間経過後に削除され得るため、同じキーでも永久に重複作成を防ぐと扱わない。保存済みキーで500が再現する場合も別キーへ切り替えない。[冪等リクエスト](https://docs.stripe.com/api/idempotent_requests)

##### 作成復旧を画面から手動実行する条件（採用）

再確認APIは、所有者を確認し、次の条件をすべて満たす場合だけ `purchase_status=creating`・`purchase_action=retry_creation` と対象の `purchase_id` を返す。

- 本人登録済み・現在無料で、対象が当該利用者の進行中購入である。
- Session IDが不明で、支払成功・反映待ちを示す情報や調査対象の不一致がない。支払結果待ちのpendingやreview_requiredは対象外。
- `first_create_attempt_at` が保存済みで、サーバー時刻との差が0以上23時間未満。同じ冪等キー・要求パラメータ・APIバージョンを保存済みで再現できる。

再確認は作成POSTを再送しない。Session ID不明のまま支払結果待ちのpendingへ一律に変更せず、作成結果不明はcreatingとして区別する。時刻・復旧情報が欠落／不整合、または23時間以上ならreview_requiredとし、手動作成再試行を案内しない。初回外部要求前に停止し `first_create_attempt_at` がない購入も、推測で再送せず開発者が確認する。

Frontendは案内を受けた場合だけ、同じプラン画面に「購入手続きを再開できます。」と「購入手続きを再開する」を表示する。押下すると `POST /me/purchases` に `retry_purchase_id` を送信する。再読み込み・画面再表示ではまずGET・再確認を行い、前回の案内だけで実行しない。

購入APIは所有者・現在の利用資格・対象購入・経過時間を再確認する。Session IDが引き続き不明で条件を満たす場合だけ、保存済みの同じ要求を送る。新しい購入行・冪等キーを作らず、`first_create_attempt_at` も更新しない。

- その間にSession IDを取得済みなら再送せず照合する。open・unpaidなら同じURLを200で返し、支払済みなら17.2.2の反映・409・最新状態取得へ接続する。
- 対象が終了済み・別の進行中購入に変わった場合は `409 PLAN_STATE_CHANGED`、pending／review_requiredまたは再試行の時間条件を満たさなくなった場合は `409 PURCHASE_PENDING` とし、GET・再確認へ戻す。別購入は作らない。
- 通信不能は503で、無料・未払いと断定しない。保存済みキーで500が再現する等、通常の復旧で解消できない場合はreview_requiredへ引き継ぐ。キーやパラメータを変更して回避しない。
- 連打・複数端末も同じ購入と冪等キーを使用する。Stripe側で同一要求の処理中と確認した場合は `409 PURCHASE_PENDING` とし、自動再送しない。応答保存時も既存のロック順序と状態再確認を維持し、Webhook先着によるfulfilled等を巻き戻さない。

Frontendは送信中のボタンを無効化する。Frontend・Backend・Stripe SDKによるCheckout作成要求の自動再試行は追加せず、この経路のSDK自動再試行も無効化する。別の画面・API・DBテーブルや定期復旧処理は追加しない。

##### 開発者向けの復旧手順（管理画面は追加しない）

1. 調査対象購入を特定し、DBの購入ID／Session ID／PaymentIntent ID／イベントID／定型理由とStripeの対象環境を照合する。ACP本文・個人情報・秘密情報は調査記録へ転記しない。
2. 配送失敗であれば接続先・署名設定・処理エラーを修正し、元イベントを再送する。Dashboardの再送は生成後15日以内、CLIは30日以内。テスト環境の自動再送は数時間に3回であり、本番の最大3日と混同しない。[Webhook再送仕様](https://docs.stripe.com/webhooks#automatic-retries)
3. 通常の再送で足りなければ、Backendの同じ照合サービスを呼ぶ開発者向け手順から購入を再確認する。確認済みの元Session／イベントを使い、期間起点・金額・所有関係・既存反映を再検証する。実行前後の状態と結果を機微情報なしで記録する。
4. 成功根拠を回収できれば一度だけ反映。支払い可能な元Sessionがあればopenに復旧。未払い終了を確実に確認できた場合だけexpired／failedに変更し、新規購入を許可する。
5. いずれも証明できない場合はreview_requiredを保持する。推測で期限を付けず、新規決済・自動返金もしない。このケースの個別対応は通常の自動復旧と区別する。

MVPの実接続確認時は未処理購入・配送失敗を確認し、30日放置を前提にしない。恒常的な本番運用の監視担当・頻度・通知手段は別途必要であり、本テスト用MVPで本番の復旧保証まで確定したとは扱わない。

### 17.3 その他の未確定事項・将来検討

以下はMVP実装時または関連設計書で最終確定する。

- Request / ResponseのPydanticモデル名
- LLM provider固有エラーの細かな変換実装（Frontendへ返すHTTP Status・error.codeは4.3で確定済み）
- `request_id` の生成ライブラリ等（Requestごとの生成・`X-Request-ID` Response Header返却・Backendログへの同一ID付与は4.9で確定済み）
- 記録一覧のページネーション
- StripeのAPI／Webhookバージョン、テストPrice ID、固定帰還URL、総額500円を維持する税／カード・ウォレット設定の実環境確認（契約自体は17.2で採用済み）
- 取消済み記録の復帰API
- 1件のACP記録だけを個別取消する機能
- Redisクライアント／ライブラリ、Redisコマンドの具体的な組み方、`Retry-After` 算出の内部実装（LLMレート制限の対象・回数・方式は12.3で確定済み）
- LLM provider用HTTPクライアント／SDKの具体的な設定方法（自動再試行・再試行回数・バックオフの方針は14章で確定済み）
- 同時リクエストの具体的な排他制御方式（決済・本人登録の採用済みロック順序はDB設計16.2節を優先。それ以外のDBロック・Redis lock・SQL文・transaction isolation levelは各APIおよび14.4に従う）
- ユーザー向けエラー文言の最終コピー

これらは未確定事項を推測で補完せず、必要に応じて後続設計・実装時に確定する。
