# 技術構成

## 1. 目的

本資料では、ACP支援アプリMVPにおけるシステム全体の技術構成と、
Frontend（フロントエンド）・Backend（バックエンド）・Database（データベース）・外部サービス間の接続関係を整理する。

詳細なAPI仕様・DB仕様・画面仕様については、それぞれの設計書で管理する。

---

## 2. 全体構成

本アプリは、Frontend（フロントエンド）とBackend（バックエンド）を分離する構成とする。

```text
ユーザー
  ↓
Browser（ブラウザ）
  ↓
Next.js
Frontend（フロントエンド）
  ↓
FastAPI
Backend（バックエンド）
  ├── PostgreSQL
  │   Database（データベース）
  │
  ├── Redis
  │   Rate Limit / KVS
  │
  ├── Firebase Authentication
  │   Authentication（認証）
  │
  ├── OpenRouter API
  │   LLM
  │
  └── Stripe
      Payment（決済）
```

FrontendからBackendへHTTP APIで通信する。

MVPではBFF（Backend for Frontend）等の中間レイヤーは追加せず、
Next.jsからFastAPIへ直接API通信する構成とする。

短期間のMVP開発で必要以上に構成を複雑化せず、
FastAPIをBackendの責務境界として扱う。

---

## 3. 実行環境

Frontendはホスト環境で起動し、
Backend・PostgreSQL・RedisはDocker Composeで管理する。

```text
Host（ホスト環境）

└── Frontend
    └── Next.js

Docker Compose

├── Backend
│   └── FastAPI
│
├── Database
│   └── PostgreSQL 18.6
│
└── Rate Limit / KVS
    └── Redis 7.2.x
```

FrontendはMVPではDocker化しない。

---

## 4. Frontend（フロントエンド）

### 使用技術

- Next.js 16.x
- TypeScript
- Tailwind CSS
- Node.js 24 LTS
- npm
- Firebase JS SDK
- Vitest
- ESLint
- Prettier

### 主な責務

Frontendは主に以下を担当する。

- 画面表示
- ユーザー操作の受付
- 入力値の保持
- FastAPIへのAPI通信
- Firebase Authenticationによるログイン・アカウント作成
- Firebase ID Tokenの取得
- APIレスポンスの表示
- 画面状態・一時的なUI状態の管理

Frontendのみで認可を完結させない。

ログイン状態の表示制御はFrontendでも行うが、
データへのアクセス権限はBackend側でも必ず確認する。

---

## 5. Backend（バックエンド）

### 使用技術

- Python 3.13.x
- FastAPI 0.141.x
- Pydantic 2.x
- SQLAlchemy 2.x
- Alembic
- firebase-admin
- Ruff
- pytest

### 主な責務

Backendは主に以下を担当する。

- APIの提供
- Request / ResponseのValidation（入力・出力検証）
- Firebase ID Tokenの検証
- Authentication（認証）
- Authorization（認可）
- PostgreSQLへのデータ保存・取得
- Redisを利用したRate Limit（レート制限）
- OpenRouter APIへのLLMリクエスト
- Stripeとの決済連携
- Application Log（アプリケーションログ）
- エラーハンドリング
- センシティブ情報を含む処理の境界管理

Frontendから受け取ったFirebase ID TokenをBackend側でも検証し、
ログインユーザーに紐づくデータのみ操作できるようにする。

---

## 6. Database（データベース）

### 使用技術

- PostgreSQL 18.6
- SQLAlchemy 2.x
- Alembic

PostgreSQLは主に以下の永続データを管理する。

- アプリ利用者に紐づくデータ
- ACP対象となる本人情報
- ACPテーマ・小項目／STEP
- 途中会話・正式な会話記録
- 「大切なことば」
- 家族の気づき
- その他MVPで必要となる業務データ

DB構造の詳細は `database-design.md（DB設計）` で管理する。

---

## 7. Authentication / Authorization（認証・認可）

Authentication（認証）にはFirebase Authenticationを利用する。

### Frontend

