# 開発環境構築方針

## 1. 目的

本資料では、ACP支援アプリMVPの初期開発環境を構築する際の方針を整理する。

目的は、Mac / Windowsが混在するチームでも、各メンバーが同じ手順でFrontend（フロントエンド）・Backend（バックエンド）・PostgreSQL・Redisを起動できる状態を作ることである。

初期環境構築では、ACP固有機能の実装には入らず、後続の機能実装を開始できる**共通基盤の構築・起動・接続確認まで**を対象とする。

詳細なDB設計・API設計・認証・AI連携等の完成を待たず、設計に依存しない共通基盤を先行して構築することで、チーム内の待ち時間を減らす。

---

## 2. 基本方針

初期環境構築では以下を重視する。

1. チーム全員が同じ手順で環境を再現できること
2. Mac / Windows間の環境差をできるだけ小さくすること
3. 必要以上にツール・設定を増やさないこと
4. MVP本体とPoC環境を分離すること
5. ACP固有の詳細設計に依存しない共通基盤のみ先行すること
6. 各Issueで実際に必要になったディレクトリ・ファイルのみ作成すること
7. Secret（秘密情報）をGit管理しないこと
8. 初期環境構築で業務ロジックを先行実装しないこと
9. 後からDB・API設計を反映しやすい最小構成に留めること

---

## 3. 採用する実行環境

### 3.1 Frontend（フロントエンド）

使用技術：

- Next.js 16.x
- TypeScript
- Tailwind CSS
- Node.js 24 LTS
- npm
- Vitest
- ESLint
- Prettier

FrontendはDocker化せず、ホスト環境で起動する。

パッケージ管理にはnpmを使用し、`package-lock.json` をGit管理する。

依存関係の再現には原則として以下を使用する。

```bash
npm ci
```

Node.jsは24 LTSを共通方針とし、初期環境構築で実際に動作確認したパッチバージョンを記録する。

Node.jsの固定方法は、初期環境構築時にチームで扱いやすい方法を採用する。

例：

- `.nvmrc`
- `package.json` の `engines`

等。

npmについても、動作確認に使用したバージョンをREADME等へ記録する。

初期環境構築ではVitestの初期設定を行い、npm script等から最小限のテストを実行できる状態にする。本格的な機能テストの作成は後続Issueで対応する。

---

### 3.2 Backend（バックエンド）

使用技術：

- Python 3.13.x
- FastAPI 0.141.x
- Pydantic 2.x
- SQLAlchemy 2.x
- Alembic
- Ruff
- pytest

Python依存管理には以下を採用する。

```text
pip + requirements.txt
```

BackendはDockerコンテナ内で起動する。

そのため、各メンバーのホスト環境へのPython導入は必須としない。

Python 3.13.xの具体的なパッチバージョンは、初期環境構築で使用するDockerイメージを基準として固定・記録する。

---

## 4. 初期ディレクトリ構成

初期環境構築では、以下を大枠とする。

```text
/
├── frontend/
├── backend/
├── docs/
├── docker-compose.yml
├── .editorconfig
├── .gitattributes
├── .gitignore
└── README.md
```

ただし、未使用のディレクトリを事前に大量作成しない。

Repository上では、各Issueで実際に必要になったディレクトリ・ファイルのみ作成する。

本章は初期構築時の範囲を示す。初期構築後の配置・責務、および既存のDB関連ファイルの配置は[ディレクトリ構成・配置ルール](directory-structure.md)を正本とし、以下の初期treeを完成形とは扱わない。

---

### 4.1 Frontend

Next.jsはApp Routerを採用し、初期構成は以下を基本とする。

```text
frontend/
└── src/
    └── app/
```

機能固有処理・共通UI・技術的共通処理・型の配置先は、上記の正本に従い、中身を実装するIssueで追加する。

---

### 4.2 Backend

FastAPIの初期エントリーポイントは以下を基本とする。

```text
backend/
└── app/
    └── main.py
```

`main.py` では、最小構成として以下を定義する。

