# 技術選定

## 1. 選定方針

今回の技術選定では、最新技術を採用すること自体を目的とせず、**BootCampのMUST要件を満たしながら、短期間でMVPを完成させること**を優先する。

以下を主な判断基準とする。

1. BootCampのMUST要件を満たせること
2. チームに利用経験があり、学習コストを抑えられること
3. 短期間のMVP開発で実装・検証可能であること
4. 複数人で並行開発しやすいこと
5. Mac / Windows混在でも開発環境を揃えやすいこと
6. 設計変更による手戻りを抑えられること
7. 必要以上に技術・ライブラリを増やさないこと
8. セキュリティ・個人情報保護を考慮できること
9. 将来的な拡張を妨げないこと

ADVANCED要件については、MVP完成後に余力がある場合に検討する。

---

## 2. 技術スタック一覧

| レイヤ / 種別                 | 採用技術                        | 主な候補                 | 選定理由                                                                                      |
| ----------------------------- | ------------------------------- | ------------------------ | --------------------------------------------------------------------------------------------- |
| Frontend                      | Next.js 16.x / TypeScript       | React単体など            | チームで利用経験があり、コンポーネント単位で分割・並行開発しやすいため                        |
| Styling                       | Tailwind CSS                    | CSS Modules              | 短期MVPで実装速度を出しやすく、コンポーネント内でスタイルを管理しやすいため                   |
| State Management              | React標準                       | TanStack Query / Zustand | MVPでは複雑なグローバル状態管理を必要としないため。必要に応じてTanStack Queryを追加する       |
| Frontend Runtime              | Node.js 24 LTS                  | Node.js 20 / 22          | LTS版を利用し、チーム内の実行環境を統一するため                                               |
| Frontend Package Manager      | npm                             | pnpm / yarn              | 過去のSection7・Section8チーム開発で利用実績があり、学習コストを増やさないため                |
| Frontend Lint / Format        | ESLint / Prettier               | ―                        | 複数人開発でコード品質・書式を統一するため                                                    |
| Backend                       | Python 3.13.x / FastAPI 0.141.x | Python 3.14等            | チームで利用経験があり、API・型・バリデーションを構築しやすいため                             |
| Backend Dependency Management | pip + requirements.txt          | uv / Poetry / pip-tools  | 過去のSection7・Section8でpip系の利用実績があり、追加の依存管理ツールを導入せず進められるため |
| Schema / Validation           | Pydantic 2.x                    | ―                        | FastAPIのRequest / ResponseやLLMのStructured Outputsの型・バリデーションに利用するため        |
| Backend Lint / Format         | Ruff                            | Flake8 / Black等         | Python側のLint / Formatをシンプルに統一できるため                                             |
| ORM                           | SQLAlchemy 2.x                  | SQLModel                 | DBモデルとAPI・LLM用スキーマを分離して管理しやすいため                                        |
| Migration                     | Alembic                         | 手動Migration            | DBスキーマ変更を履歴管理し、メンバー間の環境差を防ぐため                                      |
| Database                      | PostgreSQL 18.6                 | PostgreSQL 17            | 過去のチーム開発で18.6の利用実績があるメンバーが複数おり、17を選ぶ明確な理由がないため        |
| Authentication                | Firebase Authentication         | 独自JWT等                | 認証機能を独自実装せず、既存の認証基盤を利用するため                                          |
| Auth FE                       | Firebase JS SDK                 | ―                        | ログイン・アカウント作成・ID Token取得に利用するため                                          |
| Auth BE                       | firebase-admin                  | ―                        | FastAPI側でID Tokenを検証し、ログインユーザーを特定するため                                   |
| Rate Limit / KVS              | Redis 7.2.x                     | Valkey / Memcached       | LLM APIへの過剰リクエストを防ぐレート制限を実装しやすいため                                   |
| Payment                       | Stripe                          | ―                        | MUST要件である決済機能を実装するため                                                          |
| LLM API                       | OpenRouter API                  | ―                        | BootCamp配布APIキーで利用可能なLLMへアクセスするため                                          |
| LLM Model                     | 会話整理AI：openai/gpt-5-nano（PoCで採用）／会話提案AI：会話提案AIのPoC・採用判断に従う | GPT-5 Nano等             | 会話提案・会話整理の品質をPoCで検証してから決定するため                                       |
| Container                     | Docker / Docker Compose         | ―                        | Backend・PostgreSQL・Redisの環境をチーム内で統一するため                                      |
| Frontend Unit Test            | Vitest                          | ―                        | MUST要件の単体テストを実装し、チームでの利用経験もあるため                                    |
| Backend Unit Test             | pytest                          | ―                        | FastAPIとの相性がよく、利用経験もあるため                                                     |
| Scenario Test                 | テスト設計書 / テストシナリオ   | E2Eテスト等              | MUST要件の大枠テストを実施するため                                                            |
| HTTP Access Log               | Python標準 logging              | Uvicorn access log       | Uvicorn標準のアクセスログは生のURL・クエリを含むため使用せず、request_idと合わせて記録するため |
| Application Log               | Python標準 logging              | Loguru / structlog       | 追加ライブラリを増やさず、環境ごとのログレベル・出力設定を制御できるため                      |
| CI                            | GitHub Actions                  | ―                        | PR時のLint・Test等を自動化するため                                                            |
| Hosting                       | MVPでは未定                     | AWS                      | デプロイはADVANCED要件のため、MVPでは前提としない                                             |

