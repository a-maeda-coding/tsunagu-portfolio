# セキュリティ設計書

対象：ACP支援アプリMVP／位置づけ：MVPに必要な最小限のセキュリティ方針

## 1. セキュリティ設計の目的

現行のPRD・API・DB・ログ・テスト・技術構成をもとに、ACP支援アプリMVPに必要なセキュリティ方針を整理する。Stripeの採用済み契約は8.3節に反映する。本番インフラ等の未確定事項は、仕様確定後に本書を更新する。

本書は設計上の方針を示し、実装・検証済みであることを意味しない。認証・認可方式、API、DB、画面、MVPの機能範囲は変更しない。

| 参照資料                                                                                | 本書で参照する内容                                                   |
| --------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| [PRD](PRD.md)、[要件定義](requirements.md)                                              | MVPスコープ、ACPの主体性・データ保護、MUST要件                       |
| [API設計](api-design.md)                                                                | 認証・認可、Validation、Rate Limit、Error Response、再試行の正本     |
| [DB設計](database-design.md)                                                            | 所有関係、制約、正式保存、取消・データ整合性の正本                   |
| [画面設計](screen-design.md)                                                            | 本人選択、入力・表示・エラー時の振る舞いの正本                       |
| [テスト設計](test-design.md)                                                            | セキュリティ確認範囲・方法、架空データ、不具合管理                   |
| [ログ設計](logging-design.md)                                                           | ログの出力禁止情報、request_id、例外時の記録、未確定の運用事項の正本 |
| [技術選定](../development/tech-stack.md)、[技術構成](system-architecture.md)            | Firebase、FastAPI、SQLAlchemy、Redis、OpenRouter等の採用方針         |
| [開発環境構築方針](../development/development-environment.md)、[資料一覧](../../README.md) | CORS、環境変数、Secret管理、現行資料の位置づけ                       |

Archive・旧WF・旧設計書・PoC資料は現行仕様の根拠としない。具体的な入力上限・HTTP Status等を本書へ網羅転載せず、各正本を参照する。

## 2. 守るべき情報と主な脅威

### 2.1 守るべき情報

| 区分             | 主な情報                                                                                                                                  |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| 本人に関する情報 | 本人プロフィール、本人の発言・過去の「大切なことば」、`person_words`、振り返り原文 `conversation_note`、`family_insight`、`trigger`       |
| 会話・記録データ | AI提案・整理候補、`draft_candidates`、途中会話 `conversation_sessions`、正式な会話記録 `conversation_records`、確認済み内容 `acp_records` |
| 認証・秘密情報   | Firebase ID Token、認証情報、Firebase関連秘密情報、OpenRouter API Key、Stripe Secret Key、DB・Redis接続情報のSecret等                     |

利用者向けの「あなたの気づき」は内部の `family_insight` に相当する。内容を本人の発言と混同せず扱う。

### 2.2 主な脅威と対応の所在

想定するのは、未認証のアクセス者、他ユーザーのデータを操作しようとする認証済み利用者、および通常利用中の誤操作・実装や設定の不備である。フルSTRIDE分析は行わず、現行MVPに関係する以下のリスクを扱う。

| 脅威・リスク                                                 | 主な対応                                                                      |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------- |
| URL・RequestのID差し替えによる他ユーザーのデータへのアクセス | BackendでToken検証と所有者確認を行う（3章）                                   |
| 同一ユーザー内の別本人データの混在                           | 対象本人と関連IDを検証し、選択本人ごとに取得・表示する（3.2・5.1節）          |
| 入力・AI出力によるXSS、入力によるSQL Injection               | 文字列としての表示、SQLAlchemy／パラメータバインド、Backend Validation（5章） |
| Token・API Key等の漏えい、ACP本文のログ混入                  | Secret管理と本文のログ出力禁止（6章）                                         |
| 不要な個人情報・秘密情報のLLM送信                            | 会話提案・会話整理の入力を分け、必要な情報に限定（6.3節）                     |
| LLM APIの過剰利用                                            | 認証ユーザー単位のRedis Rate Limit（5.5節）                                   |
| 不正stage遷移、二重保存、保存失敗によるデータ不整合          | 操作条件の検証、制約、transaction／rollback、冪等性（5.1・7章）               |

## 3. 認証・認可

### 3.1 Firebase Authentication