```python
app = FastAPI()
```

Docker / Uvicornからは、このエントリーポイントを利用する。

例：

```text
uvicorn app.main:app
```

初期環境構築時点では、未使用のレイヤーを空の状態で先に作成しない。初期構築後は上記の正本に従い、既存の `app/db/` を基準に、必要となる配置先を機能実装Issueで順次追加する。

---

## 5. Container（コンテナ）構成

Frontendはホスト環境で起動する。

Backend・PostgreSQL・RedisはDocker Composeで管理する。

```text
Host
└── Frontend
    └── Next.js

Docker Compose
├── backend
│   └── FastAPI
│
├── db
│   └── PostgreSQL 18.6
│
└── redis
    └── Redis 7.2.x
```

Docker Composeのサービス名は、初期構築では以下を基本とする。

```text
backend
db
redis
```

使用するDockerイメージのバージョンを固定する。具体的なタグは、初期環境構築時に動作確認したうえで記録する。

`latest` は使用しない。PostgreSQL、Redis、BackendのPythonイメージ等もこの方針に従う。

---

## 6. 接続経路

初期環境では、以下の接続関係を基本とする。

| 通信元            | 通信先     | 接続先の例              |
| ----------------- | ---------- | ----------------------- |
| Browser / Next.js | FastAPI    | `http://localhost:8000` |
| Backendコンテナ   | PostgreSQL | `db:5432`               |
| Backendコンテナ   | Redis      | `redis:6379`            |

Docker Compose内では、PostgreSQL・Redisへの接続に `localhost` を使用せず、Composeのサービス名を使用する。

---

### 6.1 Frontend → Backend

Frontendはホスト環境からFastAPIへ接続する。

開発時の例：

```text
http://localhost:8000
```

Next.jsとFastAPIが異なるOriginで起動するため、必要な開発用CORS設定を行う。

この段階ではFirebase Authenticationの本実装は行わない。

---

### 6.2 Backend → PostgreSQL

BackendコンテナからPostgreSQLへ接続する。

初期環境構築ではACP固有テーブルを作成せず、接続確認まで行う。

確認例：

```sql
SELECT 1;
```

目的は、

```text
FastAPI / Python
↓
PostgreSQL
```

の接続経路が正常に動作することを確認することである。

---

### 6.3 Backend → Redis

BackendコンテナからRedisへ接続する。

初期環境構築ではRate Limit（レート制限）の本実装は行わない。

確認例：

```text
PING
```

目的は、

```text
FastAPI / Python
↓
Redis
```

の接続経路が正常に動作することを確認することである。

---

## 7. Health Check（ヘルスチェック）

Backendの起動確認用として、最小限のhealth checkを用意する。

例：

```text
GET /health
```

正常時：

```text
200 OK
```

health checkは、ACP固有機能のAPIではなく、FastAPIプロセスが正常に起動していることを確認するために使用する。

DB・Redisの接続確認とは役割を分ける。

```text
/health
→ FastAPI自体の起動確認

PostgreSQL接続確認
→ DB疎通確認

Redis接続確認
→ Redis疎通確認
```

これにより、障害発生時の切り分けをしやすくする。

---

## 8. Docker Composeの起動順序

Backendが起動した時点で、PostgreSQLやRedisが接続可能な状態になっているとは限らない。

そのため、単純な起動順だけに依存せず、必要に応じてPostgreSQL・Redisへhealthcheckを設定し、Backendが依存サービスの準備完了後に利用できる構成とする。

具体的な設定方法は初期環境構築時に決定し、READMEへ記録する。

---

## 9. PostgreSQL 18のVolume（永続化領域）

PostgreSQL 18系を利用するため、Docker公式イメージの18系に対応したVolume構成を使用する。

旧バージョンのPostgreSQL用Docker設定をそのまま流用せず、PostgreSQL 18で利用する公式イメージの構成を確認して設定する。

名前付きVolumeを利用し、通常の停止操作でDBデータが失われない構成とする。

READMEでは、

