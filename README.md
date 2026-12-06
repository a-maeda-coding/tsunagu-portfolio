# つなぐ — 人生会議（ACP）支援Webアプリ

「つなぐ」は、人生会議（ACP）を家族との日常的な対話から支援するWebアプリです。

人生会議とは、本人が大切にしていることや将来の医療・ケアについて、家族や身近な人などと繰り返し話し合う取り組みです。

本アプリでは、AIが会話のきっかけを提案し、会話後の振り返りを「大切なことば」と「あなたの気づき」に分けて整理します。AIに本人の意思決定や医療判断を任せず、利用者が内容を確認・修正してから正式保存する設計としました。

会話内容の途中保存・再開、過去の記録の閲覧、テーマ別の絞り込みにも対応しています。本人との実際の対話はアプリ外で行います。

## ポートフォリオ公開について

本アプリは、Webエンジニア養成スクールの最終課題として、5名のチームで8週間かけて制作した成果物です。

本リポジトリは、チーム制作物を個人のポートフォリオとして公開するために再構成したものです。元の非公開チームリポジトリのコミット履歴、作業ブランチ、リモート設定は含まれていません。

ソースコードと設計資料はチームで制作したものです。以下に、私自身が担当した範囲を記載します。

文書中のIssue・Pull Request番号は、元の非公開チームリポジトリでの開発記録を示しています。本公開リポジトリのIssue・Pull Requestとは対応せず、元リポジトリへの直接リンクも含めていません。

## 画面と主な機能

> 掲載している人物・会話・記録は、すべて架空のデモデータです。

### トップ・本人ホーム

トップ画面では、人生会議（ACP）と本アプリの役割、利用時の注意事項を説明しています。

ログイン後は、対話する本人ごとにホーム画面を分けています。最近の「大切なことば」や途中保存した会話を確認し、新しい会話や過去の記録へ進めます。

| トップ画面                                                                                   | 本人ホーム                                                                          |
| -------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| <img src="docs/images/screenshots/01-landing-page.png" alt="つなぐのトップ画面" width="320"> | <img src="docs/images/screenshots/02-person-home.png" alt="本人ホーム" width="320"> |

### テーマ・会話の方向性を選ぶ

6つのテーマから今回話してみたいテーマを選び、日常の中で話しやすい方向から会話を始めます。

一部のテーマでは「会話の方向性」を選択します。「重い病気になったときに大切にしたいこと」と「信頼できる人・伝えておきたいこと」では、会話を少しずつ深めるためのSTEPを選択します。

以下の「会話の方向性を選択」は、テーマ「大切にしていること・自分らしさ」を選んだ場合の画面です。

STEPは完了状況や進捗率を表すものではなく、すべてのSTEPを順番に実施することも求めません。

| テーマ選択                                                                                    | 会話の方向性を選択                                                                                 |
| --------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| <img src="docs/images/screenshots/03-topic-selection.png" alt="会話テーマの選択" width="320"> | <img src="docs/images/screenshots/04-subtopic-selection.png" alt="会話の方向性の選択" width="320"> |

#### STEP選択

「重い病気になったときに大切にしたいこと」を選択した場合の画面です。初めて話すときはSTEP1を案内し、その後は本人との会話の流れに合わせて選べます。

<p align="center">
  <img src="docs/images/screenshots/05-step-selection.png" alt="重い病気になったときに大切にしたいことのSTEP選択" width="320">
</p>

### 会話のきっかけをつくる

選択したテーマや項目に応じて、AIが「おすすめの話しかけ方」と「次の一歩」を提案します。本人との実際の会話はアプリ外で行います。

AIは本人の意思や医療判断を決めるものではなく、家族が対話を始めるための補助として利用します。

<p align="center">
  <img src="docs/images/screenshots/08-ai-conversation-suggestions.png" alt="AIによる会話のきっかけの提案" width="320">
</p>

