# Frontend

ACP支援アプリMVPのフロントエンドを配置するディレクトリです。画面表示・利用者操作・Firebase認証・Backend APIとの通信を担当します。

初期環境構築が完了し、以下の技術で開発を開始できる状態です。バージョン等の詳細は[技術選定](../docs/development/tech-stack.md)・[技術構成](../docs/design/system-architecture.md)を参照してください。

## 技術スタック

| 種別               | 設計上の採用技術                           |
| ------------------ | ------------------------------------------ |
| 言語               | TypeScript                                 |
| フレームワーク     | Next.js 16.x（App Router）／React          |
| スタイリング       | Tailwind CSS                               |
| 状態管理           | React標準のstate／Context                  |
| 実行環境・依存管理 | Node.js 24 LTS／npm                        |
| 認証               | Firebase Authentication／Firebase JS SDK   |
| 単体テスト         | Vitest                                     |
| Lint／Format       | ESLint／Prettier                           |
| 型チェック         | TypeScript（`npm run build` 実行時に確認） |

詳細は[技術選定](../docs/development/tech-stack.md)・[技術構成](../docs/design/system-architecture.md)を参照してください。TanStack Queryはサーバー状態管理が複雑になった場合の検討候補であり、導入済みではありません。ZustandはMVPで採用せず、E2E自動テストはMVP対象外です。

## 前提

- FrontendはDocker化せず、ホスト環境で起動する方針です。Backendとは分離し、Next.jsからFastAPIへ直接API通信します。
- Node.jsは24 LTSが共通方針です。動作確認済みのNode.js・npmバージョンは、下記「セットアップ」を参照してください。
- Backend・PostgreSQL・Redisを利用する実行環境は[Backend README](../backend/README.md)と開発環境構築方針を参照してください。

## セットアップ

### 依存関係のインストール

```bash
npm ci
```

`package-lock.json`をもとに、全メンバーが同じバージョンの依存関係を再現できます。

### 動作確認済みのバージョン

| ツール  | バージョン |
| ------- | ---------- |
| Node.js | v24.15.0   |
| npm     | 11.12.1    |

### 環境変数