- メールアドレス＋パスワードによる会員登録・ログインをFirebase Authenticationで行う。FrontendはFirebase JS SDKを利用する。
- Frontendは取得したFirebase ID Tokenを `Authorization: Bearer <Firebase ID Token>` でBackendへ送信する。
- Backendはfirebase-adminでID Tokenを検証し、検証済みの `firebase_uid` をもとにDBユーザーへ対応付ける。Tokenなし・無効・期限切れ等の認証不成立は、API設計の401／`AUTHENTICATION_REQUIRED` として拒否する。
- `POST /me/sync` で認証済みユーザーを重複なく同期する。`GET /me` は読み取り専用とし、同期処理に置き換えない。
- ログアウトはFirebase signOutを利用する。認証情報・TokenはログやError Responseへ出力しない。

メールアドレス・パスワードの管理はFirebase側の責務とし、PostgreSQLへ重複保存しない。アプリBackendはToken検証・DBユーザーとの対応付け・認可を担う。

Backend独自のパスワードポリシー、bcrypt／argon2等のハッシュ方式、JWT発行、有効期限・Refresh Token実装は追加しない。MFA・OAuth・SSO等の新しい認証方式も追加しない。詳細は[API設計3章](api-design.md)、[DB設計6.1節](database-design.md)、[画面設計6.2・6.3・6.19節](screen-design.md)に従う。

### 3.2 Backend認可・データ分離

**ログインユーザーに紐づくデータだけを操作できるよう、Backend側で所有者を確認する。** Frontendの表示制御やRequestで渡されたIDだけを認可の根拠にしない。

| 対象                                  | 確認する関係                                 |
| ------------------------------------- | -------------------------------------------- |
| 本人（person）                        | `persons.user_id` とログインユーザーのDB ID  |
| 途中会話（conversation_session）      | sessionの `person_id` から本人の所有者を確認 |
| 正式な会話記録（conversation_record） | recordの `person_id` から本人の所有者を確認  |
| ACP記録（acp_record）・過去のことば   | 親の正式な会話記録から本人・所有者を確認     |

他ユーザーのperson・session・recordの閲覧・更新等を拒否する。正式保存の再送で既存recordを返す場合も認可を省略しない。認可拒否のStatus・error.codeは各APIの既定契約に従う。

同一ユーザーが複数本人を扱う場合も、対象本人を越えて記録・途中会話・過去のことばを混在させない。過去のことばの選択では、同一本人・同一テーマ・`person_words`・親会話が有効という条件をBackendで検証する。既存の400／`INVALID_PAST_RECORD` 等の扱いは変更しない。

Frontendに保持する前回選択本人は認可情報ではない。ログイン後に `GET /persons` の結果と照合してから復元する。複雑なRBAC／ABACや新しい権限テーブルは導入しない。詳細は[API設計3・9・10章](api-design.md)、[画面設計6.3・6.18節](screen-design.md)に従う。

## 4. 通信・CORS

- 本番のFrontend／Backend間はHTTPSを前提とし、Token・API Key・ACP本文等を平文通信しない。BackendからFirebase・OpenRouter・Stripe等の外部サービスへもHTTPSで通信する。
- ローカル開発の接続は[開発環境構築方針6.1節](../development/development-environment.md)のlocalhost構成に従う。本番の通信設定と区別する。
- Next.jsとFastAPIが異なるOriginで動作する構成に合わせ、必要なCORS設定を行う。許可するFrontend Originを限定し、`*` を安易に許可しない。開発／本番で必要な許可先を分ける。
- 現行資料には開発用CORS設定を行う方針があり、具体的な許可Originは未確定である。本書ではドメイン・ポートの許可値を固定しない。CORSをBackend認証・認可の代わりにはしない。

TLSバージョン・暗号スイート、HSTS等の本番インフラ固有設定は、デプロイ先確定後に確認する。CSP等の未設計のSecurity Headerを今回必須化しない。

## 5. 入力・出力対策

### 5.1 Backend Validation

FrontendのValidationだけに依存せず、FastAPI／PydanticとBackendの業務処理で以下を確認する。

