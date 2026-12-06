# ディレクトリ構成・責務・配置ルール

## 1. 目的と資料の役割

ACP支援アプリMVPを複数メンバー・Agentで並行実装するときに、配置先と責務の境界を揃える。同じ認証・通信・保存処理が別々の場所に増えることを防ぎ、BootCampの限られた開発期間でも既存実装を利用して進められる構成とする。

本書をFrontend／Backendのディレクトリ構成・配置・責務の正本（Single Source of Truth）とする。READMEは起動・実行手順と現在の実装への入口、AGENTS.mdはAgent向けの短い配置規則を持ち、詳細tree・判断理由は本書へ集約する。

API・DB・画面の仕様は各設計書を正本とし、本書では変更しない。以下の将来構成は配置先の方針であり、機能の実装済み・導入済みを意味しない。

## 2. 確認基準と基本方針

### 2.1 確認した実装

2026-09-26 15:16（JST）に、PR #75・#80のマージ後のdevelopをGitHub上で再確認し、以下のcommitの実装を確認した。

| 対象                                                                    | 確認結果                                   |
| ----------------------------------------------------------------------- | ------------------------------------------ |
| 確認対象のdevelop                                                       | `dedaf55cd14cc220e778fce15a785e7c02f09df6` |
| 作業ブランチ                                                            | `docs/directory-structure-policy`          |
| 元チームリポジトリのPR #75 | 2026-09-26に当時の開発ブランチへマージ済み |
| 元チームリポジトリのPR #80 | 2026-09-26に当時の開発ブランチへマージ済み |
| PR #80の確認head（マージ時）                                            | `0ad70d9f42df866988aa5f9c44dbf24caf383d99` |

上記developを作業ブランチへ取り込み、DB基盤と実装ロードマップを含む既存構成を確認した。PR #80の確認headはIssue #81の確認履歴として残す。以降の実装では、着手時のdevelopと作業ブランチ上の実装を再確認する。この表は確認時点の記録であり、将来の最新状態を示すものではない。

本書と参照文書の整備によるdevelopとの差分は文書のみとし、既存実装の配置・責務と、今後の機能実装で追加する配置先を区別する。

| 領域     | developに存在するもの                                                                                         | 未実装のもの                                                                                                      |
| -------- | ------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Frontend | App Routerの初期page・layout・CSS、Vitestの確認用テスト                                                       | 業務画面、共通UI、API client、Firebase認証、アプリ固有型                                                          |
| Backend  | FastAPI初期化・CORS・`/health`、`app/db/`、Alembic・初回Migration、health・DB制約テスト、DB／Redis疎通scripts | 業務API、API／LLM Schema、Service、Session依存注入、Firebase・OpenRouter・Redisレート制限・Stripe・共通アプリログ |

### 2.2 配置の原則

- 配置先は先に決めるが、空ディレクトリは先に作らない。各ディレクトリは中身を実装するIssueで初めて追加する。
- 既存構造・命名を優先する。一般的なベストプラクティスだけを理由に既存ファイルを移動・分割しない。
- 新しいレイヤーは、実際の重複・読みにくさ等の保守上の問題が生じてから検討する。
- 新しいトップレベル構造を追加する前に、既存構造で表現できない理由と影響を確認し、Issue／PRで共有する。
- `.gitkeep` や将来用の空 `__init__.py` で配置予定地を作らない。実装するPython packageに必要なファイルは、その実装Issueで追加する。
- 未実装の共通処理を別名・別配置で作り直さない。担当Issueの成果物・契約を確認し、必要ならmock／stubで並行作業する。

### 2.3 今作るもの・後で作るもの

| 分類 | 意味                                | 対象                                                                   |
| ---- | ----------------------------------- | ---------------------------------------------------------------------- |
| A    | 確認時点のdevelopに存在する         | 初期アプリ、DB基盤・モデル・Alembic、scripts、health・DBテスト、設定等 |
| B    | 今回整備するもの                    | 本書と、既存文書の最小限の参照・要約                                   |
| C    | 中身を実装するIssueで追加する配置先 | API・Service・外部client・feature等                                    |

