# Backend

ACP支援アプリMVPのバックエンドを配置するディレクトリです。API、認証・認可、Validation、DB操作、LLM・決済連携、ログを担当します。

初期環境構築が完了し、以下の技術で開発を開始できる状態です。バージョン等の詳細は[技術選定](../docs/development/tech-stack.md)・[技術構成](../docs/design/system-architecture.md)を参照してください。

## 技術スタック

| 種別                     | 設計上の採用技術                                  |
| ------------------------ | ------------------------------------------------- |
| 言語                     | Python 3.13.x                                     |
| フレームワーク・サーバー | FastAPI 0.141.x／Uvicorn                          |
| 依存管理                 | pip＋requirements.txt                             |
| Schema／Validation       | Pydantic 2.x                                      |
| ORM                      | SQLAlchemy 2.x                                    |
| Migration                | Alembic                                           |
| DB                       | PostgreSQL 18.6                                   |
| Rate Limit               | Redis 7.2.x（LLM APIの過剰利用抑制）              |
| 認証                     | Firebase Authentication／firebase-admin           |
| LLM                      | OpenRouter API（採用モデルはPoC結果をもとに決定） |
| 決済                     | Stripe Checkout／Webhook（MVP MUST、API 17.2）   |
| 単体・API・結合テスト    | pytest                                            |
| Lint／Format             | Ruff                                              |
| ログ                     | Python標準logging(HTTPアクセスログもアプリ側で出力) |

詳細は[技術選定](../docs/development/tech-stack.md)・[技術構成](../docs/design/system-architecture.md)に従います。**mypyは現行資料での採用記載・設定とも確認できないため、採用済みの型チェックツールとして扱いません。** 型注釈の基本原則は後述し、型チェックツールの採否・設定・コマンドは別途確認します。

## 前提