<details>
<summary>過去の「大切なことば」を会話のきっかけにする画面を見る</summary>

同じ本人・同じテーマに関連する過去の「大切なことば」がある場合は、任意で1件選択できます。過去の発言を現在の意思とは断定せず、今の気持ちを改めて確認するための会話材料として使用します。

<p align="center">
  <img src="docs/images/screenshots/06-past-important-words-selection.png" alt="過去の大切なことばの選択" width="320">
</p>

</details>

<details>
<summary>今回のきっかけを入力する画面を見る</summary>

今回このテーマについて話してみようと思った背景や出来事がある場合に、任意で入力できます。

<p align="center">
  <img src="docs/images/screenshots/07-conversation-trigger-input.png" alt="今回の会話のきっかけの入力" width="320">
</p>

</details>

### 振り返りを整理・確認する

本人との会話後に振り返りを入力すると、AIが「大切なことば」と「あなたの気づき」の候補に整理します。

AIの整理結果は自動的に正式保存されません。利用者が元の振り返りと照らして内容と分類を確認・修正し、保存対象を選んでから最終確認を行います。

<details>
<summary>振り返りを入力する画面を見る</summary>

<p align="center">
  <img src="docs/images/screenshots/09-reflection-input.png" alt="会話後の振り返り入力" width="320">
</p>

</details>

<details>
<summary>AI整理結果を確認・修正する画面を見る</summary>

<p align="center">
  <img src="docs/images/screenshots/10-ai-summary-review-edit.png" alt="AI整理結果の確認と修正" width="320">
</p>

</details>

<details>
<summary>正式保存前の最終確認画面を見る</summary>

<p align="center">
  <img src="docs/images/screenshots/11-final-review.png" alt="記録を正式保存する前の最終確認" width="320">
</p>

</details>

### 過去の記録を振り返る

本人ごとに正式保存した記録を新しい順に表示し、6つのテーマで絞り込めます。「大切なことば」がない記録も、本人との対話の履歴として確認できます。

<p align="center">
  <img src="docs/images/screenshots/12-record-list.png" alt="正式保存した記録の一覧" width="320">
</p>

<details>
<summary>記録の詳細画面を見る</summary>

記録ごとに「大切なことば」「あなたの気づき」「振り返り原文」「当時のAI会話提案」を確認できます。

<p align="center">
  <img src="docs/images/screenshots/13-record-detail.png" alt="正式保存した記録の詳細" width="320">
</p>

</details>

### プラン管理

無料プランでは1名、つなぐプラスでは最大3名まで本人を登録できます。有料プランの購入にはStripe Checkoutを使用し、Webhookの署名検証、決済結果の照合、利用資格の管理をBackendで行います。

<p align="center">
  <img src="docs/images/screenshots/14-plan-selection.png" alt="プランの選択と利用状況の確認" width="320">
</p>

## 開発体制

| 項目     | 内容                                                  |
| -------- | ----------------------------------------------------- |
| 開発人数 | 5名                                                   |
| 開発期間 | 8週間                                                 |
| 開発形態 | チーム開発                                            |
| 主な役割 | チームリーダー、設計、Frontend、Backend、データベース |

## 担当・役割

### チームリーダー・設計

5名のチームリーダーとして、企画、要件定義、MVP範囲の策定、画面・API・DBなどの設計を担当しました。

Issueの分解、担当・期限・依存関係の整理、進捗管理、レビュー調整も行いました。

### Frontend

Next.js・TypeScriptを用いて、主に以下を実装しました。

- 会話メモの途中保存・再開・破棄
- プラン管理画面
- 無料で記録する対象者の選択
- 購入導線
- 記録一覧のテーマ別絞り込み
- 関連する画面テスト

通信失敗時にも入力内容を保持する処理や、保存要求が競合した場合の対策にも取り組みました。

### Backend

FastAPIを用いて、主に以下を実装しました。