以下のtreeでは構造判断に必要な部分を示す。既存の依存・設定ファイル等は一部省略する。Cは一括作成リストではなく、例示したファイルも利用が始まるまで作成しない。コード用ディレクトリにBはない。

## 3. Backend

### 3.1 配置先

```text
backend/                                      [A]
├── app/                                      [A]
│   ├── main.py                               [A]
│   ├── db/                                   [A]
│   │   ├── __init__.py                        [A]
│   │   ├── base.py                            [A]
│   │   ├── session.py                         [A]
│   │   └── models.py                          [A]
│   ├── api/                                  [C]
│   │   ├── router.py                         [A：#54で追加]
│   │   ├── deps.py                           [A：#54で追加]
│   │   ├── error_handlers.py                 [A：#42で追加]
│   │   ├── middleware.py                     [A：#42で追加]
│   │   ├── me.py                             [A：#54で追加]
│   │   ├── persons.py                        [A：#56で追加]
│   │   ├── acp_masters.py                    [A：#57で追加]
│   │   ├── past_words.py                     [A：#57で追加]
│   │   ├── conversation_sessions.py          [A：#59で追加]
│   │   ├── conversation_records.py           [A：#60で追加]
│   │   ├── conversation_completion.py        [A：#65で追加]
│   │   ├── conversation_organization.py      [A：#64で追加]
│   │   ├── payments.py                       [A：#86で追加]
│   │   └── <責務別endpoint>.py               [C]
│   ├── schemas/                              [A：#54で追加]
│   │   ├── users.py                          [A：#54で追加]
│   │   ├── persons.py                        [A：#56で追加]
│   │   ├── acp_masters.py                    [A：#57で追加]
│   │   ├── past_words.py                     [A：#57で追加]
│   │   ├── conversation_sessions.py          [A：#59で追加]
│   │   ├── conversation_records.py           [A：#60で追加]
│   │   ├── conversation_completion.py        [A：#65で追加]
│   │   ├── conversation_organization.py      [A：#64で追加]
│   │   ├── payments.py                       [A：#86で追加]
│   │   └── <リソース別schema>.py             [C]
│   ├── services/                             [A：#54で追加]
│   │   ├── users.py                          [A：#54で追加]
│   │   ├── authorization.py                  [A：#54で追加]
│   │   ├── persons.py                        [A：#56で追加]
│   │   ├── acp_masters.py                    [A：#57で追加]
│   │   ├── past_words.py                     [A：#57で追加]
│   │   ├── conversation_sessions.py          [A：#59で追加]
│   │   ├── conversation_records.py           [A：#60で追加]
│   │   ├── conversation_completion.py        [A：#65で追加]
│   │   ├── conversation_organization.py      [A：#64で追加]
│   │   ├── payments.py                       [A：#86で追加]
│   │   ├── <責務別service>.py                [C]
│   │   └── ai/                               [C：4章参照]
│   ├── clients/                              [A：#54で追加]
│   │   ├── firebase.py                       [A：#54で追加]
│   │   ├── openrouter.py                     [C]
│   │   ├── redis.py                          [C]
│   │   └── stripe.py                         [A：#86で追加]
│   └── core/                                 [C]
│       ├── config.py                         [A：#42で追加]
│       ├── logging.py                        [A：#42で追加]
│       └── exceptions.py                     [A：#42で追加]
├── alembic.ini                               [A]
├── alembic/                                  [A]
│   ├── README                                [A]
│   ├── env.py                                [A]
│   ├── script.py.mako                        [A]
│   └── versions/                             [A]
│       ├── 3b01505f28b2_create_initial_acp_tables.py [A]
│       └── 6f7a9c2d4e10_add_payment_plan_tables.py [A：#86で追加]
├── scripts/                                  [A]
│   ├── __init__.py                           [A]
│   ├── check_db.py                           [A]
│   ├── check_redis.py                        [A]
│   ├── reconcile_payment.py                  [A：#86で追加]
│   ├── run_isolated_tests.sh                 [A：#61で追加・#86で更新]
│   └── seed.py                               [A：#53で追加]
└── tests/                                    [A]
    ├── conftest.py                           [A：#53で追加]
    ├── test_health.py                        [A]
    ├── test_db_models.py                     [A]
    ├── test_seed.py                          [A：#53で追加]
    ├── test_firebase_client.py               [A：#54で追加]
    ├── test_me.py                            [A：#54で追加]
    ├── test_users_service.py                 [A：#54で追加]
    ├── test_authorization.py                 [A：#54で追加]
    ├── test_config.py                        [A：#42で追加]
    ├── test_cors.py                          [A：#42で追加]
    ├── test_error_fallback.py                [A：#42で追加]
    ├── test_error_handlers.py                [A：#42で追加]
    ├── test_logging.py                       [A：#42で追加]
    ├── test_request_id.py                    [A：#42で追加]
    ├── test_persons_service.py               [A：#56で追加]
    ├── test_persons_api.py                   [A：#56で追加]
    ├── test_conversation_sessions_api.py     [A：#59で追加]
    ├── test_conversation_sessions_service.py [A：#59で追加]
    ├── test_acp_masters_api.py               [A：#57で追加]
    ├── test_past_words_api.py                [A：#57で追加]
    ├── test_conversation_records_api.py      [A：#60で追加]
    ├── test_conversation_records_service.py  [A：#60で追加]
    ├── test_conversation_completion_api.py   [A：#65で追加]
    ├── test_conversation_completion_service.py [A：#65で追加]
    ├── test_ai_organization.py               [A：#64で追加]
    ├── test_conversation_organization.py     [A：#64で追加]
    ├── test_payment_models.py                [A：#86で追加]
    ├── test_payments_service.py              [A：#86で追加]
    ├── test_payments_api.py                  [A：#86で追加]
    ├── test_reconcile_payment_script.py      [A：#86で追加]
    ├── test_stripe_client.py                 [A：#86で追加]
    └── test_<対象>.py                        [C]
```