- 型、必須項目、最大文字数、Enum／許可値、ID形式と対象の存在。
- `person_id`、選択項目 `selected_item_id`、過去記録 `selected_past_record_id` 等の関連・利用条件。
- stageごとの許可操作・遷移、`draft_candidates` の形式・分類・保存対象条件。
- LLMのStructured Outputs／Response Schemaへの適合。構造不正・上限超過の出力を自動で切り詰めたり、部分的に採用したりしない。

所有者確認と入力の形式検証はそれぞれ行う。文字数・空値・許可値・Status等の詳細は[API設計4・10・12・13章](api-design.md)、画面での扱いは[画面設計5章](screen-design.md)を正本とする。

### 5.2 XSS

**MUST要件としてXSSに留意する。** React／Next.js標準のエスケープを利用し、ユーザー入力・ACP本文・AI出力を文字列として表示する。HTMLとして直接描画せず、`dangerouslySetInnerHTML` は原則使用しない。

表示確認・コードレビューの範囲は[テスト設計2.4節](test-design.md)に従う。新しい描画・マスク用ライブラリやCSP設定を本書で追加しない。

### 5.3 SQL Injection

**MUST要件としてSQL Injectionに留意する。** 採用済みのSQLAlchemyを利用し、ORM／パラメータバインドを基本とする。ユーザー入力をSQL文字列へ直接連結しない。Raw SQLを利用する場合もパラメータ化する。

主要入力経路の確認とレビューは[テスト設計2.4節](test-design.md)に従い、未採用のライブラリを追加しない。

### 5.4 CSRF・Cookieの扱い

現行のアプリAPI認証は、FrontendがFirebase ID TokenをAuthorization Headerへ付与する方式であり、Cookieベースの認証セッションは採用していない。そのため、Cookie認証を前提とするCSRF Token、Secure Cookie、SameSite等をMVP必須設定として新設しない。

これはCSRF対策全般が不要という判断ではなく、現行の認証方式に合わせた対象範囲の整理である。将来Cookieベース認証等へ変更した場合は再検討する。

### 5.5 Rate Limit

API乱用・LLM APIコスト／負荷の抑制として、[API設計12.3節](api-design.md)のRedisレート制限を使用する。

- 会話提案のsession作成APIと会話整理のorganize APIのみを対象とし、認証ユーザー単位の共通カウントとする。
- 最大10回／1分、固定ウィンドウ方式、TTLは60秒を基本とする。
- 認証・認可・Request Validation・stage等の業務Validation通過後、LLM呼び出し直前に判定する。Validation等で呼び出しに到達しないRequestはカウントせず、provider側で失敗した呼び出しはカウントする。
- 超過時はLLMを呼ばず、429／`RATE_LIMIT_EXCEEDED` を返す。organizeでは判定前に保存した最新原文を保持する。
- 自動再試行は行わず、`Retry-After` が返された場合はその時間まで再実行させない。
- Redisの接続失敗・timeout等でレート制限を判定できない場合は、LLMを呼ばず、API設計の503（`AI_PROPOSAL_FAILED` / `AI_ORGANIZATION_FAILED`）を返す。MVPではコストと過剰利用の抑制を優先し、判定できないままLLMを実行しない。429は実際に回数上限を超えた場合に限る。

provider側の一時的な制限はアプリ自身の429と混同せず、API設計の503等へ対応付ける。通常API全体への新しい制限やBot対策サービスは追加しない。

Redisの接続情報（URL・パスワード等）や、リクエスト本文・生のエラー本文はログ・応答に出さない。

### 5.6 ファイルアップロード

現行MVPにファイルアップロード機能はなく、MVP対象外とする。ファイルタイプ検証・ウイルススキャン等は新規設計しない。

## 6. 機密情報・個人情報

### 6.1 Secret管理

Firebase関連秘密情報、OpenRouter API Key、Stripe Secret Key、DB・Redis接続情報のSecret、その他Backend Secretは環境変数で管理する。

- ソースコードやGitへ実値をコミットしない。実値入り `.env` をGit管理対象外とする。
- `.env.example` 等には変数名・説明・空値またはダミー値のみを記載する。
- Backend SecretをFrontendや `NEXT_PUBLIC_` 等のブラウザ公開値へ含めない。
- Error Response・ログ・GitHub Issueへ秘密情報を出さない。

配置・読み込み方法は[開発環境構築方針14〜16章](../development/development-environment.md)に従う。具体的な本番Secret管理サービスは未採用であり、本書でSecret Manager等を必須化しない。