---

## 3. Container構成

FrontendはDocker化せず、ホスト環境で起動する。

```text
Host
└── Frontend：Next.js

Docker Compose
├── Backend：FastAPI
├── Database：PostgreSQL 18.6
└── Rate Limit / KVS：Redis 7.2.x
```

Mac / Windows間の環境差を抑えるため、以下も共通化する。

- 使用するDockerイメージのバージョンを固定し、`latest` は使用しない
- `.gitattributes` で改行コードをLFに統一する
- `.editorconfig` でインデント等を統一する
- 起動手順を統一する
- WindowsではDocker DesktopのWSL2エンジンを利用する
- Dev ContainersはMVPでは導入しない

PostgreSQL、Redis、BackendのPythonイメージ等もこの方針に従う。具体的なタグは、初期環境構築時に動作確認したうえで記録する。

---

## 4. 主要技術の比較・選定理由

### SQLAlchemy / SQLModel

**採用：SQLAlchemy 2.x**

SQLModelも候補として検討したが、本アプリでは以下のデータ構造が必ずしも一致しない。

- DBへ永続化するデータ
- APIのRequest / Response
- LLMのStructured Outputs

そのため、SQLAlchemyによるDBモデルと、PydanticによるAPI・LLM用スキーマを責務ごとに分離して管理する。

また、チームにSQLAlchemyの利用経験があり、新たな学習コストを増やさない点も重視する。

---

### Backend依存管理

**採用：pip + requirements.txt**

過去のチーム開発を確認した結果、Section7・Section8ともにpip + requirements.txt系の構成を採用していた。

- Section7：pip + requirements.txt + pip-tools
- Section8：pip + requirements.txt
- uv / Poetryの採用実績は確認できなかった

今回のMVPでは、依存管理そのものを高度化することは目的としない。

新たなツールの学習・運用コストを増やさず、過去プロジェクトの構成を再利用しやすくするため、まずは**pip + requirements.txt**を採用する。

`pyproject.toml` を利用する場合は、Ruff・pytest等の設定用途として使用する可能性がある。

`pyproject.toml` が存在すること自体を、uv / Poetry採用とは扱わない。

---

### Frontendパッケージ管理

**採用：npm**

過去のSection7・Section8のFrontendはいずれもnpmを使用していた。