### 3.2 責務と境界

| 配置            | 担当する責務                                                          | 置かないもの・境界                                                     |
| --------------- | --------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `app/main.py`   | FastAPI生成、router・middleware等の登録                               | 業務処理を集めない。既存healthは移動必須ではない                       |
| `app/db/`       | SQLAlchemy ORM Model、Base、Engine、Session factory                   | API Schema、Firebase、Redis、AI Promptは置かない                       |
| `app/api/`      | FastAPI endpoint、HTTP依存・Dependency、HTTPエラー変換、middleware    | 業務判断・直接的なSQL・業務上のcommitを置かない                        |
| `app/schemas/`  | API Request／Response用Pydantic Schemaと形式検証                      | ORM Model、LLM専用Schemaと分ける。DB存在・所有者・stageの確認はService |
| `app/services/` | 業務条件、DB操作、認可・状態遷移、transaction、外部サービスを呼ぶ順序 | FastAPIの`Depends`・Request・HTTP Response等を持たせない               |
| `app/clients/`  | 外部SDK・HTTP・Redis等の通信境界                                      | 本人・sessionの条件や保存順序等の業務判断を置かない                    |
| `app/core/`     | config、logging、共通例外                                             | 何でも置くutilsにしない。外部接続と業務処理は別の配置先を使う          |
| `alembic/`      | DBスキーマ変更の実行環境・履歴                                        | アプリ起動処理と混在させない                                           |
| `scripts/`      | 疎通確認・初期データ投入等の手動実行の入口                            | 接続基盤や業務処理を複製しない                                         |
| `tests/`        | 自動テストと必要なfixture                                             | 実サービスを呼ぶ品質評価とは区別する                                   |

Backendは浅いレイヤー構成とし、業務APIの `/api/v1` はrouter登録時に付与する。MVPで複数バージョンを並行運用しないため、配置だけを理由に `api/v1/endpoints/` 等の深い階層を設けない。小さなServiceは関数から始め、class・interfaceを一律に作らない。

### 3.3 `app/db/`の構成を維持する

既存の[`app/db/`](../../backend/app/db/)を今後の基準とする。