- コンテナのみ停止する操作
- DBデータを保持したまま終了する操作
- Volumeを含めて初期化する操作

の違いを明記する。

---

## 10. SQLAlchemyの初期構築範囲

SQLAlchemyは初期依存関係へ追加してよい。

ただし、初期環境構築では以下までに留める。

- SQLAlchemyの依存追加
- PostgreSQL接続確認
- 必要最低限のEngine利用

初期環境構築では以下を作成しない。

- ACP固有Model
- 共通Base設計
- Session管理
- FastAPIへのDB Session依存注入
- Repository層
- 業務DB処理

---

### 10.1 同期 / 非同期方式

SQLAlchemyの同期 / 非同期方式は、初期環境構築時点では確定しない。

単純な接続確認までであれば、アプリ全体の同期 / 非同期設計を確定する必要はない。

共通Session管理やFastAPIへの依存注入を作成する前に、DB設計・API設計と合わせて決定する。

後から同期 / 非同期方式を変更すると呼び出し側へ影響するため、初期環境構築で先行して作り込まない。

---

## 11. PostgreSQL Driver（ドライバー）

PostgreSQLへ接続するためのPython Driverは必要となる。

具体的なライブラリ・バージョンは、Python 3.13.x・SQLAlchemy 2.x・PostgreSQL 18.6との組み合わせを確認したうえで、初期環境構築担当者が選定・記録する。

接続確認に必要な最小範囲のみ導入し、DBの同期 / 非同期方式を決める処理まで先行しない。

---

## 12. Alembicの初期構築範囲

Alembicは初期依存関係へ追加する。

ただし、初期環境構築では依存追加までとし、以下のAlembicの初期化・Migration環境の構築等は後続のDB実装Issueで対応する。

- `alembic init`
- `env.py`
- `target_metadata`
- 初回Migration
- 仮テーブル用Migration
- 起動時のMigration自動実行
- `create_all()`

DB設計が確定し、最初のSQLAlchemy Modelを実装するIssueでMigration環境を整備する。

---

## 13. Redisの初期構築範囲

Redis 7.2.xをDocker Composeで起動する。

PythonからRedisへ接続するために必要なClient Libraryは、初期環境構築時に選定・固定する。

初期環境構築で行うのは接続確認まで。

以下は後続Issueで対応する。

- Redis Key設計
- TTL設計
- LLM API Rate Limit
- ユーザー単位の利用回数管理
- エラー時のFallback

---

## 14. 環境変数の管理

Secret（秘密情報）はソースコードへ直接記載しない。

実値を含む `.env` はGit管理対象外とする。

`.env.example` には、

- 変数名
- 必要に応じた説明
- 空値またはダミー値

のみ記載する。

---

### 14.1 Frontend

MVP用Frontend環境変数の見本：

```text
frontend/.env.example
```

各メンバーの実値：

```text
frontend/.env.local
```

FrontendからBrowserへ公開される値には、秘密情報を設定しない。

特に `NEXT_PUBLIC_` の付いた値はBrowser側から参照可能であるため、Secretを含めない。

---

### 14.2 Backend

MVP用Backend環境変数の見本：

```text
backend/.env.example
```

各メンバーの実値：

```text
backend/.env
```

`backend/.env` を読むのは、`docker run` で単体起動する場合のみ。Docker Composeは `backend/.env` を読み込まないため、Composeで起動する場合のSecretは、リポジトリ直下の `.env` またはシェルの環境変数で渡す（詳細は `backend/README.md`）。

初期環境構築では、起動・接続確認に必要な最小限の値のみ用意する。

例：

```text
DATABASE_URL=
REDIS_URL=
APP_ENV=
```

具体的な変数名・形式は、実際のDocker Compose・Backend構成に合わせて決定する。

---

### 14.3 Docker Composeへの環境変数受け渡し

`.env` ファイルの配置だけでなく、

> どのファイルを、どの処理が、どのように読み込むか

を明確にする。