- `package-lock.json` を利用
- pnpm / yarnのロックファイルは未使用
- `npm ci` による依存関係のインストール実績あり

今回もチームの利用経験を活かし、新たなツールを追加しないためnpmを採用する。

Node.jsは24 LTSを使用し、具体的なバージョン固定方法については初期環境構築時に決定する。

---

### PostgreSQL 17 / 18.6

**採用：PostgreSQL 18.6**

17・18とも今回のMVPに必要な機能を満たす。

前回のチーム開発でPostgreSQL 18.6を利用したメンバーが複数おり、今回あえて17を選択する明確な理由がないため18.6を採用する。

PostgreSQL 18固有機能の利用自体はMVPの目的とはしない。

---

### Redis / Valkey / Memcached

**現時点の採用：Redis 7.2.x**

今回の主目的はキャッシュではなく、**OpenRouter経由のLLM APIへの過剰なリクエストを防ぐレート制限**とする。

RedisはカウンタとTTLを利用したリクエスト回数管理を実装しやすいため採用する。

単純なキャッシュ用途であればMemcachedも候補となるが、今回の用途ではRedisの方が適していると判断する。

Redisのライセンス変更を踏まえてValkeyも候補として検討したが、Redis 7.2系はBSD-3-Clauseライセンスの対象である。MVPではBootCampのMUST要件「Redis or Memcached」に合わせ、Redis 7.2.xで設計・実装を進める。

将来的にAWSへの本番デプロイを行う場合は、利用するマネージドサービスやライセンス、BootCampの要件を踏まえ、必要に応じてValkeyへの移行を再検討する。

---

### Tailwind CSS / CSS Modules

**採用：Tailwind CSS**

短期間のMVPかつ複数人で機能単位に実装するため、コンポーネント内でスタイルを管理しやすいTailwind CSSを採用する。

フロント実装初期に必要最低限の共通UIコンポーネントとデザインルールを整え、画面間のばらつきを抑える。

---

### State Management

**採用：React標準**

MVPでは大規模なグローバル状態管理を想定していないため、まずはReact標準のstate / Contextを基本とする。

APIから取得するサーバー状態の管理が複雑になった場合は、MVP中でも必要性に応じてTanStack Queryの追加を検討する。

Zustand等の追加グローバル状態管理ライブラリはMVPでは採用しない。将来的に必要性が明確になった場合に再検討する。

---

### Logging

**採用：Python logging**

FastAPIとの親和性が高く、追加ライブラリを導入せずにHTTPアクセスログとアプリケーションログの両方を管理できるため採用する。Uvicorn標準のアクセスログは、生のURL・クエリを含み出力禁止情報の混入を避けられないため使用せず、HTTPアクセスログもPython標準loggingで出力する。

Loguruは設定の簡潔さ、structlogはJSON等の構造化ログに強みがあるが、今回のMVPではPython標準のloggingでMUST要件を満たせるため、追加ライブラリは導入しない。

将来的に本番運用でログ検索・集約が必要になった場合は、structlog等による構造化ログも検討する。

---

### Dev Containers

**不採用**

Mac / Windows間の開発環境をさらに統一できるメリットはあるが、短期間のMVPでは設定・学習コストが増えるため採用しない。

Docker Compose、`.gitattributes`、`.editorconfig`、バージョン固定、起動手順の統一で環境差へ対応する。

---

### E2Eテスト

**MVPでは採用しない**

Playwright等によるE2EテストはADVANCED要件にあたるため、まずはVitest / pytestによる単体テストと、テスト設計書・テストシナリオによる大枠テストを優先する。

---

## 5. ログ設計方針

詳細なログ方針は[ログ設計](../design/logging-design.md)を正本とする。環境別ログレベル、記録項目・request_id、出力禁止情報は同書で管理する。