- `base.py`：共通の `DeclarativeBase`。`models.py`：7テーブルの定義とCHECK・UNIQUE・FK・INDEX。`session.py`：同期Engineと `SessionLocal` factory。
- `models.py` は7モデル・181行で、現時点では分割しない。`app/models/` を別に設けない。将来、実際の変更競合や見通しの悪化で分割が必要になった場合も `app/db/models/` 内で完結させる。
- モデル分割時も共通Baseを維持し、Alembicから全モデルが読み込まれて `Base.metadata` に登録される関係を保つ。構成整理を理由にMigration履歴を書き換えない。
- `scripts/check_db.py` は共通Engineを再利用する。Alembicは同じ接続先・metadataを参照しつつMigration用Engineを生成しており、無理に `SessionLocal` へ統一しない。
- 現在のDB基盤は同期SQLAlchemyとpsycopg 3を使用し、EngineとSession factoryを提供する。API Dependency(`api/deps.py`)は#54で追加済みであり、業務transactionは各業務API実装Issue(#59等)で、Serviceがcommit境界を決める形で追加する。本構成の採用に伴う非同期化は行わない。
- 初回MigrationはDDLであり、固定マスタのデータ投入とは別。固定マスタ・架空データの投入は `scripts/seed.py`（#53）で扱う。専用テストDB等は #61 で扱う（本書の対象外）。

### 3.4 Sessionとtransaction

基本の依存方向は `API → Service → SQLAlchemy` とする。

- `api/deps.py` が `db/session.py` のfactoryを利用し、リクエスト単位のSession生成・close等のライフサイクルを管理する。共有するのはfactoryであり、生きたSessionを全リクエストで共有しない。
- ServiceはSessionを引数で受け取り、業務上のcommit／rollback境界を決める。APIとServiceの双方がcommitしたり、Dependency終了時に一律commitしたりしない。
- 複数Service・補助関数を組み合わせる場合は、一連の処理を統括するServiceがtransactionを所有し、内側の処理で勝手にcommitしない。
- 正式保存は正式会話記録・ACP記録の作成とsession削除を同一transactionで扱う。会話整理は原文を先に保存し、LLM失敗でも原文を残す。詳細は[API設計](../design/api-design.md)・[DB設計](../design/database-design.md)の既存仕様に従う。

### 3.5 Repository層は現時点では追加しない

確認時点の業務API実装は0件、API設計上のACPコアAPIは20件。単純な取得・更新に加え正式保存等の複数テーブル操作があるが、重要なのは認可・状態遷移・実行順序・transactionである。まずServiceが注入されたSessionを使ってSQLAlchemyを操作する。

Sessionの差替えでテストでき、制約・rollbackは設計どおり実PostgreSQLで検証する。テスト容易性だけを理由にRepositoryを追加しない。複雑なSQLが複数Serviceで重複する、DB処理でServiceが読みにくくなる等の実際の保守上の問題が確認された段階で、必要な範囲に限定して検討する。汎用CRUD Repositoryや全テーブル分のRepositoryは先に作らない。

### 3.6 並行実装の分担

`api/` と `services/` の中は、既存API契約の責務に対応するファイル名で分ける。以下は追加時の例であり、1endpointにつき全層のファイルを機械的に作成するルールではない。

| 責務                           | モジュール名の例                  | 対応Issue |
| ------------------------------ | --------------------------------- | --------- |
| 利用者取得・同期               | `users.py`（endpointは `me.py`）  | #54       |
| 本人管理                       | `persons.py`                      | #56       |
| テーマ・項目・過去のことば取得 | `acp_masters.py`／`past_words.py` | #57       |
| 途中会話の取得・更新・破棄     | `conversation_sessions.py`        | #59       |
| 提案・session作成              | `conversation_proposal.py`        | #63       |
| 原文保存・AI整理               | `conversation_organization.py`    | #64       |
| 正式保存                       | `conversation_completion.py`      | #65       |
| 記録取得・取消                 | `conversation_records.py`         | #60       |