- Stripe Checkoutによる決済
- Webhookの署名検証
- 決済結果の照合・復旧
- 利用資格の管理
- プランに応じた本人管理・会話機能の操作制限

Webhookの再送や同時操作による二重反映を防ぐ処理も実装しました。決済機能はStripeのテストモードで動作確認しています。

### データベース

本人情報、途中会話、正式記録などのDB設計資料を整備し、利用者ごとのデータ分離、保存、取消の方針を定義しました。

実装では、決済・利用資格関連のテーブルとマイグレーションを担当しました。行ロックやユニーク制約を使用し、同時操作による競合やデータの重複を防いでいます。

## 主な機能

- Firebase Authenticationを利用した会員登録・ログイン
- 対話する本人のプロフィール登録・選択
- 6テーマから選ぶ会話のきっかけ
- AIによる会話前の話しかけ方の提案
- 会話後の振り返り入力とAIによる整理
- 利用者による整理結果の確認・修正・正式保存
- 会話メモの途中保存・再開・破棄
- 正式記録の一覧・詳細表示・テーマ別絞り込み
- 無料プランとStripe Checkoutを利用した有料プラン管理

## 主な技術

| 領域           | 技術                                                   |
| -------------- | ------------------------------------------------------ |
| Frontend       | Next.js 16、React、TypeScript、Tailwind CSS            |
| Backend        | Python 3.13、FastAPI、Pydantic、SQLAlchemy、Alembic    |
| Database / KVS | PostgreSQL、Redis                                      |
| Authentication | Firebase Authentication                                |
| AI             | OpenRouter API                                         |
| Payment        | Stripe Checkout、Stripe Webhook                        |
| Development    | Docker、Docker Compose                                 |
| Test / Quality | Vitest、pytest、ESLint、Prettier、Ruff、GitHub Actions |

## 公開版に関する注意

- 本アプリは現在デプロイしていません。
- Firebase、OpenRouter、Stripeなどの認証情報・Secretは本リポジトリに含めていません。
- Stripe決済はテストモードでのみ確認しています。
- デモや動作確認には架空のデータのみを使用してください。
- 実在する本人・家族の情報や、実際のACPの会話内容を入力しないでください。OpenRouter側でAIの入出力ログを記録する設定のため、動作確認には必ず架空のデータを使用してください。

## ディレクトリ構成

```text
.
├── frontend/          # Frontend（Next.js）
├── backend/           # Backend（FastAPI）
├── docker-compose.yml # Backend・PostgreSQL・Redisの起動設定
└── docs/              # 要件・設計・開発方針、PoC
```

## 開発の始め方

初期環境構築は、[開発環境構築方針](./docs/development/development-environment.md)を入口に、「技術選定」「技術構成」を併せて確認してください。

### 全体の起動・停止

Backend・PostgreSQL・Redisは、リポジトリのルートにある`docker-compose.yml`でまとめて起動します。Frontendはホスト環境で別途起動します。

```bash
# Backend・PostgreSQL・Redisを起動
docker compose up -d --build

# 停止(データは保持される)
docker compose down

# 停止 + Volumeも削除(データを初期化する場合)
docker compose down -v
```

Frontendは別のターミナルで以下を実行します。

```bash
cd frontend
cp .env.example .env.local
npm ci
npm run dev
```

`cp .env.example .env.local`は、環境変数の見本をコピーして`frontend/.env.local`を作る操作です（PowerShellでも同じコマンドで動きます）。APIの接続先（`NEXT_PUBLIC_API_BASE_URL`）の既定値が入ります。Firebaseの値は、下記「環境変数と外部サービス」を参照してください。

起動後、Frontendは`http://localhost:3000`、Backendは`http://localhost:8000`(`/health`・`/docs`)で確認できます。

初回は、Composeの起動後に以下も実行します。テーブルを作成し、固定マスタと開発用の架空データを投入します（詳細は[Backend README](./backend/README.md)）。

```bash
docker compose exec backend alembic upgrade head
docker compose exec backend python -m scripts.seed all
```