### 6.2 ACP本文

本人プロフィール、本人の発言、「大切なことば」、`conversation_note`、`family_insight`、AI整理候補、`trigger` は、認可された記録・表示・AI処理等の必要な用途に限定して扱う。本人に伝えたうえで記録・利用するという[画面設計6.20節](screen-design.md)の前提を維持する。

**マスクして大量に残すのではなく、ACP本文そのものを原則ログへ出力しない。** 開発・本番、DEBUG、例外発生時にも適用する。禁止情報の詳細は[ログ設計6章](logging-design.md)を正本とし、独自のマスキング方式・保存時暗号化方式を新設しない。

### 6.3 LLM連携

OpenRouterへ送る情報は、[API設計12章](api-design.md)で定義した処理別の入力に限定する。

| 処理       | 送信する業務入力                                                                      |
| ---------- | ------------------------------------------------------------------------------------- |
| 会話提案AI | テーマ、選択した小項目／STEP、任意の `trigger`、任意選択した過去の「大切なことば」1件 |
| 会話整理AI | テーマ、選択した小項目／STEP、`conversation_note`                                     |

不要な本人プロフィール、Firebase ID Token、Backend Secret等をプロンプトへ混入させない。会話整理AIへ `trigger`・過去のことばは渡さない。OpenRouter API Keyはサービス認証用の秘密情報として扱い、会話内容には含めない。

送信先のproviderは8.2節の条件で限定する。必要なACP本文をLLMへ送信する既存仕様は維持し、不要な情報の送信と区別する。Prompt全文・LLM Response本文は開発・本番ともログへ出さない。PoCの評価記録を本番アプリケーションログへ流用しない。

AIは本人の意思や医療判断を決めず、利用者が確認・修正した内容だけを正式保存する。構造検証と出力内容の品質確認は別に扱い、[テスト設計2.3節](test-design.md)に従う。

### 6.4 ログ・Error Response

- Application Log・HTTP概要とも、Python標準loggingで記録する。Uvicorn標準のアクセスログは、生のURL・クエリを含むため使用しない。
- 認証失敗、認可拒否、Rate Limit、不正stage遷移等はアプリケーションログ内で識別可能にする。独立した監査ログ基盤は追加しない。
- Request／Response Body・Header、ACP本文、Token、API Key、個人情報、外部サービスの生メッセージ等を一括で記録しない。stack traceやValidation詳細、SQLパラメータへの混入も防ぐ。
- 利用者向けError ResponseはAPI設計の `error.code`／`error.message` とし、内部例外、stack trace、DBエラー詳細、providerの生エラーをそのまま返さない。
- BackendがRequestごとに生成したrequest_idを、正常・エラー・204 Responseの `X-Request-ID` と関連ログへ同じ値で付与する。JSON Bodyには追加しない。

開発DEBUG／INFO、本番INFO以上というログ出し分けを維持する。ログ項目・出力禁止情報・例外時の安全な記録方法は[ログ設計](logging-design.md)、Error Responseと画面表示は[API設計4章](api-design.md)・[画面設計5.3節](screen-design.md)に従う。

## 7. データ保護・整合性

不正操作や記録の破損を防ぐため、既存の[DB設計](database-design.md)・[API設計](api-design.md)の以下の方針を維持する。

- 所有者確認に加え、外部キー・UNIQUE・CHECK等の既存制約とBackendの業務Validationを適用する。外部キーだけで過去記録の利用条件を保証したことにはしない。
- 本人ごとの途中会話は最大1件とし、許可されたstage・操作条件をBackendでも確認する。
- AI整理前に最新原文を保存し、失敗時も保持する。通信結果不明時は途中状態を取得して復旧する。
- 正式記録・ACP記録の作成と途中会話の削除を同一transactionで行う。失敗時はrollbackし、途中会話を保持する。
- `source_session_id` による冪等性を保ち、再送・同時保存による重複を防ぐ。既存記録が取消済みの場合は復活・再保存しない。
- 正式保存後は記録内容を編集せず、誤登録は会話単位の論理取消とする。取消済みの親記録と配下の内容を通常表示・AI再利用から除外し、物理削除しない。

テーブル・カラム・制約・排他方式の詳細を本書で追加・変更しない。途中会話の確認後破棄は、正式記録の論理取消と区別して既存仕様に従う。