- Backend・PostgreSQL・RedisはDocker／Docker Composeで管理し、Backendはコンテナ内で起動する方針です。ホストへのPython導入は必須としません。
- Pythonのパッチバージョン・使用イメージは初期構築で動作確認して固定します。WindowsはDocker DesktopのWSL2エンジンを利用する方針です。
- SQLAlchemyは同期方式(PostgreSQLドライバーは`psycopg` 3)を採用しています(Issue #50で確定)。非同期方式へ変更すると呼び出し側に影響するため、変更する場合はチームで確認します。

## セットアップ

### イメージのビルド

```bash
docker build -t acp-backend backend
```

リポジトリのルートから実行する場合は上記の通り`backend`を指定します。`backend`フォルダの中で実行する場合は、最後を`.`にしてください。

### 動作確認済みのバージョン

| 項目           | 値                    |
| -------------- | --------------------- |
| ベースイメージ | `python:3.13.15-slim` |
| Python         | 3.13.15               |
| FastAPI        | 0.141.1               |
| Pydantic       | 2.13.5                |
| SQLAlchemy     | 2.0.54                |
| Alembic        | 1.20.0                |
| psycopg        | 3.3.6                 |
| redis          | 8.1.0                 |
| firebase-admin | 7.7.0                 |
| stripe         | 16.0.0                |
| Uvicorn        | 0.53.0                |
| Ruff           | 0.16.8                |
| pytest         | 9.1.1                 |

### 環境変数

見本は `backend/.env.example` です。実値(Git管理対象外)の置き場所は、起動方法によって異なります。Docker Composeで起動する場合は、リポジトリ直下の`.env`またはシェルの環境変数で渡します(**Composeは`backend/.env`を読み込みません**。詳しくは「環境変数の受け渡し」)。`docker run`で単体起動する場合だけ`backend/.env`を使います。`.env.example`には`DATABASE_URL`・`REDIS_URL`・`APP_ENV`・`FIREBASE_SERVICE_ACCOUNT_JSON`・任意の`LOG_LEVEL`・`CORS_ALLOW_ORIGINS`、OpenRouter・Stripeの設定項目を記載しています。Secretの実値はコミット・ログ・Issue・PRへ含めません。

| 変数 | 用途 | 未設定時 |
| ---- | ---- | -------- |
| `DATABASE_URL` | DBモデル(`app/db/session.py`)・Alembic・`scripts/check_db.py`が使用 | エラー(Docker Composeでは`docker-compose.yml`側で設定) |
| `REDIS_URL` | LLM共通レート制限(`app/clients/redis.py`・`app/services/rate_limit.py`)・`scripts/check_redis.py`が使用 | `RateLimitConfigError`(呼び出し時。起動時ではない) |
| `APP_ENV` | 実行環境。`development`のときだけ開発用の動作(DEBUGログ、Swagger UI、`scripts/seed.py`の`demo`・`all`・`reset-demo`の実行)になる | **本番扱い**(INFOログ、Swagger UI無効、`scripts/seed.py`の`demo`・`all`・`reset-demo`は拒否)。`development`以外の値(`production`・`staging`等)も本番扱い |
| `LOG_LEVEL` | ログレベル(`DEBUG`／`INFO`／`WARNING`／`ERROR`／`CRITICAL`)。アプリのログ(`app.*`)に適用 | `development`は`DEBUG`、それ以外は`INFO`。`development`以外で`DEBUG`を指定しても`INFO`で動作 |
| `CORS_ALLOW_ORIGINS` | CORSで許可するFrontendのOrigin(カンマ区切り。例：`https://app.example.com,http://localhost:3000`) | `http://localhost:3000`のみ。`*`・スキームなし・パス付きの値は起動時にエラー |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | Firebase ID Tokenの検証に使うサービスアカウント鍵(JSONを1行にした文字列)。**秘密情報** | 起動はできるが、認証が必要なAPI(`/api/v1/me`等)は500／`INTERNAL_SERVER_ERROR`を返す |
| `OPENROUTER_API_KEY` | OpenRouter(会話提案AI・会話整理AIの共通クライアント`app/clients/openrouter.py`)への接続に使う秘密情報。**秘密情報。コミット・チャットへの貼り付け禁止** | `LLMConfigError`(呼び出し時。起動時ではない) |
| `OPENROUTER_MODEL` | 使用するモデル名(例：`openai/gpt-5-nano`) | `LLMConfigError`(呼び出し時) |
| `OPENROUTER_TIMEOUT_SECONDS` | 1回の呼び出しあたりのタイムアウト秒数 | 30秒 |
| `STRIPE_SECRET_KEY` | Stripe test modeのSecret Key。**秘密情報** | 決済API呼び出し時に500 |
| `STRIPE_WEBHOOK_SECRET` | snapshot形式Webhookの署名検証Secret。**秘密情報** | Webhook呼び出し時に500 |
| `STRIPE_PRICE_ID` | 500円・JPY・単発購入用のtest Price ID | 購入API呼び出し時に500 |
| `STRIPE_API_VERSION` | Checkout・照会・Webhookで固定するStripe API version | `2026-08-26.dahlia` |
| `STRIPE_SUCCESS_URL` / `STRIPE_CANCEL_URL` | UI-021 `/plan` の環境別絶対URL。両方とも同じ画面を指定 | 購入API呼び出し時に500 |
| `STRIPE_TIMEOUT_SECONDS` | Stripe 1通信あたりのtimeout。SDK自動再試行は無効 | 3秒 |

不正な`LOG_LEVEL`・`CORS_ALLOW_ORIGINS`は、起動時にエラーで停止します(設定ミスを見逃さないため)。`APP_ENV`を設定し忘れても、DEBUGログやSwagger UIが本番で有効になることはありません。`OPENROUTER_*`と`STRIPE_*`は、`/health`等の起動確認では使わないため、未設定でも起動自体は失敗せず、対象機能の呼び出し時に設定不備として扱います。デモ用データのFirebase uidは、任意の環境変数`DEMO_FIREBASE_UID`で指定できます(未設定の場合は仮の値`demo-firebase-uid`を使います)。

### Stripe test modeの設定・接続確認

実装で固定しているSDKは`stripe==16.0.0`、API versionは`2026-08-26.dahlia`です。Webhookはsnapshot形式で、通知先は`POST /api/v1/webhooks/stripe`、対象イベントは`checkout.session.completed`・`payment_intent.succeeded`・`checkout.session.expired`の3種類です。成功・中断の帰還先は環境別の同じ絶対URL（UI-021 `/plan`）を指定します。

1. Stripe test modeに500円・JPY・単発のPriceを作成し、Price IDとtest Secret KeyをGit管理外の環境変数へ設定する。
2. snapshot形式Webhook endpointを上記の通知先・API version・3イベントで設定し、Signing secretをGit管理外の環境変数へ設定する。ローカルではStripe CLI等でHTTPSからlocalhostへ転送する。
3. Stripe側でApple Pay・Google Pay・Linkを無効化する。Checkout作成要求は`mode=payment`、数量1、`payment_method_types=['card']`、`automatic_tax.enabled=false`であり、割引・送料・手動税率を指定しない。
4. 架空利用者に本人1名を登録して購入APIを呼び、テスト用カードでCheckoutを完了する。ブラウザを戻さない場合もWebhookから反映されることを確認する。
5. `GET /api/v1/me/plan`とDBを照合し、総額500円・JPY、`paid_at`が`payment_intent.succeeded.created`、終了が日本時間の翌年同月同日時刻、`selection_epoch`が一度だけ増えることを確認する。通知再送でも期間・epochが変わらないことを確認する。

復旧時は、内部購入ID、Session ID、PaymentIntent ID、イベントID、定型`review_reason`、Stripeの対象環境を照合します。配送失敗やStripe照会の4xx等で`processed_at`がnullのイベントが残った場合は、接続先・Key・対象mode等の設定を修正して元イベントを再送します。成功根拠を確認できない購入は`review_required`のまま維持し、期限を手書きしたり、別の冪等キーで作り直したりしません。調査記録にWebhook本文、Checkout URL、Secret、カード情報、本人情報、ACP本文を残しません。

`review_required`の購入を明示的に再照合する場合は、信頼できるBackend環境で開発者向けCLIを使います。管理APIは追加せず、通常の照合・金額／通貨／metadata検証・重複防止・利用権反映処理を再利用します。Secretは既存の環境変数からだけ読み込み、コマンド引数へ渡しません。

```bash
# DB状態だけを確認する（Stripe通信・状態変更なし）
python -m scripts.reconcile_payment <内部購入ID>

# review_requiredの購入だけをStripeと再照合して、安全に反映できる場合だけ更新する
python -m scripts.reconcile_payment <内部購入ID> --apply
```

まず確認モードで購入ID・状態・`review_reason`を確かめてから`--apply`を実行します。成功根拠が不足する場合や照合結果が一致しない場合は`review_required`を維持し、終了コード1を返します。一度反映済みの購入や`review_required`以外の購入には適用しません。

`expired`・`failed`・`fulfilled`は終了済み状態として扱い、後から成功通知が届いても別の状態へ戻しません。`result=ineligible_status`・`result=payment_intent_mismatch`・`result=webhook_purchase_mismatch`のWARNINGログを確認し、Stripe上の対象、内部購入ID、Session ID、PaymentIntent ID、イベントIDを照合して原因を調査します。終了済み購入をCLIやDBの手修正で復活させず、判断できない場合はIssueへ安全な識別子と確認結果だけを記録します。

実接続の実施結果は、対象commit・環境・API／Webhook version・Priceの金額／通貨・帰還URLのパス・通知到達・DB/API照合結果・未確認事項をIssue #86または後続#73へ記録します。Secret、カード情報、利用者IDの実値は記録しません。

### 起動・停止

```bash
# 起動
docker run -d -p 8000:8000 --name acp-backend acp-backend

# 停止・削除
docker stop acp-backend
docker rm acp-backend
```

起動後、`http://localhost:8000/health` にアクセスし、`{"status":"ok"}` が返ることを確認できます。

## 開発・テスト・チェック

| 操作 | コマンド |
| --- | --- |
| イメージのビルド | `docker build -t acp-backend backend` |
| 起動 | `docker run -d -p 8000:8000 --name acp-backend acp-backend` |
| Lint | `docker run --rm acp-backend ruff check .` |
| Format確認のみ | `docker run --rm acp-backend ruff format --check .` |
| Format(整形) | `docker run --rm -v ${PWD}:/app acp-backend ruff format .`（`backend`フォルダ内で実行） |
| Backend全テスト | リポジトリのルートから`bash backend/scripts/run_isolated_tests.sh`（分離したPostgreSQL・Redisでmigration後に全pytestを実行） |
| 単体テスト(DB不要のみ) | `docker run --rm -e DATABASE_URL=postgresql+psycopg://dummy:dummy@localhost/dummy acp-backend python -m pytest --ignore=tests/test_db_models.py --ignore=tests/test_seed.py --ignore=tests/test_me.py --ignore=tests/test_users_service.py --ignore=tests/test_authorization.py --ignore=tests/test_persons_service.py --ignore=tests/test_persons_api.py --ignore=tests/test_acp_masters_api.py --ignore=tests/test_past_words_api.py --ignore=tests/test_conversation_sessions_service.py --ignore=tests/test_conversation_sessions_api.py --ignore=tests/test_conversation_proposal.py --ignore=tests/test_conversation_organization.py --ignore=tests/test_conversation_records_service.py --ignore=tests/test_conversation_records_api.py --ignore=tests/test_conversation_completion_service.py --ignore=tests/test_conversation_completion_api.py --ignore=tests/test_representative_session_flow.py --ignore=tests/test_payment_models.py --ignore=tests/test_payments_service.py --ignore=tests/test_payments_api.py --ignore=tests/test_reconcile_payment_script.py`（共通API契約・ログ・CORS等のテスト。`DATABASE_URL`はEngine初期化時に読み込まれるだけのダミー値でよく、DB・Redisへは接続しない） |
| Type Check | ツール・設定・実行方法は未確定。mypyコマンドは記載しない |
| Migration | Alembicを使用。詳細は下記「Docker Compose(PostgreSQL / Redis接続)」節の「Alembicマイグレーション」を参照 |

単体テストはpytestのテストコードを作成して実施します。API呼び出し方法は実装時の同期／非同期方式・依存関係に合わせて確定します。DB制約・transaction／rollbackを確認する結合テストでは、開発・本番と分離したテスト用PostgreSQLを使います。通常の外部LLM呼び出しはmock／stubとし、文章品質評価とは分けます。

`run_isolated_tests.sh`は既存の`docker-compose.yml`を、実行ごとに異なるテスト専用project名で起動します。PostgreSQLのnamed volume・Redisコンテナ・ネットワークは開発用projectと共有しません。テストcontainer内の`DATABASE_URL`と`REDIS_URL`は、テストprojectの`db`・`redis`を指します。開発用BackendやDBを起動したままでも、テスト用Backendはホストの8000番ポートを公開せずに実行できます。

scriptはBackend imageをbuildし、依存サービスのhealthcheckを待ってから`alembic upgrade head`と全pytestを実行します。正常終了・失敗のどちらでもテストprojectを`down --volumes --rmi local`で片付け、テスト用volumeとbuildしたBackend imageを削除します。開発用projectで`docker compose exec backend python -m pytest`を実行すると開発用DBへ接続するため、テストには使用しません。`.env.test`は作成しません。Composeの自動`.env`読み込みを避け、Firebase・OpenRouterの設定はテストcontainerへ渡しません。通常の自動テストは外部サービスをmock／stubします。

各テストの`db_session`は外側のtransactionをrollbackします。一方、`tests/test_users_service.py`の同時同期テスト、`tests/test_conversation_sessions_service.py`の行ロック競合テスト、`tests/test_conversation_records_service.py`の同時取消テスト、`tests/test_conversation_completion_service.py`の同時保存・保存失敗テスト、`tests/test_conversation_sessions_api.py::test_patch_reflection_commit_failure_preserves_prior_data`、`tests/test_payments_service.py::test_concurrent_free_person_selection_keeps_first_choice`、`tests/test_payments_service.py::test_concurrent_purchase_requests_create_only_one_purchase`、`tests/test_payments_service.py::test_concurrent_manual_creation_retry_uses_same_purchase_and_key`は実際にcommitするため、対象行を`finally`で削除します。それでも全pytestは必ず分離したテスト環境で実行します。テストprojectのvolume削除は、commit済みデータが残った場合の後処理にもなります。CI側は#49のworkflowでPostgreSQL service・migration後に同じpytestコマンドを実行します。ただしCIにはRedis serviceがなく、現在のRedis通信はテスト側でmockしています。

主要導線の大枠テストは品質・LLM担当を中心に手動シナリオを具体化し、実装後に実施します。E2E自動テストはMVP対象外、カバレッジ数値目標も設定しません。詳細は[テスト設計](../docs/design/test-design.md)を参照してください。

GitHub Actionsでは、`main`へのPull Request・push時に`backend/**`または`.github/workflows/backend-ci.yml`を変更するとBackend CIを実行します。
CIでは、RuffによるLint・Formatチェック、Alembic migration、pytestによるテストを実行します。
実行結果は、対象Pull RequestのChecksまたはGitHub Actionsから確認できます。
ローカルで全テストを再実行する場合は、上記「開発・テスト・チェック」の分離実行スクリプトを使用してください。

## ディレクトリ構成

現在存在する構成：

```text
backend/
├── README.md
├── Dockerfile
├── .dockerignore
├── requirements.txt
├── pyproject.toml
├── .env.example
├── alembic.ini
├── alembic/
│   ├── env.py
│   ├── script.py.mako
│   └── versions/
│       └── ...
├── app/
│   ├── main.py
│   ├── api/
│   │   ├── acp_masters.py
│   │   ├── conversation_completion.py
│   │   ├── conversation_organization.py
│   │   ├── conversation_proposal.py
│   │   ├── conversation_records.py
│   │   ├── conversation_sessions.py
│   │   ├── deps.py
│   │   ├── error_handlers.py
│   │   ├── me.py
│   │   ├── middleware.py
│   │   ├── past_words.py
│   │   ├── payments.py
│   │   ├── persons.py
│   │   └── router.py
│   ├── clients/
│   │   ├── firebase.py
│   │   ├── openrouter.py
│   │   ├── redis.py
│   │   └── stripe.py
│   ├── core/
│   │   ├── __init__.py
│   │   ├── config.py
│   │   ├── exceptions.py
│   │   └── logging.py
│   ├── db/
│   │   ├── base.py
│   │   ├── session.py
│   │   └── models.py
│   ├── schemas/
│   │   ├── acp_masters.py
│   │   ├── conversation_completion.py
│   │   ├── conversation_organization.py
│   │   ├── conversation_records.py
│   │   ├── conversation_sessions.py
│   │   ├── past_words.py
│   │   ├── payments.py
│   │   ├── persons.py
│   │   └── users.py
│   └── services/
│       ├── ai/
│       │   ├── prompts/
│       │   │   ├── organization.md
│       │   │   └── suggestion.md
│       │   ├── organization.py
│       │   ├── schemas.py
│       │   └── suggestion.py
│       ├── acp_masters.py
│       ├── authorization.py
│       ├── conversation_completion.py
│       ├── conversation_organization.py
│       ├── conversation_proposal.py
│       ├── conversation_records.py
│       ├── conversation_sessions.py
│       ├── past_words.py
│       ├── payments.py
│       ├── persons.py
│       ├── rate_limit.py
│       └── users.py
├── scripts/
│   ├── __init__.py
│   ├── check_db.py
│   ├── check_redis.py
│   ├── check_openrouter.py
│   ├── reconcile_payment.py
│   ├── run_isolated_tests.sh
│   └── seed.py
└── tests/
    ├── conftest.py
    ├── test_health.py
    ├── test_db_models.py
    ├── test_seed.py
    ├── test_config.py
    ├── test_logging.py
    ├── test_request_id.py
    ├── test_error_handlers.py
    ├── test_error_fallback.py
    ├── test_cors.py
    ├── test_openrouter.py
    ├── test_stripe_client.py
    ├── test_ai_suggestion.py
    ├── test_ai_organization.py
    ├── test_firebase_client.py
    ├── test_me.py
    ├── test_users_service.py
    ├── test_authorization.py
    ├── test_persons_service.py
    ├── test_persons_api.py
    ├── test_acp_masters_api.py
    ├── test_past_words_api.py
    ├── test_payment_models.py
    ├── test_payments_service.py
    ├── test_payments_api.py
    ├── test_reconcile_payment_script.py
    ├── test_conversation_sessions_service.py
    ├── test_conversation_sessions_api.py
    ├── test_conversation_records_service.py
    ├── test_conversation_records_api.py
    ├── test_conversation_completion_service.py
    ├── test_conversation_completion_api.py
    ├── test_rate_limit.py
    ├── test_conversation_proposal.py
    └── test_conversation_organization.py
```

`tests/test_health.py`は、`/health`エンドポイントの動作確認用の最小限のテストです。機能実装時に、対応するテストへ置き換え・追加していきます。今後の配置・責務は[ディレクトリ構成・配置ルール](../docs/development/directory-structure.md)を参照し、中身を実装するIssueで必要な配置先を追加します。

## Docker Compose(PostgreSQL / Redis接続)

Backend単体ではなく、PostgreSQL・Redisを含めて起動する場合は、リポジトリのルートにある`docker-compose.yml`を使用します。

### 起動・停止

```bash
# リポジトリのルートで実行
docker compose up -d --build

# 停止(データは保持される)
docker compose down

# 停止 + Volumeも削除(データを初期化する場合)
docker compose down -v
```

### 動作確認済みのイメージ

| サービス   | イメージ               |
| ---------- | ---------------------- |
| PostgreSQL | `postgres:18.6-trixie` |
| Redis      | `redis:7.2.16-alpine`  |

### 環境変数の受け渡し

`docker-compose.yml`の`backend`サービスに、`DATABASE_URL`・`REDIS_URL`・`APP_ENV`を直接指定しています。`backend/.env.example`には同じ内容を見本として記載していますが、ローカルでのCompose起動自体には`.env`ファイルの作成は必須ではありません(`docker-compose.yml`側の値がそのまま使われます)。

**Docker Composeは`backend/.env`を読み込みません。** `LOG_LEVEL`・`CORS_ALLOW_ORIGINS`を変更したい場合は、`docker-compose.yml`の`backend`サービスの`environment`に追記してください(未指定の場合は既定値で動作します)。

#### Firebaseのサービスアカウント鍵

`FIREBASE_SERVICE_ACCOUNT_JSON`は秘密情報のため、`docker-compose.yml`には値を書かず、Compose起動時の環境変数から受け取ります(`${FIREBASE_SERVICE_ACCOUNT_JSON:-}`)。次のどちらかで渡します。

- **リポジトリのルートの`.env`に書く**(Git管理対象外。Composeが自動で読み込みます)

  ```text
  FIREBASE_SERVICE_ACCOUNT_JSON='{"type":"service_account","project_id":"...", ...}'
  ```

- **起動するシェルの環境変数で渡す**

鍵のJSONは、Firebaseコンソールの「プロジェクトの設定」→「サービスアカウント」→「新しい秘密鍵を生成」でダウンロードし、改行を含まない1行にして設定します(例：`jq -c . <ダウンロードしたファイル>`)。ダウンロードしたファイル自体はリポジトリ内に置かないでください。値を変更した場合は`docker compose up -d`で再作成します。

未設定のままでも起動・`/health`・DB不要の開発は行えます。認証が必要なAPIを呼ぶと500／`INTERNAL_SERVER_ERROR`になり、ログに`firebase token verification unavailable`が出ます。

#### OpenRouterのAPI Key

`OPENROUTER_API_KEY`は秘密情報のため、`docker-compose.yml`には値を書かず、Compose起動時の環境変数から受け取ります(`${OPENROUTER_API_KEY:-}`)。`OPENROUTER_MODEL`・`OPENROUTER_TIMEOUT_SECONDS`も同様です。次のどちらかで渡します。

- **リポジトリのルートの`.env`に書く**(Git管理対象外。Composeが自動で読み込みます)

  ```text
  OPENROUTER_API_KEY=sk-or-...
  OPENROUTER_MODEL=openai/gpt-5-nano
  ```

- **起動するシェルの環境変数で渡す**

未設定のままでも起動・`/health`・DB不要の開発は行えます。会話提案AI・会話整理AIを呼ぶと`LLMConfigError`となり、`AppError`への変換方針に従って500になります(呼び出し側の実装Issueで対応)。

`docker run`で単体コンテナを直接動かす場合(Composeを使わない場合)は、`backend/.env`を見本の`backend/.env.example`から作成し、`--env-file backend/.env`で渡してください。

### PostgreSQL / Redis疎通確認

Backendコンテナ内から、それぞれ以下のスクリプトで確認できます。

```bash
docker compose exec backend python -m scripts.check_db
docker compose exec backend python -m scripts.check_redis
```

どちらも`app.*`を読み込むため、`-m`付きで実行してください(`REDIS_URL`は`app/clients/redis.py`が使用します。設定不足・接続失敗時は、いずれも非ゼロの終了コードで失敗します)。

成功すると、以下のように表示されます。

```text
PostgreSQL OK: (1,)
Redis OK: True
```

`depends_on`の`condition: service_healthy`により、PostgreSQL・Redisのヘルスチェックが通ってからBackendが起動する構成になっています。

### Alembicマイグレーション

DBスキーマの変更はAlembicのマイグレーションファイルで管理します。

#### マイグレーションの適用

```bash
docker compose exec backend alembic upgrade head
```

#### マイグレーションの新規作成(自動生成)

モデル(`app/db/models.py`)を変更した場合、以下でマイグレーションファイルを生成します。生成されたファイルをこのPC上に保存するため、`docker run`ではなく絶対パスでのvolume mountを使用します。

```bash
docker compose run --rm -v "<backendフォルダの絶対パス>:/app" backend alembic revision --autogenerate -m "変更内容の説明"
```

生成後は`alembic/versions/`配下の内容を確認し、Ruffで整形してからコミットします。

```bash
docker run --rm -v "<backendフォルダの絶対パス>:/app" acp-backend ruff format alembic/versions/<生成されたファイル名>
docker run --rm -v "<backendフォルダの絶対パス>:/app" acp-backend ruff check --fix alembic/versions/<生成されたファイル名>
```

### 固定マスタ・架空データの投入と初期化

マイグレーション適用後(`alembic upgrade head`)に、固定マスタ(テーマ6件・項目22件)と開発・デモ用の架空データを投入します。マスタの値は[データベース設計6.8](../docs/design/database-design.md)が正本です。実在の人物・情報は使いません。

```bash
# 固定マスタ + 架空データ(ユーザー1名・本人1名)を投入
docker compose exec backend python -m scripts.seed all

# 片方だけ投入する場合
docker compose exec backend python -m scripts.seed master
docker compose exec backend python -m scripts.seed demo
```

- **何度実行しても重複しません**。固定マスタは`id`が同じ行を設計書の値で上書きするため、値を書き換えてしまった場合の復旧にも使えます
- `acp_themes.id`は1〜6、`acp_items.id`は`scripts/seed.py`の`_ITEMS`の並び順で1〜22を割り当てます。再投入してもIDは変わりません。項目を追加する場合は、IDがずれないよう**末尾に足してください**(FrontendやAIはIDの数値に依存しない前提です)
- デモ用のFirebase uidは環境変数`DEMO_FIREBASE_UID`で指定できます。指定する場合は`docker compose exec -e DEMO_FIREBASE_UID=<uid> backend python -m scripts.seed demo`のように渡します

#### 開発データの初期化

目的に合わせて、影響の範囲が小さい順に選びます。

| 目的                             | コマンド(リポジトリのルートで実行)                              | 消えるもの                                                                            |
| -------------------------------- | --------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| 一時的に止める                   | `docker compose stop`                                           | なし(コンテナを止めるだけ)                                                            |
| コンテナを削除する(データは残す) | `docker compose down`                                           | コンテナとネットワーク。DBのデータ(Volume)は**残る**                                  |
| 架空データだけ消す               | `docker compose exec backend python -m scripts.seed reset-demo` | デモ用ユーザー(`DEMO_FIREBASE_UID`)と、その本人・会話・記録。**固定マスタは消えない** |
| DBを完全に作り直す               | `docker compose down -v`                                        | DBの**すべてのデータ**(Volume)。その後`alembic upgrade head`と`seed all`が必要        |

- `demo`・`all`・`reset-demo`は`APP_ENV=development`のときだけ実行できます(`docker-compose.yml`で設定済み)。それ以外の値では実行を拒否します(`master`は対象外です)
- `down -v`の後は、次の順で復旧します: `docker compose up -d --build` → `docker compose exec backend alembic upgrade head` → `docker compose exec backend python -m scripts.seed all`

## 共通レスポンス・エラー・ログ

API設計4章・16章とログ設計に基づく共通の仕組みです。各APIの実装者は、以下に従ってください。

### 共通エラー形式

エラー応答は、すべて以下の形式で返します。

```json
{ "error": { "code": "NOT_FOUND", "message": "対象のリソースが見つかりません。" } }
```

- `error.code` は `app/core/exceptions.py` の `ErrorCode`(API設計4.6の一覧)から選びます。名称は変更・統合しません。
- 業務上のエラーは `AppError(status_code, code, message)` を `raise` します。`message` を省略すると、共通コード(401・403・404・422・500)の既定の文言になります。業務固有のコードは、各APIの仕様に合わせて `message` を必ず指定します。
- FastAPI標準の `HTTPException` の 401・403・404・422・500 も、同じ形式に変換されます。**`detail` は応答にもログにも使われません**(内部情報の漏えい防止)。
- 入力Validationエラーは、`422`・`VALIDATION_ERROR`・固定の文言で返します。**入力値は応答にもログにも含まれません。**
- 想定外の例外は、`500`・`INTERNAL_SERVER_ERROR` で返します。
- **対応するコードが定義されていないHTTPステータス**(FastAPI/Starlette由来の405など)も、共通形式で返します(API設計4.2)。**既存の定義を優先**し、対応するコードがない場合にだけ、次を使います。**HTTPステータスは元の値を維持**します(`BAD_REQUEST` も一律400にはしません)。

  | HTTPステータス | `error.code` | `error.message`(固定) |
  | -------------- | ------------ | ---------------------- |
  | 405 | `METHOD_NOT_ALLOWED` | この操作は許可されていません。 |
  | 上記以外で未定義の4xx | `BAD_REQUEST` | リクエストを処理できません。 |
  | 上記以外で未定義の5xx | `INTERNAL_SERVER_ERROR` | 処理中にエラーが発生しました。 |

  `HTTPException.detail` や例外の文字列は、`error.message` などの応答にも、ログにも出しません。`Allow`・`Retry-After` などの元の応答のヘッダーは維持されます。業務固有のコード・AI失敗のコード・429(`RATE_LIMIT_EXCEEDED`)は、これらに置き換わりません。

  なお、許可していないOrigin・Method・HeaderによるCORSプリフライトの拒否応答は、この共通形式の対象外です(API設計4.2)。ブラウザはこの応答の本文をJavaScriptへ渡さないため、Frontendへの影響はありません。

- **`429`(`RATE_LIMIT_EXCEEDED`)は、Redisによるアプリ自身のLLMレート制限専用です**(API設計4.3・12.3)。外部LLM(OpenRouter)側が429相当のエラーを返した場合は、Frontendへそのまま429を返さず、**`503` + 対象APIのAI失敗コード**(`AI_PROPOSAL_FAILED`または`AI_ORGANIZATION_FAILED`)へ変換します。
  - `raise HTTPException(429, headers={"Retry-After": "30"})` のように投げると、共通形式(`RATE_LIMIT_EXCEEDED`・固定文言)に変換されつつ、`Retry-After` ヘッダーは維持されます(CORSでの公開はX-Request-IDの節を参照)。
  - `AppError` には、現時点で`Retry-After`等のヘッダーを指定する引数がありません。実際のレート制限(Issue #58)で`Retry-After`を返す方法は、#58で確認してください。

### X-Request-ID

- Backendが、リクエストごとに一意なUUIDを生成し、**すべての応答**(正常・エラー・204・CORSのプリフライトを含む)に `X-Request-ID` ヘッダーを付けます。クライアントが送った `X-Request-ID` は使いません。
- 同じIDが、そのリクエストのBackendログに付きます。応答のIDから、ログを検索できます。

```bash
docker compose logs backend | grep <X-Request-IDの値>
```

- CORSで公開しているため、別Originから動くFrontendでも `X-Request-ID` を読み取れます(`Retry-After` も同様に公開しています。CORSの節を参照)。

### ログ

出力形式は `時刻(UTC) レベル [request_id] ロガー名 メッセージ` で、標準出力に出ます。`request_id` がないログ(起動時など)は `-` です。

```text
2026-09-26T05:00:00.123+00:00 INFO [550e8400-e29b-41d4-a716-446655440000] app.access method=GET path=/health status=200 duration_ms=1.6
```

| 種別 | 内容 |
| ---- | ---- |
| アクセスログ(`app.access`) | HTTPの処理概要(method・対象API・status・処理時間)。**対象APIは、実際のURLではなくルートの形**(例：`/api/v1/persons/{person_id}`)で記録し、ID・クエリは出しません。ルートが特定できない場合は `<unmatched>` です。Uvicorn標準のアクセスログは、生のURLを含むため無効にしています |
| エラー応答(`app.api.errors`) | 共通エラー形式で返した際の status・`error.code`。認証失敗・認可拒否・レート制限・不正なstageはWARNING、それ以外の4xxはINFO、5xxはERROR |
| 未処理の例外(`app.api`) | 例外の**クラス名と発生箇所(ファイル・行・関数)だけ**をERRORで記録 |

開発は`DEBUG`から、本番は`INFO`以上を出します(`APP_ENV`・`LOG_LEVEL`で切り替え)。

**ログに出してはいけない情報**(ログ設計6章。開発環境も同じ)：本人の発言・振り返り原文・`draft_candidates`・きっかけ、LLMのプロンプト・応答、Firebase ID Token・Authorization Header・API Key、メールアドレス等の個人情報。

- 例外メッセージ・トレースバック・`stack_info`は、Formatterが出力しません。ただし、**ログのメッセージや引数に本文やTokenを渡さない**でください(自動では除去できません)。
- アプリのログは `logging.getLogger("app.<モジュール名>")` を使ってください。`app.` で始まらないロガーは、`LOG_LEVEL` の対象外で、WARNING以上だけが出ます。
- 外部ライブラリ(SQLAlchemy・OpenAI SDK・httpx等)のログは、SQLパラメータや送信内容を含み得るため、WARNING以上に固定しています。
- ログ内の改行は `\n` の表記に置き換え、ログ行の偽造を防いでいます。

### CORS

- 許可するOriginは `CORS_ALLOW_ORIGINS` で指定します(未設定は `http://localhost:3000` のみ)。`*` は指定できません。
- 許可するメソッドは `GET`・`POST`・`PATCH`・`DELETE`、Requestヘッダーは `Authorization`・`Content-Type` に限定しています(`app/main.py` の `CORS_ALLOW_METHODS`・`CORS_ALLOW_HEADERS`)。PUTや独自ヘッダーを使うAPIを追加する場合は、この定数に追加してください。
- 公開するResponse Headerは `X-Request-ID`・`Retry-After` です(`CORS_EXPOSE_HEADERS`)。`Retry-After` は、429時の待機制御(API設計12.3)にFrontendが使います。新たに別Originから読む必要があるHeaderが増えた場合は、この定数に追加してください。
- CORSはブラウザ側の制限であり、**Backendの認証・認可の代わりにはなりません**。

## 認証・認可

業務APIは`app/api/router.py`の`api_router`に登録し、共通Base Path`/api/v1`はここで付与します(各endpointのパスには付けません)。

Firebase ID Token(`Authorization: Bearer <Token>`)はBackendで検証します。endpointでは、`app/api/deps.py`のDependencyを使います。

| Dependency | 用途 | 失敗時 |
| --- | --- | --- |
| `get_current_user` | ログインユーザー(`User`)が必要な通常のAPI | Tokenなし・無効・期限切れは401／`AUTHENTICATION_REQUIRED`。DBユーザーが未同期なら404／`NOT_FOUND` |
| `get_firebase_uid` | DBユーザーの作成前にも呼ぶ`POST /me/sync`専用。検証済みの`firebase_uid`を返す | 401／`AUTHENTICATION_REQUIRED` |
| `get_db` | リクエスト単位のDB Session。commitは各Serviceで行う | - |

Firebaseの公開鍵を取得できない・鍵が未設定等、Backend側の問題でTokenを検証できない場合は500／`INTERNAL_SERVER_ERROR`を返します(一時的な障害で利用者がログアウト扱いにならないようにするため)。

本人・途中会話・正式な会話記録を扱うAPIでは、`app/services/authorization.py`の所有者確認を使います。対象が存在しなければ404／`NOT_FOUND`、他ユーザーのものなら403／`ACCESS_DENIED`の`AppError`を送出します。

```python
from app.services.authorization import get_owned_person

person = get_owned_person(db, user.id, person_id)
```

| 関数 | 対象 |
| --- | --- |
| `get_owned_person` | 本人(`persons.user_id`で確認) |
| `get_owned_conversation_session` | 途中会話(sessionの本人から確認) |
| `get_owned_conversation_record` | 正式な会話記録(recordの本人から確認) |

取消済みかどうか・stage等の操作条件は、所有者確認とは別に各APIの業務処理で確認してください。テストでは`app.dependency_overrides`で`get_token_verifier`を差し替え、Firebaseへ接続しません(`tests/test_me.py`参照)。

## 共通OpenRouterクライアント(Issue #47)

会話提案AI・会話整理AIが共通で使う、OpenRouterへのStructured Output呼び出しは `app/clients/openrouter.py` にまとめています。各APIの実装者は、このモジュールを使ってください。

```python
from app.clients.openrouter import (
    LLMConfigError,
    LLMConnectionError,
    LLMResponseError,
    build_client,
    call_structured,
)

client, model = build_client()
try:
    result = call_structured(
        client,
        model,
        system_prompt=PROPOSAL_SYSTEM_PROMPT,
        user_message=build_user_message(...),
        response_model=ProposalResponse,  # 各APIが定義するPydantic Schema
        schema_name="proposal_response",
    )
except LLMConnectionError:
    raise AppError(503, ErrorCode.AI_PROPOSAL_FAILED)  # 接続失敗・timeout・429・5xx等
except LLMResponseError:
    raise AppError(502, ErrorCode.AI_PROPOSAL_FAILED)  # 429以外の4xx・Schema不適合等
except LLMConfigError:
    raise AppError(500, ErrorCode.INTERNAL_SERVER_ERROR)  # API Key未設定等
```

- 自動再試行はしません(1回の呼び出しにつき、providerへのRequestは1回のみ)。`AI_PROPOSAL_FAILED`／`AI_ORGANIZATION_FAILED` のどちらを使うかは、このモジュールでは判断しません。呼び出し側(各API)が、上記のように例外の種類ごとに変換してください。
- `build_client()` は `OPENROUTER_API_KEY`／`OPENROUTER_MODEL` の未設定時に `LLMConfigError` を送出します(起動時ではなく、呼び出し時に検知します)。
- Prompt全文・LLM応答本文・API Keyは、このモジュールもログへ出しません(失敗の分類・providerのHTTP Statusだけを記録します)。
- OpenAI/OpenRouterのStrict Structured Outputs(`strict: true`)が要求する `additionalProperties: false`・全項目の`required`化は、`call_structured()` が自動で行います。`response_model` 側で `model_config = ConfigDict(extra="forbid")` 等を指定する必要はありません。
- `response_model` には、各APIの出力文字数上限(例：会話提案の1フレーズ200字以内)をPydanticの `Field(max_length=...)` 等で表現してください。ただし、`minLength`/`maxLength`等の制約はstrictモードが解釈しないため送信Schemaからは取り除かれ、**LLMの生成自体は文字数を守るとは限りません**。受け取った応答は `response_model.model_validate_json()` で改めて検証しており、上限を超えた場合は `LLMResponseError` になります。生成時にも守ってほしい場合は、`Field(description=...)`(strictモードでも維持されます)やPromptの指示文で伝えてください。
- 実際にOpenRouterへ接続してStructured Outputを受け取れるかは、`OPENROUTER_API_KEY`・`OPENROUTER_MODEL` を設定したうえで、`python -m scripts.check_openrouter` で確認できます(応答本文は出力しません)。`app.*` を読み込むため、`check_db.py` と同じく `-m` 付きで実行してください。Docker Compose経由(`docker compose exec backend ...`)ではリポジトリのルートの`.env`(上記「OpenRouterのAPI Key」参照)、`docker run`単体では`backend/.env`(`--env-file backend/.env`)から値を渡します。

## LLM共通レート制限(Issue #58)

会話提案AI・会話整理AIの2APIで共通の、認証ユーザー単位のレート制限は`app/services/rate_limit.py`にまとめています。API設計12.3節どおり、1分間に最大10回・固定ウィンドウ・TTL60秒です。

```python
from app.services.rate_limit import (
    RateLimitConfigError,
    RateLimitExceededError,
    RateLimitUnavailableError,
    check_and_increment,
)

# 認証・認可・業務Validation通過後、LLM呼び出しの直前に呼ぶ
try:
    check_and_increment(user.id)
except RateLimitExceededError as exc:
    raise HTTPException(429, headers={"Retry-After": str(exc.retry_after)})
except RateLimitUnavailableError:
    raise AppError(503, ErrorCode.AI_PROPOSAL_FAILED)  # Endpointに応じたcode
except RateLimitConfigError:
    raise AppError(500, ErrorCode.INTERNAL_SERVER_ERROR)
```

- `check_and_increment(user_id)`は、上限を超えていなければ何も返さず、呼び出し側はそのままLLMを実行します。判定を呼ぶタイミング(業務Validation後・LLM直前、organizeでは原文保存後)は、呼び出し側の業務Serviceが管理します。
- 上限超過時は`RateLimitExceededError`(`retry_after`秒を保持)を送出します。429で返す際は、`AppError`ではなく`HTTPException(429, headers={"Retry-After": ...})`で送出してください(`AppError`には現時点でHeaderを指定する引数がありません)。
- Redisへの接続失敗・timeout(`ConnectionError`・`TimeoutError`)で判定できない場合は`RateLimitUnavailableError`を送出します。判定できないままLLMを実行せず、呼び出し側は503(Endpointに応じた`AI_PROPOSAL_FAILED`／`AI_ORGANIZATION_FAILED`)として扱ってください(API設計12.3節「Redis障害時」)。
- `REDIS_URL`未設定・認証情報の誤り(`AuthenticationError`)・その他の想定外のRedisエラーは`RateLimitConfigError`を送出します。一時的な障害とは区別し、呼び出し側は500として扱ってください。`app/clients/redis.py`の`build_redis_client()`は、`app.clients.openrouter.build_client()`と同じく、モジュール読み込み時ではなく呼び出し時に`REDIS_URL`を読むため、未設定でもアプリの起動自体は止まりません。
- `check_and_increment()`は、内部で`get_redis_client()`(`build_redis_client()`を`@lru_cache`したもの。`app.core.config.get_settings()`と同じ方針)を使い、プロセス内で1つのRedisクライアント(コネクションプール)を使い回します。設定検証だけ行いたい場合は、キャッシュしない`build_redis_client()`を直接使ってください。
- キーは`llm_rate_limit:{user_id}:{minute_window}`形式で、`INCR`と`EXPIRE ... NX`を同一transactionのpipelineで送るため、カウントだけ反映されてTTLが付かない状態にはなりません。
- Redis接続には`socket_connect_timeout`・`socket_timeout`(ともに3秒)を明示しており、Redis障害時の応答時間を一定に保ちます。
- 実際にRedisへ接続できるかは、`python -m scripts.check_redis`で確認できます(`REDIS_URL`未設定・接続失敗時は非ゼロの終了コードで失敗します)。

## 会話提案API(Issue #63)

`POST /api/v1/persons/{person_id}/conversation-sessions`(API設計10.1節)を実装しています。

- `app/api/conversation_proposal.py`:endpoint(認証・Request Schema)
- `app/services/conversation_proposal.py`:認可・既存session確認・項目/過去記録の検証・レート制限判定・AI実行・session保存
- `app/services/ai/suggestion.py`:会話提案AIの実行。`app.clients.openrouter`で実際にOpenRouterを呼び出します
- `app/services/ai/schemas.py`:LLM専用のStructured Output Schema。`ProposalGeneration`(PoC採用Schema全体)と`ProposalResponse`(業務処理へ渡す情報)を分離しています
- `app/services/ai/prompts/suggestion.md`:採用したSystem Prompt(PoC・Discussion #8の採用判断時点の内容をコピー)

`selected_past_record_id`を指定する場合の利用条件(同一本人・`person_words`・取消されていない・選択項目と同じテーマ)は、`_validate_past_record`で検証します。`409 CONVERSATION_SESSION_EXISTS`は、事前の存在確認に加えて、`conversation_sessions.person_id`のUNIQUE制約違反(`IntegrityError`)からも送出し、同時リクエストでも1本人1件を守ります。

### レート制限・AI失敗時のStatus変換

`create_conversation_session()`は、レート制限判定(`app.services.rate_limit`)・AI実行(`app.services.ai.suggestion`)の例外を、それぞれ以下へ変換します(API設計4.3・12.3節)。

| 送出元 | 例外 | Status |
| --- | --- | --- |
| レート制限 | `RateLimitExceededError` | `429`／`HTTPException`(`Retry-After`付き) |
| レート制限 | `RateLimitUnavailableError` | `503`／`AI_PROPOSAL_FAILED` |
| レート制限 | `RateLimitConfigError` | `500`／`INTERNAL_SERVER_ERROR` |
| AI実行 | `LLMConnectionError` | `503`／`AI_PROPOSAL_FAILED` |
| AI実行 | `LLMResponseError` | `502`／`AI_PROPOSAL_FAILED` |
| AI実行 | `LLMConfigError` | `500`／`INTERNAL_SERVER_ERROR` |

いずれの場合も`conversation_sessions`は作成しません。

### PoC採用Schemaとの対応(Issue #63補足)

`trigger_handling`・`past_words_handling`は、PoCで検証を重ねた生成構成を維持するため、`ProposalGeneration`(LLM内部のStructured Output Schema)に残しています。業務処理・公開APIレスポンス・DB保存では使用せず、`ProposalGeneration.to_proposal_response()`で`opening_phrase`・`follow_up_phrases`のみを取り出します。`conversation_direction`はPoC評価用の情報のため、同様に業務処理へは渡しません。

## 会話整理API(Issue #64)

`POST /api/v1/conversation-sessions/{session_id}/organize`(API設計10.5・12.2節)を実装しています。

- `app/api/conversation_organization.py`:endpoint(認証・Request Schema)
- `app/services/conversation_organization.py`:認可・Redis lockによる排他制御・原文の先行保存・レート制限判定・AI実行・`draft_candidates`への変換・保存・stage更新
- `app/services/ai/organization.py`:会話整理AIの入力組み立て・実行と、`source_type`の組み合わせ補正(`normalize_source_type`)
- `app/services/ai/schemas.py`:`OrganizationGeneration`・`OrganizationCandidate`(PoC採用Schema。`text`は最大300文字、空文字・空白のみは不可)
- `app/services/ai/prompts/organization.md`:採用したSystem Prompt(Discussion #9のPoC完了承認時点の`docs/poc/conversation-organization/system-prompt.md`を変更せずにコピー)

### 処理順と排他制御

1. 所有者確認・`conversation_note`の検証(空文字・空白のみ・801文字以上は422)
2. sessionごとのRedis lock(`ai_organization_lock:{session_id}`、`SET NX`・有効期限180秒)を取得。取得できなければ`409 AI_PROCESSING`(原文の保存もAI実行もしない)
3. 行ロック下で`current_stage = reflection`を確認し、原文を保存して**commit**(AI失敗時も原文を残すため、本Serviceのみ自身でcommitします)
4. レート制限判定 → 会話整理AI実行
5. 行ロック下で`draft_candidates`(`draft_id`・`include_in_record`初期値を付与、`source_type`は含めない)を保存し、`current_stage = review`へ更新してcommit
6. 自Requestが取得したlockだけを解放(tokenを照合)

AI処理中に途中会話が破棄された場合は404、Redisの障害でlockを取得できない場合は`503 AI_ORGANIZATION_FAILED`とします。`PATCH .../reflection`はlockの対象外のため、結果の保存時に行ロック下で最新の原文がAIへ渡した原文と一致するかを確認し、AI処理中に原文が更新されていた場合は候補・stageを更新せず`409 CONVERSATION_NOTE_CHANGED`とします(API設計10.5節)。この競合は`tests/test_conversation_organization.py`で、別接続からの更新をcommitして再現しています(テスト用データはテストの最後に削除します)。

### レート制限・AI失敗時のStatus変換

会話提案API(上記表)と同じ変換で、codeは`AI_ORGANIZATION_FAILED`です。いずれの失敗でも、保存済みの原文は保持し、`draft_candidates`・`current_stage`は変更しません。

## APIドキュメント

- 人が読むAPI契約の正本は[API設計](../docs/design/api-design.md)です。DB構造は[DB設計](../docs/design/database-design.md)を参照します。
- API設計2.4節に従い、FastAPIのEndpoint定義・Pydantic SchemaからOpenAPIを自動生成する方針です。手書きの `backend/openapi.yaml` 等は別管理・新規作成しません。
- Swagger UI(`/docs`)・ReDoc(`/redoc`)・OpenAPI Schema(`/openapi.json`)は、**`APP_ENV=development` のときだけ**利用できます(`http://localhost:8000/docs`)。それ以外の環境では無効(404)です。
- 業務APIのBase Pathは `/api/v1` であり、開発用Swagger UIのパスと区別します。実装後は生成OpenAPIとAPI設計の整合を確認します。本番でのSwagger UI公開は未確定のため、現在は無効にしています。公開する場合は、セキュリティ設計・デプロイ設定を確認したうえで `app/main.py` を変更します。

## 命名・実装時の基本ルール

### Frontend／Backend共通の基本原則

1. コード上の識別子は原則として英語を使用する。
2. 同じ概念には同じ用語を使用し、Frontend／Backend／API／DB間で用語を不用意に揺らさない。
3. 型をできるだけ明示し、TypeScriptの `any`、Pythonの `Any` を不用意に使用しない。必要な場合は、その理由が分かるようにする。
4. 仕様が不明・曖昧な場合は実装者だけで推測して決定せず、PRD・要件定義・画面設計・API設計・DB設計等を確認する。資料間の矛盾や未確定事項は勝手に補完せず、確認事項として共有する。
5. Lint／Format／Type Check等の機械的な詳細ルールは、README本文ではなく実際の設定ファイルを正とする。設定未整備の項目は、設定確定後に実行方法を追記する。

### Backendの命名

| 対象                                    | 基本ルール                                           |
| --------------------------------------- | ---------------------------------------------------- |
| Pythonファイル／モジュール              | `snake_case.py`                                      |
| 変数・関数                              | `snake_case`                                         |
| Class・Pydantic Model・SQLAlchemy Model | `PascalCase`                                         |
| 定数                                    | `UPPER_SNAKE_CASE`                                   |
| 非公開の補助関数                        | 必要に応じて `_` で開始                              |
| pytestテストファイル                    | `test_*.py`                                          |
| テスト関数                              | `test_` で始め、対象・条件・期待結果が読み取れる名前 |

Migrationファイル名はAlembicの生成・管理方法に従い、独自の命名規則を追加しません。APIのJSON項目・Enum、DBテーブル・カラム名は各正本を優先し、一般の命名原則を理由に変更しません。

### Backendの実装方針

- API契約・DB構造は各設計書を正本とし、PydanticでBackend Validationを行います。DBモデルとAPI／LLM用Schemaの責務を分けます。
- Firebase ID TokenをBackendで検証し、検証済みUIDとDBユーザーを対応付けます。対象本人・session・recordの所有者を確認し、Frontendの表示制御で認可を代替しません。
- SQL Injectionに留意し、SQLAlchemy／パラメータバインドを使用します。ユーザー入力をSQL文字列へ直接連結しません。
- LLMはOpenRouterを利用し、必要な入力だけを送信して構造化出力を検証します。共通クライアントは上記「共通OpenRouterクライアント」を使用します。Redisの対象・回数・失敗時の扱いはAPI設計のLLMレート制限に従います。
- Token・API Key・ACP本文・LLM Prompt／Response本文等をログやError Responseへ出しません。詳細は[セキュリティ設計](../docs/design/security-design.md)を参照します。
- Python標準loggingで、業務・調査上重要なイベントとHTTP概要(アクセスログ)を扱います。開発はDEBUG／INFO、本番はINFO以上を基本とし、`APP_ENV`・`LOG_LEVEL`で切り替えます。request_id等の詳細は、上記「共通レスポンス・エラー・ログ」と[ログ設計](../docs/design/logging-design.md)に従います。
- Stripeの料金・決済フロー・Webhook・関連API／DBは、API設計17.2節とDB設計16.2節を正本とします。Secret保護・mock／test modeの方針を守り、未確定部分を推測で実装しません。

line length、import順、formatter詳細等は設定ファイルで管理し、本文と二重管理しません。全体共通の独立したコーディング規約、Clean Architecture／DDD等の新しい構成、ファイル・関数の行数上限、コメント・docstringの詳細、commit・branch・PR・Issueの命名規則は本READMEで新設しません。

## 関連ドキュメント

- [現行資料一覧](../README.md)
- [PRD](../docs/design/PRD.md)
- [要件定義](../docs/design/requirements.md)
- [API設計](../docs/design/api-design.md)
- [DB設計](../docs/design/database-design.md)
- [画面設計](../docs/design/screen-design.md)
- [テスト設計](../docs/design/test-design.md)
- [ログ設計](../docs/design/logging-design.md)
- [セキュリティ設計](../docs/design/security-design.md)
- [技術選定](../docs/development/tech-stack.md)
- [技術構成](../docs/design/system-architecture.md)
- [開発環境構築方針](../docs/development/development-environment.md)

Archive・旧WF・PoC資料を現行仕様として採用せず、上記の正本と実際の設定ファイルを参照してください。

```

```