### 環境変数と外部サービス

実際の値（Secret）は、リポジトリに**含めません**（コミット・Issue・PR・チャットへ貼らない）。見本は各`.env.example`にあり、実値は次の場所に置きます。いずれもGit管理対象外です。

| 対象                      | 実値を置く場所                                                          | 主な項目                                                                              |
| ------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Backend（Docker Compose） | リポジトリ直下の`.env`（Composeが自動で読み込む）またはシェルの環境変数 | `FIREBASE_SERVICE_ACCOUNT_JSON`、`OPENROUTER_API_KEY`・`OPENROUTER_MODEL`、`STRIPE_*` |
| Frontend                  | `frontend/.env.local`                                                   | `NEXT_PUBLIC_API_BASE_URL`、`NEXT_PUBLIC_FIREBASE_*`（Firebaseのウェブアプリ設定）    |

- Docker Composeは`backend/.env`を読み込みません。`backend/.env`は、`docker run`で単体起動する場合だけ使います。
- 各変数の意味・未設定時の動作は[Backend README](./backend/README.md)の「環境変数」、Frontendは[Frontend README](./frontend/README.md)を参照してください。
- 外部サービスの設定がなくても、Backendは起動し`/health`で確認できます。次の機能は、対応する設定がないと使えません。

| 機能                                | 必要な外部サービス      | 設定がない場合                                                                                                                                                                                |
| ----------------------------------- | ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ログイン・会員登録・認証が必要なAPI | Firebase Authentication | Backend：認証が必要なAPIは500を返す。Frontend：画面は表示されるが、ログイン・会員登録は失敗する（ログインでは「ログインに失敗しました」、会員登録では「会員登録に失敗しました」と表示される） |
| 会話提案AI・会話整理AI              | OpenRouter              | AIの呼び出し時にエラー                                                                                                                                                                        |
| 有料プランの購入                    | Stripe（test mode）     | 購入APIの呼び出し時に500                                                                                                                                                                      |

### 動作確認済みの環境

| 環境                    | 確認状況                                                                                                                                                        |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Windows(Docker Desktop) | 確認済み。`docker compose up -d --build`での起動、PostgreSQL/Redisへの疎通、`docker compose down`でのデータ保持、`docker compose down -v`でのデータ初期化を確認 |
| Mac                     | `docker compose down -v`によるVolume初期化は個別の確認記録なし                                                                                                  |

### テストの実行

| 対象     | コマンド                                                             | 補足                                                                                         |
| -------- | -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Backend  | `bash backend/scripts/run_isolated_tests.sh`（リポジトリ直下で実行） | 分離したPostgreSQL・Redisを起動してmigrationし、全テストを実行する。開発用のDBには影響しない |
| Frontend | `cd frontend`のあと`npm test`（Vitest）、`npm run lint`              |                                                                                              |

実行結果・確認済みの範囲は[MVP受入記録](./docs/design/mvp-acceptance.md)にまとめています。

### 各技術領域の詳細

- [Frontend README](./frontend/README.md)：Frontendのセットアップ・実行方法・最低限の命名ルール。
- [Backend README](./backend/README.md)：Backendのセットアップ・実行方法・PostgreSQL/Redis疎通確認・最低限の命名ルール。

Frontend／Backend READMEはセットアップ・実行方法の入口とし、詳細仕様は下記の各設計書を正本とします。

## 現行資料（MVP本体の正本）

初期環境構築やMVP本体の設計・実装では、以下を要件・設計・開発方針の正本として参照し、詳細は各資料を確認してください。PoCは現行仕様ではありません。未確定事項は実装者だけで推測せず、各資料を確認して共有し、後続の設計・Issueで決定します。

### 開発方針（Development）

`docs/development/` では、採用技術と開発環境構築の方針を管理します。