## 8. 外部サービス

### 8.1 Firebase

認証・認証情報管理をFirebase Authenticationへ委ね、アプリ側で独自認証を増設しない。FrontendのSDK利用とBackendのToken検証・認可を分離する。詳細は3章に従う。

### 8.2 OpenRouter

LLM APIはOpenRouterを使用する。OpenAI APIへの直接接続を別途追加しない。API KeyはBackend側で管理し、必要な入力、出力検証、失敗処理、レート制限は5・6章とAPI設計に従う。

会話提案AI・会話整理AIとも、Backendの共通OpenRouter clientで同じprovider条件を指定する（#127）。

| 指定 | 値 | 目的 |
| --- | --- | --- |
| `provider.data_collection` | `"deny"` | 入力を学習等に利用するproviderへ送らない |
| `provider.zdr` | `true` | provider側で入力を保持しない（Zero Data Retention）endpointだけを使う |
| `provider.require_parameters` | `true` | strictなStructured Outputsに対応しないendpointを使わない |

- 学習しないことと保持しないことは別の条件として扱い、両方を指定する。ここでの「保持しない」はprovider（モデルを提供する事業者）側の扱いであり、OpenRouter自体のログ保存は次項のアカウント設定に従う。ZDRでも処理のための一時的な送信は行われるため、「外部へ送らない」とは扱わない。送信する情報は6.3節の範囲に限定する。
- 条件を満たすendpointどうしの切り替え（OpenRouterのfallback）は許可する。条件を満たすendpointがない場合は条件を緩めずに失敗させ、[API設計4.3節](api-design.md)に従う。
- OpenRouterのアカウント側のPrivacy設定はRequest側の指定と併用される。本MVPで使用するスクール配布のAPI Keyでは、2026-10-17に講師・運営へ確認した結果、次のとおりである。アカウント設定は運用者（スクール）の管理であり、アプリ側からは変更しない。
  - providerによる学習・データ収集は制限されており、Request側の `data_collection: "deny"`・`zdr: true` の指定も利用条件上可能である。
  - OpenRouterのInput & Output LoggingはONであり、記録された入出力はスクールの管理者だけが閲覧できる。
  - OpenRouterによる製品改善等への入出力の利用と、BroadcastはOFFである。
- OpenRouter側に入出力が記録されるため、本MVPの動作確認・デモでは架空データだけを使い、実在する本人・家族の情報を入力しない（10章・[テスト設計](test-design.md)の架空データ方針と同じ）。
- 2026-10-15時点で `openai/gpt-5-nano` の条件適合endpointはAzureのみである。対象providerはOpenRouter側で変わり得るため、モデル変更時や実接続確認時に再確認する。モデル・Prompt・Schemaはこの条件のために変更しない。

### 8.3 Stripe

StripeはMVPのMUST要件であり、ホスト型Checkoutによる総額500円の単発購入を採用する。SecretはBackend側の環境変数等で管理し、Frontend・ログ・Error Responseへ露出させない。テストは[テスト設計5.1節](test-design.md)に従いmock／Stripe test modeを利用し、実課金に依存させない。

利用者向けの購入・無料対象操作はBackendで認証・所有者確認を行う。本人0名の購入、プラン別人数超過、無料対象外の新たな記録操作を、直接API呼び出しでも許可しない。正式記録の閲覧・取消・プロフィール訂正は所有者確認付きで維持する。

カード情報はStripeのホスト型Checkoutで入力し、アプリでカード入力・保存を実装しない。成功URLやFrontendの価格・成功フラグだけを信用せず、Backendで利用者・購入・商品・金額・通貨・支払状態を照合する。Webhookの署名検証を行い、検証前の通知から資格を付与しない。重複要求・再送・結果不明からの再試行で二重付与しない。

API入出力・対象3イベント・署名検証／購入照合・復旧は[API設計17.2節](api-design.md)の採用済み契約に従う。WebhookはFirebase認証の例外だがraw bodyと署名を検証する。決済Responseはno-storeとし、購入URL・機微情報をキャッシュ／ログへ残さない。復旧用JSONBはBackendが設定した許可項目だけを保存し、任意入力・Secret・カード情報を含めない。専用Customer管理テーブル・Subscription・返金連携はMVPへ追加しない。StripeのAPIバージョン・Price・帰還URL・税／ウォレット設定は実環境で確認する。