Compose自身が利用する変数と、Container内部へ渡す環境変数は役割が異なるため、設定方法をREADMEへ記載する。

ルート直下の `.env.example` は必須としない。

Docker Compose自体でルート固有の環境変数が必要になった場合のみ追加を検討する。

---

## 15. PoC用環境とMVP本体用環境の分離

PoC用環境はMVP本体とは分離して管理する。

現在のPoC資料は、

```text
docs/poc/
```

配下で管理している。

PoC内部の `.env.example` はPoC専用として扱う。

MVP本体では、

```text
frontend/.env.example
backend/.env.example
```

などを別途作成する。

PoC環境の依存関係や `.env` をMVP本体へそのまま流用しない。

---

## 16. Secret管理

以下の実値はGitへコミットしない。

- OpenRouter API Key
- Firebase関連秘密情報
- Stripe Secret Key
- DB接続情報
- Redis接続情報のSecret
- その他の認証情報

`.gitignore` で、実値入り `.env` 等が追跡されないことを確認する。

PoC用Secretについても同様とする。

---

## 17. Dependency（依存関係）管理

### 17.1 Frontend

Frontendはnpmを利用する。

Git管理：

```text
package.json
package-lock.json
```

再現時：

```bash
npm ci
```

を基本とする。

実際に動作確認したNode.js / npmバージョンをREADME等へ記録する。

---

### 17.2 Backend

Backendは、

```text
pip + requirements.txt
```

を採用する。

PoC環境の `pip freeze` 結果をそのままMVP本体へ流用しない。

初期環境構築用のクリーンなBackend環境で、実際に使用する依存関係を確認して固定する。

主な初期依存候補：

- FastAPI
- Uvicorn
- Pydantic
- SQLAlchemy
- Alembic
- PostgreSQL Driver
- Redis Client
- Ruff
- pytest

具体的なパッケージ・バージョンは初期環境構築時に動作確認し、`requirements.txt` へ反映する。

---

## 18. Mac / Windows間の環境差対策

### 18.1 Docker

Docker / Docker Composeを利用し、Backend・PostgreSQL・Redisの実行環境を統一する。

Windowsでは、

```text
Docker Desktop + WSL2
```

を利用する。

---

### 18.2 Windowsでの作業場所

WindowsではWSL側にRepositoryを配置して作業することを推奨する。

同一Repositoryの `node_modules` 等をWindows側とWSL側で共用しない。

パス・権限・依存関係の差によるトラブルを防ぐ。

---

### 18.3 改行コード

`.gitattributes` を利用し、テキストファイルの改行コードをLFへ統一する。

Mac / Windows間の不要な差分を防ぐ。

PDF等のバイナリファイルは改行変換対象にしない。

---

### 18.4 Editor設定

`.editorconfig` を利用し、

- 文字コード
- 改行
- インデント
- 末尾改行

などの基本設定を統一する。

---

### 18.5 Dev Containers

MVPでは採用しない。

環境差対策は、

- Docker Compose
- `.gitattributes`
- `.editorconfig`
- バージョン固定
- READMEによる手順統一

で対応する。

---

## 19. READMEの役割

READMEは以下の役割で分離する。

### `/README.md`

プロジェクト全体の入口。

主に以下を記載する。

- アプリ概要
- 技術構成概要
- Repository構成
- Frontend / Backendへの案内
- `docs/` への案内
- 全体の起動・停止方法

---

### `/frontend/README.md`

Frontend担当者向け。

主に以下を記載する。

- Node.js / npmのバージョン
- 必要な事前準備
- `npm ci`
- `npm run dev`
- Build
- Lint
- Format
- Test（Vitestの実行方法）
- Frontend環境変数
- Frontend固有の注意事項

---

### `/backend/README.md`

Backend担当者向け。

主に以下を記載する。

- DockerでのBackend起動
- FastAPI
- pip + requirements.txt
- Ruff
- pytest
- PostgreSQL接続確認
- Redis接続確認
- Backend環境変数

Alembicの詳細な利用方法はDB実装時に追記する。

---