- [技術選定](./docs/development/tech-stack.md)：何を使うか・なぜ使うか。採用技術、選定理由、依存管理などの方針。
- [開発環境構築方針](./docs/development/development-environment.md)：環境構築のメイン資料。実行環境、接続経路、環境変数、OS差対策、初期構築の対象・対象外・完了条件。
- [ディレクトリ構成・配置ルール](./docs/development/directory-structure.md)：Frontend／Backendの配置・責務の正本。既存の構成と、機能実装時に追加する配置先を区別する。

### プロダクト・要件（Design）

- [PRD](./docs/design/PRD.md)：なぜ作るのか、誰のどんな課題を解決するのか。プロダクトの方向性、MVPスコープ、ACPガードレール。
- [要件定義](./docs/design/requirements.md)：システムが満たす機能・非機能・データ・外部連携要件、MUST要件、制約・リスク。

### システム・詳細設計（Design）

- [技術構成](./docs/design/system-architecture.md)：各技術がどのようにつながるか。Frontend・Backend・DB・外部サービスの役割と、ホスト／Docker Composeの構成。
- [画面設計](./docs/design/screen-design.md)：画面仕様・入力・状態・遷移の正本。
- [API設計](./docs/design/api-design.md)：Backend API契約の正本。
- [DB設計](./docs/design/database-design.md)：DB構造・制約・固定マスタの正本。
- [テスト設計](./docs/design/test-design.md)：MVPのテスト方針・主要な確認範囲・実行手順。
- [MVP受入記録](./docs/design/mvp-acceptance.md)：MUST要件・LLM品質・自動テスト・Stripe・重大な既知不具合について、#74で確認した結果・証跡・残課題の集約先。
- [ログ設計](./docs/design/logging-design.md)：開発／本番のログ出し分け、request_id、機微情報の出力禁止とMVPのログ方針。
- [セキュリティ設計](./docs/design/security-design.md)：認証・認可、XSS／SQL Injection対策、機密・機微情報保護、LLM連携等のセキュリティ方針。
- [最新版ワイヤーフレーム](./docs/design/wireframes/acp-mvp-wireframe-latest.pdf)：アプリ全体の画面仕様を視覚化した補助資料。画面仕様の正本は上記の画面設計（`screen-design.md`）とし、アプリ全体のワイヤーフレームの参照先は本PDFとする。決済追加分の参考PDFは下記の決済資料一覧から参照する。

### 決済の設計・検討資料

`docs/design/payment/` に、決済MVPの決定事項・技術契約の検討記録・既存機能への影響・更新方式の比較調査をまとめています。[決済資料一覧](./docs/design/payment/README.md)を入口に参照してください。採用済み方針と検討案を区別し、確定した内容は上記の画面・API・DB等の正本へ反映します。

## 検証・実験資料（PoC）

`docs/poc/` は検証・実験用資料を管理する領域です。MVP本体の正式設計資料とは区別し、PoCブランチの内容をMVPへ自動的にすべて採用する前提にはしません。採用する検証結果は、現行設計書へ反映して初めて現行仕様として扱います。

公開版には、現在のスナップショットに収録されているPoC資料のみを含めています。元の非公開チームリポジトリだけに存在する作業ブランチや評価資料は含めていません。

### 会話提案AI PoC

- [システムプロンプト](./docs/poc/conversation-suggestion/system-prompt.md)
- [テストケース](./docs/poc/conversation-suggestion/test-cases.md)
- [本体統合後の品質確認（Issue #63）](./docs/poc/conversation-suggestion/production-verification.md)

### 会話整理AI PoC

会話整理AIについては、本体のコードに組み込んだ後の品質確認記録のみを収録しています。

- [本体組み込み後の品質確認（Issue #74）](./docs/poc/conversation-organization/production-verification.md)

## ライセンス

本リポジトリには、オープンソースライセンスを付与していません。ポートフォリオとしての公開に関するチーム合意は、第三者によるソースコード・設計資料の再利用許諾を意味するものではありません。