## 9. インフラ・依存パッケージ

Frontendはホスト環境、Backend・PostgreSQL・RedisはDocker Composeという既存構成に従う。本番デプロイ先は未確定であり、AWS IAM、VPC、Security Group、WAF、CloudFront、Secret Manager等を正式仕様として追加しない。

コンテナイメージ・依存パッケージは採用方針に従ってバージョンを固定し、不要な古いバージョンを放置しない。既知の重大な脆弱性が判明した場合は影響を確認し、必要な更新・再テストを行う。更新頻度や新しいスキャン基盤は固定しない。

GitHub Actionsは導入済みで、Frontend CI（`npm ci`・Lint・Format確認・テスト・Build。`frontend/`を変更する`develop`向けのPRで実行）とBackend CI（Ruff・`alembic upgrade head`・pytest。`develop`向けのPRと`develop`へのpushで実行）が動作する。詳細は[技術構成13章](system-architecture.md)に従う。Dependabot設定は存在せず、Dependabot、Snyk、npm audit自動化、pip-audit等をMVP必須ツールとして追加しない。依存パッケージの脆弱性が判明した場合は、本節の方針に従って影響を確認し、必要な更新を行う。本番インフラ固有の設定は基盤確定後に確認する。

## 10. セキュリティ確認・インシデント対応

### 10.1 テストとの連携

[テスト設計2.4・3章](test-design.md)に従い、単体・結合テストとコード／設定／ログの確認で以下を扱う。

- 認証なし・無効／期限切れTokenの拒否、検証済みUIDとDBユーザーの対応。
- ID差し替えによる他ユーザーのperson・session・recordへのアクセス拒否、同一ユーザー内の別本人データ混在防止。
- 入力Validation、不正stage遷移、過去のことばの利用条件、保存の整合性。
- XSSへの表示・コード確認、SQL Injectionへのパラメータバインド・入力経路の確認。
- LLM送信内容が処理別の必要情報に限られること、Rate Limitと失敗時の保存状態。
- ログ・Error Response・公開値へACP本文や秘密情報が混入しないこと。

架空データを用い、外部LLMは通常mock／stubして確認する。実在する本人・家族のデータは使用しない。詳細ケースは各実装担当と品質・LLM担当がテスト設計に沿って具体化し、本書で大量に列挙しない。OWASP ZAP等の専用スキャンはMVP必須にしない。

### 10.2 問題発見時の対応

セキュリティ上の問題は、内容の機密性とリポジトリの公開範囲に配慮した適切な方法で共有する。通常の不具合として共有可能な内容は既存のGitHub Issue運用に従い、影響範囲を確認、修正、再テストして対応結果を記録する。秘密情報・Token・ACP本文・実在する本人情報はIssue本文、添付、ログの貼り付け等へ含めず、架空データによる再現手順と必要なメタ情報を用いる。

Secret漏えいが疑われる場合は、影響確認に加えて必要に応じて該当Secretを無効化・再発行する。専用CSIRT、企業向けの通報・公表フロー、独立した監査システムは新設しない。

監視対象の候補はログ設計に従う。ログ保存期間・監視基盤・通知先は未確定であり、自動通知・公表の具体的なルールや担当者を本書で割り当てない。

## 11. 未確定事項

| 項目                             | 現時点の扱い                                                                                   |
| -------------------------------- | ---------------------------------------------------------------------------------------------- |
| 本番デプロイ先・インフラ固有設定 | デプロイ先確定後にTLSバージョン・暗号スイート・Security Header等を確認。基盤を推測で採用しない |
| CORSの具体的な許可Origin         | 実際のFrontend配置・開発／本番構成に合わせて設定。具体値は未確定                               |
| 本番Secret管理方式               | 環境変数管理の基本方針を維持し、基盤固有の管理サービス・設定は本番環境確定後に確認             |
| Stripe環境設定・実接続確認 | 認証・認可、署名検証、照合・復旧は8.3節・API17.2の採用済み契約に従う。環境固有値の設定・実接続確認は#86で行う |
| ログ収集・保存期間・監視／通知   | ログ設計9〜11章に従い、基盤・運用方針確定後に設定                                              |

既存設計にあるセキュリティ方針を整理したものであり、MVP範囲を広げる新しいセキュリティ要件は追加していない。