## 20. 初期環境構築で作成する主なもの

### Frontend

- Next.js初期プロジェクト
- TypeScript
- Tailwind CSS
- ESLint
- Prettier
- Vitestの初期設定
- `package.json`
- `package-lock.json`
- `.env.example`
- Frontend用README

### Backend

- FastAPI最小構成
- `app/main.py`
- Backend用Dockerfile
- `requirements.txt`
- 必要に応じた `pyproject.toml`
- `.env.example`
- Backend用README
- `/health`

### Repository共通

- `docker-compose.yml`
- `.gitignore`
- `.gitattributes`
- `.editorconfig`
- ルートREADME更新

---

## 21. 初期環境構築の対象外

以下は後続の設計・Issueで対応する。

- ACP固有DBテーブル
- ACP固有SQLAlchemy Model
- DBの関連・制約・Index
- 共通Session管理
- SQLAlchemyの同期 / 非同期方式確定
- FastAPIへのDB Session依存注入
- Repository層
- Alembic初期化
- Migration
- `create_all()`
- ACP業務API
- Pydantic業務Schema
- Firebase認証・認可本実装
- OpenRouter API実通信
- 会話提案AI本実装
- 会話整理AI本実装
- Redis Rate Limit本実装
- Stripe決済
- ACP画面実装
- 本番ログ詳細
- GitHub Actions
- E2Eテスト
- 本格的な機能テストの作成

---

## 22. 初期環境構築の完了条件

以下を満たした時点で、初期環境構築を完了とする。

### Frontend

- 新しいCheckoutからREADMEに従って環境を構築できる
- `npm ci` が成功する
- Frontendをローカル起動できる
- 初期画面をBrowserで表示できる
- Buildが成功する
- ESLintを単独で実行し、成功する
- Prettier等の設定が利用できる
- npm script等からVitestを実行できる
- 最小限のテスト実行が成功する

### Backend

- BackendをDockerで起動できる
- FastAPIの `/health` が `200 OK` を返す
- Ruffを実行できる
- pytestを実行できる

### PostgreSQL

- PostgreSQL 18.6コンテナを起動できる
- Backendコンテナ内のPythonから接続できる
- `SELECT 1` 等の最小疎通確認が成功する

### Redis

- Redis 7.2.xコンテナを起動できる
- Backendコンテナ内のPythonから接続できる
- `PING` が成功する

### 共通

- Firebase / OpenRouter / Stripe等のSecretがなくても、上記の初期環境を起動できる
- `.env.example` が適切な場所に存在する
- 実値入り `.env` がGit管理対象外になっている
- `.gitattributes` が設定されている
- `.editorconfig` が設定されている
- READMEのみで他メンバーが環境を再現できる
- Mac / Windowsでの確認結果と未確認事項が記録されている
- ACP固有実装へ先行していない

---

## 23. 初期環境構築後の進め方

初期環境構築完了後、詳細設計とIssueに基づいて各機能実装へ進む。

例：

```text
初期環境構築
↓
DB設計確定
↓
SQLAlchemy Model / Alembic
↓
認証・認可
↓
各機能API
↓
Frontend機能実装
↓
AI連携
↓
決済
↓
統合・テスト
```

実際の順序は、Issue間の依存関係・優先度・担当状況に基づいて調整する。

---

## 24. 今回の重要方針

初期環境構築では、

> **今後の実装に必要な共通基盤だけを作る**

ことを重視する。

詳細設計が未完成のACP固有機能まで先行実装しない。

特に、

- DBモデル
- Session管理
- Migration
- 認証・認可
- AI連携
- 業務API

などは、設計確定後のIssueへ分離する。

一方で、

- Frontend / Backendの起動
- Docker Compose
- PostgreSQL / Redisの疎通
- 依存管理
- OS差対策
- README整備

など、詳細設計へ依存しない共通基盤は先行して構築する。

これにより、リーダーの設計書完成待ちによって他メンバーの作業が停止することを避け、設計と初期環境構築を並行して進める。