MUST要件「開発環境と本番環境でログを出し分ける」に対応でき、追加ライブラリを増やさずFastAPIと組み合わせられるため、HTTPアクセスログ・アプリケーションログとも、Python標準loggingを採用する。Uvicorn標準のアクセスログは、生のURL・クエリを含むため使用しない。

---

## 6. テスト方針

テスト方針・確認範囲・役割分担・完了基準は[テスト設計](../design/test-design.md)を正本とする。

MUST要件の単体テストコード実装に対応するため、Frontendは利用経験のあるVitest、BackendはFastAPIとの相性と利用経験を踏まえてpytestを採用する。大枠テストはテスト設計書・手動テストシナリオによって実施し、Playwright等によるE2E自動テストはADVANCED要件のためMVP対象外とする。

---

## 7. セキュリティ方針

認証・認可、XSS／SQL Injection対策、Secret管理等の詳細方針は[セキュリティ設計](../design/security-design.md)を正本とする。

独自認証の実装を避けるためFirebase Authenticationを採用し、BackendでのID Token検証にはfirebase-adminを利用する。採用済みのReact／Next.jsの標準エスケープ、SQLAlchemyのORM／パラメータバインドを活用し、MUST要件のXSS／SQL Injectionへの留意に対応する。

---

## 8. リスクと対応

以下は技術選定上のリスクと対応の要約であり、ログ・テスト・セキュリティの詳細方針は5〜7章の参照先を正本とする。

| 技術・領域              | リスク / 懸念                                          | 対応                                                      |
| ----------------------- | ------------------------------------------------------ | --------------------------------------------------------- |
| Next.js / Node.js       | メンバー間のNodeバージョン差                           | Node.js 24 LTSへ統一                                      |
| Frontend                | UI・コードスタイルのばらつき                           | 共通UI・Tailwind・ESLint / Prettierで統一                 |
| Python                  | 実行環境差                                             | Python 3.13.xへ統一                                       |
| PostgreSQL              | メンバーごとのDBスキーマ差                             | AlembicでMigrationを管理                                  |
| Redis                   | ライセンス・将来のAWS利用                              | MVPはRedis 7.2.xを採用。本番デプロイ時に必要に応じてValkeyへの移行を再検討 |
| LLM                     | 出力の揺らぎ・意図しない生成                           | PoC・ガードレール・Structured Outputs・テストケースで検証 |
| LLM API                 | 過剰呼び出し                                           | Redisによるレート制限                                     |
| Firebase Authentication | FrontendだけではAPIを保護できない                      | FastAPI側でもID Tokenを検証し、認証・認可を行う           |
| Stripe                  | 決済実装によるスコープ拡大                             | MVPに必要な最小範囲へ限定                                 |
| Docker                  | Mac / Windowsで挙動差が出る可能性                      | Compose・バージョン固定・LF統一・WSL2利用                 |
| ログ                    | ACP本文や秘密情報がログへ残る可能性                    | ログ対象を明確化し、センシティブ情報を出力しない          |
| XSS                     | ユーザー入力によるスクリプト実行                       | React標準エスケープ・危険なHTML描画を避ける               |
| SQL Injection           | 不正なSQL実行                                          | SQLAlchemy・パラメータバインドを利用                      |
| 複数人開発              | コード品質・書式のばらつき                             | ESLint / Prettier / Ruff / CIで統一                       |
| CI                      | 後から導入すると既存コードで大量エラーが発生する可能性 | 機能実装初期からGitHub Actionsを導入                      |
| 設計変更                | 環境構築後の大きな手戻り                               | 共通基盤のみ先行し、詳細実装は設計確定後に進める          |


## この資料の役割

本書は採用技術・バージョン・選定理由を扱う。技術同士のつながりは[技術構成](../design/system-architecture.md)、初期構築の範囲・手順・完了条件は[開発環境構築方針](development-environment.md)を参照する。ログ・テスト・セキュリティの詳細方針は各正本で更新し、本書では採用技術と理由の要約・参照に留める。