1つの巨大なsessionファイルへ全員が処理を追加することを避け、共通の所有者確認等は再利用する。共通Schemaやrouter登録を変更する際は既存定義を確認し、ファイル分割のためにURL・Request／Responseを変更しない。

## 4. AI・認証・外部サービス・共通基盤

### 4.1 AIの3つの責務

以下はすべてCであり、今回作成しない。

```text
app/
├── clients/
│   └── openrouter.py
└── services/
    ├── conversation_proposal.py
    ├── conversation_organization.py
    └── ai/
        ├── suggestion.py
        ├── organization.py
        ├── schemas.py
        └── prompts/
            ├── suggestion.md
            └── organization.md
```

| 配置                                    | 責務                                                                                        |
| --------------------------------------- | ------------------------------------------------------------------------------------------- |
| `clients/openrouter.py`                 | OpenRouter認証・HTTP通信・timeout・provider error等の技術的処理。PromptやDB状態を判断しない |
| `services/ai/suggestion.py`             | 提案用の入力・Prompt組立、LLM実行の利用、出力全体の検証                                     |
| `services/ai/organization.py`           | 整理用の入力・Prompt組立、LLM実行の利用、出力全体の検証                                     |
| `services/ai/schemas.py`                | LLM専用Structured OutputのPydantic Schema。API Schema・ORMとは分離                          |
| `services/ai/prompts/`                  | 本体で採用したPrompt。PoC資料をそのまま実行時の参照元にはしない                             |
| `services/conversation_proposal.py`     | 認可・DB状態・入力条件・レート制限・AI実行・成功後のsession保存                             |
| `services/conversation_organization.py` | 認可・DB状態・原文保存・レート制限・AI実行・draft変換・保存・stage更新                      |

依存の流れは `endpoint → 業務Service → AI固有処理 → OpenRouter client`。AI固有処理はDB保存・HTTP応答を担当せず、業務Serviceはprovider通信の詳細を持たない。

API設計12〜14章の入力・出力・再試行方針を維持する。整理AIへ `trigger`・過去のことばは渡さない。不正出力を切り詰めたり部分採用したりせず、LLM専用Schemaで検証する。`draft_id`・`include_in_record` 等のアプリ用候補への変換は業務Serviceが担当し、API向けの候補Schemaは `app/schemas/` に置く。OpenRouter clientの自動再試行は既存の自動再試行を行わない方針と一致させる。

AI共通処理は実際に重複するものだけを抽出する。先に `common.py`・汎用AIパイプライン・provider切替層を作らない。PoCの評価資料は `docs/poc/` に残し、採用品・仕様は現行設計へ反映してから本体へ組み込む。

### 4.2 Firebase Auth

- `clients/firebase.py`：Firebase SDKの初期化・ID Token検証の境界。
- `api/deps.py`：HTTPのBearer Token取得、検証処理の呼出、endpointへの依存の受け渡し。
- Service：DBユーザーの読取・冪等な同期、本人・session・recordの所有者確認。共通の認可処理は `services/authorization.py` 等へ置く。

`POST /me/sync` はDBユーザー作成前にも呼ぶため、Token検証と「既存DBユーザー必須」の依存を区別する。Firebase通信・DB同期・認可のすべてを `core/auth.py` 等に集約しない。

### 4.3 Redis

接続と必要なRedis操作は `clients/redis.py`、レート制限の業務ルールは `services/rate_limit.py` に置く。判定を呼ぶタイミングは業務Serviceが管理する。

API設計12.3節どおり、認証・認可・業務Validation後、LLM直前に判定し、整理時は最新原文の保存を先に行う。全APIにかかるmiddlewareへ一律に制限を置かない。Redis障害時の扱い等、既存設計・Issueで未確定の事項は本書では決めず、#58等の実装時に確認する。

### 4.4 Stripe

StripeはMVP必須であり、#43で確定した決済仕様に従って#86でBackendを追加した。`clients/stripe.py` がSDK・通信境界、`services/payments.py` が購入・照合・利用資格の業務処理、`api/payments.py`・`schemas/payments.py` が5 APIのHTTP入出力を担当する。決済3テーブルは`db/models.py`と追加migrationで管理する。既存本人・会話APIへの利用制限接続は#88、画面は#87の責務とし、Payment Serviceへ混在させない。