見本は `frontend/.env.example`、各メンバーの実値は `frontend/.env.local` に置きます(Git管理対象外)。Backend APIのBase URL(`NEXT_PUBLIC_API_BASE_URL`)と、Firebase AuthenticationのWeb設定(`NEXT_PUBLIC_FIREBASE_*`、#55)を設定します。Firebaseの値はFirebaseコンソールの「プロジェクトの設定」→「マイアプリ」で確認できます。未設定のままでは会員登録・ログイン画面でFirebaseを初期化できません。必要な変数は、各機能実装Issueで追記します。

### 起動

```bash
npm run dev
```

`http://localhost:3000` でブラウザから初期画面を確認できます。

## 開発・テスト・チェック

| 操作              | コマンド               |
| ----------------- | ---------------------- |
| 開発サーバー起動  | `npm run dev`          |
| 本番Build         | `npm run build`        |
| 本番起動(Build後) | `npm run start`        |
| Lint              | `npm run lint`         |
| Format(整形)      | `npm run format`       |
| Format確認のみ    | `npm run format:check` |
| 単体テスト        | `npm run test`         |

型チェックは `npm run build` 実行時に行われます(現時点で独立したscriptはありません)。

単体テストはテストコードを作成して実施し、主要なValidation・表示分岐・APIへ渡す値の組み立て等を優先します。主要導線の大枠テストは品質・LLM担当を中心に手動シナリオを具体化し、実装後に実施します。E2E自動テストと区別し、Playwright／Cypressを必須にしません。カバレッジ数値目標は設けません。詳細は[テスト設計](../docs/design/test-design.md)に従います。

### Frontend CI

`main` 向けPRまたは`main`へのpushで `frontend/**` または `.github/workflows/frontend-ci.yml` を変更すると、GitHub Actionsの `Frontend CI` が実行されます。Node.js 24で `npm ci` を行い、上表の `lint`、`format:check`、`test`、`build` を順に実行します。型チェックは `build` に含まれます。アプリのSecretは設定・参照しません。

ローカルでも同じチェックを再実行できます。

```bash
cd frontend
npm ci
npm run lint
npm run format:check
npm run test
npm run build
```

PRの **Checks** タブで `Frontend CI / frontend` の結果を確認します。失敗した場合は該当するステップを確認し、上記のコマンドで再現・修正してから再実行します。Frontend以外のみを変更したPRでは、このworkflowは実行されません。

## ディレクトリ構成

現在存在する構成：

```text
frontend/
├── README.md
├── .env.example
├── .prettierrc.json
├── .prettierignore
├── eslint.config.mjs
├── next.config.ts
├── package.json
├── package-lock.json
├── postcss.config.mjs
├── tsconfig.json
├── vitest.config.mts
├── vitest.setup.ts
├── public/
└── src/
    ├── app/
    │   ├── favicon.ico
    │   ├── globals.css
    │   ├── layout.tsx
    │   ├── page.tsx
    │   ├── providers.tsx
    │   ├── about/page.tsx
    │   ├── conversation/
    │   │   ├── layout.tsx
    │   │   ├── trigger/page.tsx
    │   │   ├── proposal/page.tsx
    │   │   ├── review/page.tsx
    │   │   ├── confirmation/page.tsx
    │   │   └── complete/page.tsx
    │   ├── home/page.tsx
    │   ├── login/page.tsx
    │   ├── persons/page.tsx
    │   ├── persons/edit/page.tsx
    │   ├── persons/new/page.tsx
    │   ├── persons/select/page.tsx
    │   ├── plan/page.tsx
    │   ├── records/page.tsx
    │   ├── records/[recordId]/page.tsx
    │   └── signup/page.tsx
    ├── features/
    │   ├── auth/
    │   ├── conversation-organization/
    │   ├── conversation-preparation/
    │   ├── conversation-proposal/
    │   ├── conversation-records/
    │   ├── conversation-session/
    │   ├── payments/
    │   └── persons/
    ├── lib/
    │   ├── api-client.ts
    │   └── firebase.ts
    ├── types/
    │   └── api/
    └── example.test.ts
```

`example.test.ts` はVitestの動作確認用の最小限のテストです。機能実装時に、対応するテストへ置き換え・追加していきます。機能固有処理・共通UI・通信・型・テストの配置は[ディレクトリ構成・配置ルール](../docs/development/directory-structure.md)を正本とし、`features/` 等は中身を実装するIssueで追加します。

## 命名・実装時の基本ルール

### Frontend／Backend共通の基本原則

1. コード上の識別子は原則として英語を使用する。
2. 同じ概念には同じ用語を使用し、Frontend／Backend／API／DB間で用語を不用意に揺らさない。
3. 型をできるだけ明示し、TypeScriptの `any`、Pythonの `Any` を不用意に使用しない。必要な場合は、その理由が分かるようにする。
4. 仕様が不明・曖昧な場合は実装者だけで推測して決定せず、PRD・要件定義・画面設計・API設計・DB設計等を確認する。資料間の矛盾や未確定事項は勝手に補完せず、確認事項として共有する。
5. Lint／Format／Type Check等の機械的な詳細ルールは、README本文ではなく実際の設定ファイルを正とする。設定未整備の項目は、設定確定後に実行方法を追記する。

### Frontendの命名

| 対象                 | 基本ルール                                                                      |
| -------------------- | ------------------------------------------------------------------------------- |
| React Component      | `PascalCase`                                                                    |
| Componentファイル    | 原則 `PascalCase.tsx`                                                           |
| 変数・関数           | `camelCase`                                                                     |
| 型・interface        | `PascalCase`                                                                    |
| 定数                 | `UPPER_SNAKE_CASE`                                                              |
| Custom Hook          | `use` で始める。ファイルは `useXxx.ts` 等、Hookが分かる名前とし実構成に合わせる |
| Vitestテストファイル | `*.test.ts`／`*.test.tsx`                                                       |

Next.jsの予約ファイル `page.tsx`、`layout.tsx`、`loading.tsx`、`error.tsx`、`not-found.tsx` 等は標準命名を優先します。APIのJSON項目・Enum等はAPI契約の名称を維持し、上記の命名原則を理由に変更しません。utility・API client等の細かなファイル命名は、実構成が固まった段階で既存配置に合わせます。

### Frontendの実装方針

- 画面仕様は[画面設計](../docs/design/screen-design.md)、通信する契約は[API設計](../docs/design/api-design.md)を正本とします。必須・省略可能・nullableを区別し、型安全性を維持します。
- OpenAPIからFrontendの型を自動生成する仕組みは未導入です。自動生成を必須ルールとして追加しません。
- Firebase Authenticationを利用し、APIにはID Tokenを付与します。Frontendの表示制御でBackend認可を代替しません。
- XSSに留意し、ユーザー入力・AI出力はReact／Next.jsの標準エスケープで文字列として表示します。`dangerouslySetInnerHTML` は原則使用しません。
- Token・Secret・ACP本文等をconsoleやログへ出しません。詳細は[セキュリティ設計](../docs/design/security-design.md)・[ログ設計](../docs/design/logging-design.md)に従います。
- `family_insight` 等の内部用語を維持し、利用者向け表示は「あなたの気づき」等、画面設計の文体に合わせます。本人のことば・引用内容を機械的に書き換えません。

line length、import順、quote、semicolon等は設定ファイルで管理し、本文と二重管理しません。全体共通の独立したコーディング規約、ファイル・関数の行数上限、固定レイヤー構成、commit・branch・PR・Issueの命名規則は本READMEで新設しません。

## 関連ドキュメント

- [現行資料一覧](../README.md)
- [PRD](../docs/design/PRD.md)
- [要件定義](../docs/design/requirements.md)
- [画面設計](../docs/design/screen-design.md)
- [API設計](../docs/design/api-design.md)
- [DB設計](../docs/design/database-design.md)
- [テスト設計](../docs/design/test-design.md)
- [セキュリティ設計](../docs/design/security-design.md)
- [ログ設計](../docs/design/logging-design.md)
- [技術選定](../docs/development/tech-stack.md)
- [技術構成](../docs/design/system-architecture.md)
- [開発環境構築方針](../docs/development/development-environment.md)

Archive・旧WF・PoC資料を現行仕様として採用せず、上記の正本と実際の設定ファイルを参照してください。