Firebase JS SDKを利用し、

- アカウント作成
- ログイン
- Firebase ID Token取得

を行う。

### Backend

firebase-adminを利用し、
Frontendから送信されたFirebase ID Tokenを検証する。

認証済みユーザーについても、
リクエスト対象データが、ログインユーザーに紐づくデータであることをBackend側で確認する。

```text
Frontend
↓
Firebase ID Token付きでAPI Request

FastAPI
↓
firebase-adminでToken検証
↓
ログインユーザー特定
↓
対象データへのアクセス権限確認
↓
処理実行
```

Frontend上の表示制御だけを認可の根拠にはしない。

---

## 8. OpenRouter API / LLM

LLMへのアクセスにはOpenRouter APIを利用する。

主な利用箇所：

- 会話提案AI
- 会話整理AI

使用モデルはPoC結果をもとに決定する。会話整理AIは、PoCで採用したOpenRouter経由の `openai/gpt-5-nano` と、再検証済みのSystem Promptを使用する。会話提案AIの使用モデルは、会話提案AIのPoC・採用判断に従う。

### 会話提案AI

主に以下を入力として扱う。

- theme（テーマ）
- selected_item（選択した小項目／STEP）
- trigger（今回のきっかけ・任意）
- past_words（過去の「大切なことば」1件・任意）

家族が本人へ自然に話しかけるための提案を生成する。

### 会話整理AI

主に以下を入力として扱う。

- theme（テーマ）
- selected_item（選択した小項目／STEP）
- conversation_note（会話後の振り返り原文）

本人が話したこと・家族の気づき・AIでは判断できない内容を整理する。

AIの出力をそのまま正式記録とはせず、
家族による確認・修正を経て保存する。

---

## 9. Redis

### 使用技術

- Redis 7.2.x

MVPにおける主用途は、
OpenRouter経由のLLM APIへの過剰リクエストを防ぐRate Limit（レート制限）とする。

会話提案AI・会話整理AIの2APIに、認証ユーザー単位で共通のレート制限を適用する。
対象・回数・方式・超過時の応答は、確定済みの[API設計12.3節](api-design.md)に従う。

---

## 10. Stripe

Payment（決済）にはStripeを利用する。

BootCampのMUST要件を満たすことを目的とし、
MVPでは決済機能を必要最小限の範囲に限定する。

無料プラン1名・つなぐプラス最大3名を提供し、総額500円／1年間、JPY・カードのホスト型Checkoutによる単発購入とする。自動更新・期間内延長購入・返金連携はMVP対象外。テスト用カードで検証する。 テスト決済では税計算を追加せず総額500円に固定し、カード入力に限定する。Apple Pay・Google Pay・LinkはStripe側で無効化し、設定とCheckout表示を確認する。設定方針はAPI17.2.4、確認観点はテスト設計3.1に従う。

本人登録済みを購入の前提とし、Backendが購入条件・支払いを確認し、Webhookでも利用資格と期間を反映する。成功イベント生成日時を期間起点として固定し、二重購入・二重反映を防ぐ。Frontendの成功画面だけで有料化しない。無料対象・期限による各操作の利用可否はBackendでも確認する。

業務ルールは[要件定義5.1節](requirements.md)、画面は[画面設計6.21節](screen-design.md)、5 API・既存APIの追加契約・3種類のWebhook・復旧は[API設計17章](api-design.md)、3テーブル・制約・ロック順序は[DB設計16章](database-design.md)へ担当者承認済みとして反映した。復旧はWebhook再送・画面再確認・開発者手順を用い、新規キュー基盤・専用管理画面は追加しない。