### 4.5 config・logging・共通例外

環境変数の読取・検証は `core/config.py`、ログ初期化は `core/logging.py`、層をまたいで扱う共通例外は `core/exceptions.py` を追加先とする。HTTPエラーへの変換とrequest_id用middlewareは `api/` に置く。Alembicのログ設定だけでアプリのログ基盤が完成したとは扱わない。

`db/session.py` は直接 `DATABASE_URL` を参照している。共通設定を実装するIssueで読取を集約する場合もEngine・factoryは `db/` に残し、今回の文書整備ではコードを変更しない。機能ごとにEngineや設定取得を複製しない。実値入り環境ファイルは扱わず、変数名・受渡し方法は `.env.example`・各READMEで管理する。

## 5. Frontend

### 5.1 配置先

```text
frontend/                                    [A]
├── public/                                  [A]
└── src/                                     [A]
    ├── app/                                 [A]
    │   ├── page.tsx                         [A]
    │   ├── layout.tsx                       [A]
    │   ├── globals.css                      [A]
    │   ├── favicon.ico                      [A]
    │   ├── providers.tsx                    [A：#55で追加]
    │   ├── about/page.tsx                   [A：#66で追加]
    │   ├── persons/page.tsx                 [A：#62で追加。ログイン後の入口]
    │   ├── persons/select/page.tsx          [A：#62で追加]
    │   ├── persons/new/page.tsx             [A：#62で追加]
    │   ├── persons/edit/page.tsx            [A：#62で追加]
    │   ├── home/page.tsx                    [A：#62で追加]
    │   ├── plan/page.tsx                    [A：#87で追加。プラン画面(UI-021)]
    │   ├── records/page.tsx                 [A：#68で追加。記録一覧(UI-016)]
    │   ├── records/[recordId]/page.tsx      [A：#68で追加。記録詳細・取消(UI-017)]
    │   ├── conversation/review/page.tsx     [A：#71で追加。UI-013]
    │   └── <画面のroute>/page.tsx           [C]
    ├── components/                          [C]
    │   ├── ui/                              [C]
    │   └── layout/                          [C]
    ├── features/                            [C]
    │   ├── persons/                         [A：#62で追加]
    │   ├── conversation-preparation/        [A：#67で追加]
    │   ├── conversation-session/            [A：#62でapi.tsのみ追加。#72で正式保存(complete)のAPI関数・最終確認(UI-014)・保存完了(UI-015)・画面パス定数を追加]
    │   ├── conversation-records/            [A：#68で追加。api.ts・paths.ts・format.ts・components/]
    │   ├── payments/                        [A：#87で追加。index.ts・api.ts・paths.ts・format.ts・checkout.ts・components/]
    │   ├── conversation-organization/       [A：#71で追加。UI-013の候補確認・修正・draft途中保存(保存処理はsession featureの共通処理を利用)]
    │   └── <feature>/                       [C]
    │       ├── api.ts                       [C]
    │       ├── types.ts                     [C：UI固有型が必要なとき]
    │       ├── components/                  [C]
    │       └── hooks/                       [C]
    ├── lib/                                 [C]
    │   ├── api-client.ts                    [C]
    │   └── firebase.ts                      [A：#55で追加]
    ├── types/                               [C]
    │   └── api/                             [C]
    │       ├── acp-masters.ts               [A：#67で追加]
    │       ├── past-words.ts                [A：#67で追加]
    │       ├── persons.ts                   [A：#62で追加]
    │       ├── conversation-sessions.ts     [A：#62で追加]
    │       ├── conversation-records.ts      [A：#68で追加]
    │       └── payments.ts                  [A：#87で追加]
    ├── hooks/                               [C：機能に依存しないHookのみ]
    └── example.test.ts                      [A]
```

featureの単位は画面番号ではなく、`auth`、`persons`、`conversation-preparation`、`conversation-proposal`、`conversation-session`、`conversation-organization`、`conversation-records`、`payments` 等の責務を基準とする。各featureの下位ディレクトリも中身が必要になった時点で追加し、雛形を一括生成しない。

### 5.2 5つの配置ルール

| 判断                                       | 配置先                    |
| ------------------------------------------ | ------------------------- |
| URL・route・layoutの都合で存在するコード   | `src/app/`                |
| 特定機能の知識を必要とするコード           | `src/features/<feature>/` |
| 機能に依存しない共通表示部品               | `src/components/`         |
| HTTP通信・Firebase初期化等の技術的共通処理 | `src/lib/`                |
| 複数箇所で利用するAPI契約型                | `src/types/api/`          |

UI固有の型はfeature内に置く。APIのJSON項目・Enum・nullable等は契約を維持し、同じResponse型をfeatureごとに定義し直さない。API型の自動生成は本方針の前提にしない。

### 5.3 components・features・hooksの境界

| 例                                        | 配置                                  |
| ----------------------------------------- | ------------------------------------- |
| 汎用Button・Input・Card・Dialog           | `components/ui/`                      |
| 機能に依存しないページの表示枠            | `components/layout/`                  |
| 会話整理専用カード・候補編集              | `features/conversation-organization/` |
| 会話session用autosave・保存状態・再開制御 | `features/conversation-session/`      |
| 機能に依存しない汎用Hook                  | 必要になった場合だけ `src/hooks/`     |

「再利用できそう」という理由だけで機能固有コードをcomponentsへ移さない。複数画面から使っても会話sessionの知識が必要ならsession featureに残す。候補編集側はsession featureの共通保存処理を利用し、autosaveを複製しない。

routeはfeatureの画面・処理を組み立てる。共通UI・libはfeatureをimportしない。feature間で共有する場合は提供元の責務を明確にし、循環参照を作らない。Drawerの表示部品と、本人切替・ログアウト等の機能操作も分ける。

### 5.4 lib・API client・Firebaseの境界

`lib/api-client.ts` はAPI Base URL、Token付与、JSON処理、共通エラー形式・応答Headerの取扱いを担当する。endpoint別のRequest組立・呼出は `features/<feature>/api.ts`、業務状態・表示・再開・再試行の判断はfeatureへ置く。本人・会話・記録の業務判断をlibへ集めない。Backendの認可・ValidationはFrontendの処理で代替しない。

API clientはTokenを引数等で受け取り、認証featureに依存せず利用・テストできる形にする。Firebase SDK初期化は `lib/firebase.ts`、認証状態・ログイン・ログアウト等は `features/auth/`、必要なProviderの組立は `app/providers.tsx` とする（#55で追加）。VitestはFrontendの `vitest.config.mts` で `@/*` を `src/` へ解決する。会話開始前の選択（`features/conversation-preparation/`、#67）は、Tokenを `features/auth/` の `useAuth().getIdToken()` から呼び出し直前に取得し、`api.ts` の各関数へ引数で渡す。選択内容は同featureのContextで保持し、DB・永続ストレージへは保存しない。

選択中の本人（`selected_person_id`）の保持と、前回選択した本人（`last_selected_person_id`、localStorage）の読み書きは `features/persons/` に置き、Providerは `app/providers.tsx` で組み立てる（#62で追加）。他のfeatureは `useSelectedPerson()` でIDを読む。本人ホームが使う途中会話の取得（`fetchConversationSession`）は、提供元の `features/conversation-session/api.ts` に置く（#62で追加）。再開制御・autosave等は、#70で同じfeatureへ追加する。autosaveの共通処理（`features/conversation-session/hooks/useSessionAutosave.ts`：保存の直列化・1000ms後の自動保存・404／409での停止・離脱時の警告）は#71で切り出し、振り返り原文（`useReflectionAutosave`）と整理候補（`features/conversation-organization/hooks/useDraftAutosave`）の両方がこれを利用する。

本人プロフィールの登録（`/persons/new`）と編集（`/persons/edit`）は、同じ入力フォーム（`features/persons/components/PersonProfileForm.tsx`）を共用する（画面設計6.4、#62で追加）。編集の入口であるメニュー（UI-019）は、遷移先（`/persons/edit`・`/persons/select`）に接続する形で、#66が実装する。