#43の決定事項・検討内容は[決済MVP仕様案](payment/payment-mvp-spec.md)に整理する。関連する契約の検討記録・影響整理・比較調査の入口は[決済資料一覧](payment/README.md)とする。更新方針は自動更新なし・有効期間終了後の再購入とし、画面ID・戻り先・共通エラーまで採用済み。開発・検証環境に関する案内は利用者向け画面に表示せず、Stripeテストモードでの検証結果は発表資料・検証記録で扱う。決済要件に対する設計・検証項目は決済の受け渡し資料へ反映済み。採用済み契約のチームレビュー結果は#43のPRの承認・指摘対応に記録し、実装へ引き継ぐ。環境ごとの設定値の取得・接続試験は後続作業であり、採用は実装・実接続試験の完了を意味しない。

---

## 11. Logging（ログ）

Backendでは以下を利用する。

- HTTP Access Log・Application Logとも：Python標準 logging（Uvicorn標準のアクセスログは、生のURL・クエリを含むため使用しない）
- FastAPI Middlewareでrequest_id等を付与

開発環境と本番環境で、
環境変数によりログレベル・出力内容を切り替える。

以下の情報は原則ログへ出力しない。

- 本人の発言内容
- 家族の補足内容
- LLMへ送信するプロンプト全文
- Firebase ID Token
- APIキー
- Stripe等の秘密情報
- その他個人を直接特定できる情報

ログ設計の詳細は[ログ設計](logging-design.md)で管理する。

---

## 12. Security（セキュリティ）

MVPでは以下を基本方針とする。

### XSS

- React / Next.js標準のエスケープを利用する
- ユーザー入力をHTMLとして直接描画しない
- `dangerouslySetInnerHTML` は原則使用しない

### SQL Injection

- SQLAlchemyを利用する
- 文字列結合によるSQL生成を避ける
- ORM / Parameter Binding（パラメータバインド）を基本とする

### Secret管理

以下はソースコードへ直接記載しない。

- OpenRouter API Key
- Firebase関連秘密情報
- Stripe Secret Key
- DB接続情報
- その他の秘密情報

環境変数で管理し、
実値を含む `.env` はGit管理対象外とする。

セキュリティ設計の詳細は[セキュリティ設計](security-design.md)で管理する。

---

## 13. CI（継続的インテグレーション）

CIにはGitHub Actionsを利用する。

初期環境構築後、本格的な機能実装に先立って、以下の自動化を整備する。
CIは各実装の完了確認に用いる基盤とし、ローカルの設計・実装は並行して開始できる。開発当時の導入時期と受け渡しは、元の非公開チームリポジトリで管理した。

Frontend：

- Lint
- Format Check
- Type Check
- Unit Test
- Build

Backend：

- Ruff
- pytest

CIの詳細は初期環境構築とは別Issueで対応する。

---

## 14. Hosting（ホスティング）

MVPではデプロイ先を確定しない。

AWS等へのデプロイはADVANCED要件として扱い、
MVP完成後に余力がある場合に検討する。

そのため、初期環境構築ではローカル開発環境の再現性を優先する。

---

## 15. MVPで採用しない構成

MVPでは以下を採用しない。

- BFF（Backend for Frontend）
- Dev Containers
- Zustand等の追加グローバル状態管理ライブラリ
- Playwright等によるE2E自動テスト
- 不要な中間サービス・レイヤー
- 本番運用を前提とした高度なログ基盤

必要性が明確になった場合のみ、将来的な拡張として検討する。

TanStack Queryはサーバー状態の管理として別に扱い、APIから取得するサーバー状態の管理が複雑になった場合は、MVP中でも必要性に応じて追加を検討する。

---

## 16. 構成方針まとめ

本MVPでは、

```text
Next.js
↓
FastAPI
↓
PostgreSQL / Redis / External Services
```

というシンプルな構成を基本とする。

FrontendとBackendの責務を分離し、
認証・認可・データ操作・LLM・決済等のBackend処理はFastAPIを境界として管理する。

短期間でのMVP完成を優先し、
明確な必要性のない技術・レイヤーは追加しない。

## この資料の役割

`tech-stack.md（技術選定）` が、

> **なぜこの技術を選んだか**

なのに対して、

`system-architecture.md（技術構成）` は、

> **それらをどう組み合わせるか**

を担当します。

なので重複する部分はありますが、意図的です。