## 6. テスト・scripts

- Backendは既存の `backend/tests/` を維持し、当面は `test_<対象>.py` をフラットに置く。共通fixture（`db_session`）は `conftest.py` に置く。
- `tests/test_db_models.py`・`tests/test_seed.py`・`tests/test_me.py`・`tests/test_users_service.py`・`tests/test_authorization.py` は実DB（`DATABASE_URL`）へ接続するテストを含み、専用テストDBは未整備。rollbackによる後処理と接続先の分離は別である。配置だけで単体／結合テストや分離済み環境と判断しない。Firebaseへは接続せず、Token検証をテスト内で差し替える。#54時点のBackendテストは全199件。
- Frontendは対象コードの近くへ `*.test.ts`／`*.test.tsx` を置く。例：feature内の `hooks/useAutosave.ts` と `hooks/useAutosave.test.ts`。`example.test.ts` は確認用で、実テスト追加時に必要に応じて置換・削除する。
- `tests/unit/`・`integration/`・`api/`・`services/` 等の階層を先に作らない。規模が増えて探索・実行区分に実際の問題が出た場合に検討する。E2E自動テスト用ディレクトリも現MVPでは作らない。
- DB制約・rollbackはテスト用PostgreSQL、外部Firebase・LLM等は通常mock／stubとする。実LLMの文章品質確認と通常自動テストを分ける。詳細は[テスト設計](../design/test-design.md)に従う。
- `scripts/` は手動実行の入口とし、DB疎通・seed等で共通接続を再利用する。固定マスタ投入・fixture・Migrationの役割を混同しない。`scripts/seed.py` は、データ定義と実行の入口を1ファイルにまとめている（#53）。`scripts/reconcile_payment.py` は、`review_required`の内部購入IDを指定し、通常と同じ照合Serviceを明示的に呼ぶ開発者向け入口である（#86）。管理APIや状態を直接書き換える処理は持たない。規模が増えて見通しが悪くなった場合に分割を検討する。

## 7. 既存ファイルへの影響と後続作業

| 対象                                              | 今回の扱い                                      | 必要になった時点の対応                                                     |
| ------------------------------------------------- | ----------------------------------------------- | -------------------------------------------------------------------------- |
| `app/db/base.py`・`session.py`・`models.py`       | 移動・分割・変更なし                            | API依存や共通設定は対応Issueで接続。モデル分割は実際の必要性を確認して判断 |
| Alembic・初回Migration                            | 配置・履歴を維持                                | DB仕様変更時に通常のMigrationを追加                                        |
| `scripts/check_db.py`・`check_redis.py`           | 配置を維持                                      | 機能実装に伴う接続設定等の調整は後続Issue                                  |
| `tests/test_health.py`・`tests/test_db_models.py` | 配置を維持（`db_session`は`conftest.py`へ移動） | 専用環境は #61、各機能テストは各実装Issue                                  |
| Frontend初期page・layout・確認用テスト            | 移動・変更なし                                  | 各画面・共通UIの実装Issueで利用・置換                                      |
| API・Service・Schema・外部client・features等      | 空ディレクトリも作らない                        | 中身を実装するIssueでCの配置先へ追加                                       |

本方針だけを理由に今移動すべき既存ファイルはない。Repository導入、非同期SQLAlchemy化、DB・API・画面の仕様変更は構成文書整備に含めない。Issueの担当・期限・依存関係やroadmapも本書では変更しない。

## 8. 関連資料

- [現行資料一覧](../../README.md)：PRD・要件・画面・API・DB・セキュリティ・ログ等の正本への入口。
- [開発環境構築方針](development-environment.md)：初期構築範囲、環境変数、起動・接続の方針。
- [技術選定](tech-stack.md)：ORM／API／LLM Schemaの分離、採用技術の根拠。
- 元チームリポジトリのIssue #81：本方針の文書整備範囲とレビュー。
- 開発当時の担当・依存関係・進捗は元の非公開チームリポジトリで管理した。公開版には進行管理資料を含めない。
