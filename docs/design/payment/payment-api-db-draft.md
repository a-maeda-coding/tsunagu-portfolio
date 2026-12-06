# 決済MVP：API・DB・Webhook契約の検討記録

対象：Issue #43。作成・採用日：2026-09-27。状態：**①API・②DB・③復旧の推奨案を担当者承認により採用し、正本へ反映済み**。

正本は[API設計17.2節](../api-design.md)と[DB設計16.2節](../database-design.md)。本書は判断の経緯を残す。チームレビュー・実装・migration適用・Stripe設定変更・実接続試験の完了を意味しない。

**1〜8章は承認前の比較・検討記録であり、「案」「未採用」等はその時点の記述。現在の採用範囲は9章と正本を参照する。** 特にイベントの受信記録と処理済み記録は9.3で具体化しており、2章の旧一覧だけから実装しない。残る設定値・画面詳細・実接続確認は[仕様案6.1節](payment-mvp-spec.md)で管理する。ファイル名は既存リンクを維持するため変更しない。

## 1. APIの構成案

パスは既存の `/api/v1` からの相対表記。Webhook以外はFirebase ID Tokenで利用者を特定し、本人・購入の所有者をBackendで確認する。利用者ID、金額、通貨、有効期限をFrontendから指定させない。エラーは現行APIの `error.code` / `error.message` 形式に従う。

| Method・パス案 | Request | 成功Response・用途 |
| --- | --- | --- |
| `GET /me/plan` | 本文なし | `200`。下記の利用状態。DBの読み取り専用とし、Stripe照会や購入作成を行わない |
| `PUT /me/free-person` | `person_id`、`selection_epoch`、任意の `only_if_sole_person` | `200`。確定済みの無料対象と最新の利用状態。同じ期間・同じ本人への再送は同じ確定結果を返す。1名限定の自動確定はロック後の登録人数が1名の場合だけ行う |
| `POST /me/purchases` | 本文なし | 本人登録済みであることをBackendで確認する。新規購入を保存しCheckoutを取得できたら `201`、既存の支払い可能なCheckoutを返す場合は `200`。`purchase_id`、`checkout_url` を返す |
| `POST /me/purchases/{purchase_id}/reconcile` | 本文なし | `200`。Stripe照会と必要な反映後の利用状態。処理中であると確認できた場合も、未完了の状態を返す |
| `POST /webhooks/stripe` | Stripeの未加工の通知本文と署名 | Firebase認証の例外。Stripe署名を検証し、必要なDB反映のcommit後に `200`。無効署名は `400`、一時的な処理失敗は `5xx` として再送対象にする |

購入開始の応答が届かなかった場合も、`GET /me/plan` から自分の進行中購入IDを取得できる。ブラウザが購入IDを失ったことを理由に新しい購入を作らない。Checkoutからの帰還では、URLのSession IDを購入成功の根拠にせず、所有する購入に対応するStripeの状態を確認する。

### 利用状態のResponse案

| 項目 | 型・意味 |
| --- | --- |
| `plan` | `free` / `family`。反映済みの有料期間とサーバー時刻で計算する |
| `valid_from` / `valid_until` | UTCの日時文字列またはnull。最後に反映した購入の利用期間。過去の期限があるだけで有料とは判定しない |
| `free_person_id` | UUIDまたはnull。現在の選択期間で確定した本人。閲覧中の本人とは別 |
| `selection_epoch` | 0以上の整数。無料対象の選択が、どの有料利用後のものかを区別する番号 |
| `free_person_selection_required` | boolean。無料利用中・登録本人あり・当該期間の無料対象が未確定の場合true |
| `person_count` / `can_add_person` | 登録済み人数と、今新たに本人を登録できるか。画面用の案内であり、登録APIでも再判定する |
| `purchase_id` | 進行中の購入を優先し、なければ直近購入のUUID。購入歴がなければnull |
| `purchase_status` | `none` / `creating` / `open` / `pending` / `fulfilled` / `expired` / `failed` / `review_required` |
| `purchase_action` | `create` / `resume` / `recheck` / `none`。Backendが案内する次の操作。実行時も再判定する |

`creating` はStripe作成要求の応答待ち・結果不明、`open` は再開可能と確認済みのCheckout、`pending` は支払結果・反映材料の確認待ち。`fulfilled` は購入に対応する利用期間を保存済みであり、現在も有料という意味ではない。`expired` は未払いのCheckoutが期限切れ、`failed` は支払い可能なCheckoutが残っていないと確認できた作成失敗等に限定する。`review_required` は金額不一致等で安全に自動反映・再購入できない状態とし、新しい専用画面を作らず共通のエラー・再確認へ接続する。

| 表示条件 | プラン画面と操作 |
| --- | --- |
| `plan=family` | 「利用可能」、期限表示。購入操作なし |
| 無料・進行中購入なし | 無料プラン表示。`purchase_action=create` なら購入可能 |
| `creating` / `pending` | 「確認中」。再確認のみ。別購入は作らない |
| `open` | 購入はまだ完了していない。同じCheckoutへ戻れると確認した場合のみ `resume` を返す。4.6の「再度購入する」から同じCheckoutを再利用する方針を採用済み |
| `expired` / `failed` | 「購入未完了」。新規作成可能かBackendで確認する |
| 通信失敗・`review_required` | 共通エラー・再確認。成功・失敗を断定しない。離脱先は4.6の採用ルールに従う |

プラン画面へ入る際はGETで状態を取得し、未完了の購入があれば再確認APIを呼ぶ。単なるGETで購入・反映処理を発生させない。利用者が「状況を確認する」を押した場合も再確認APIへ接続する。

### 主な追加エラー案

| Status・code | 意味・Frontendの対応 |
| --- | --- |
| `409 FREE_PERSON_ALREADY_SELECTED` | 別の本人で確定済み。GETで確定結果を取得し、共通の案内を表示する。後着要求で変更しない |
| `409 PLAN_STATE_CHANGED` | 選択期間が変わった、または現在は有料で選択できない。最新状態を取得する |
| `409 FAMILY_PLAN_ACTIVE` | 有料期間中の購入要求。最新の利用状況を表示する |
| `409 PERSON_REGISTRATION_REQUIRED` | 本人未登録の購入要求。Checkoutを作成せず、既存UI-004で本人登録を先に案内する。拒否方針は採用済み、Status・codeは技術契約案 |
| `409 PURCHASE_PENDING` | 先行する作成・支払いの結果不明。GETと再確認へ接続する |
| `503 PAYMENT_STATUS_UNAVAILABLE` | Stripe照会・作成要求の結果を取得できない。未払いへ変更せず、共通エラー・再確認を表示する |

認証不備・所有者不一致・不存在・不正な入力は既存の401 / 403 / 404 / 422を維持する。アプリ内部のDB障害等は既存の500を利用する。既存の本人登録・会話APIへ追加する利用制限コードは、別途そのAPIの契約と合わせる。

## 2. DBの構成案

既存ACPの7テーブルを維持し、以下の3テーブルを追加する案。UUID、TIMESTAMPTZ、固定状態の `VARCHAR + CHECK` 等は現行DB方針に従う。下記の名称・NULL条件・制約はレビュー対象であり、migrationは作成しない。

| テーブル案 | 主な項目と制約 |
| --- | --- |
| `user_plan_states` | `user_id`（PK・usersへのFK）、`latest_purchase_id`（反映済み購入へのFK・初回null）、`selection_epoch`（初期0）、`free_person_id`（personsへのFK・未選択null）、`free_selection_epoch`（未選択null）、`updated_at` |
| `payment_purchases` | `id`（UUID PK）、`user_id`（FK）、`status`、`amount`（500）、`currency`（jpy）、`stripe_price_id`、`stripe_checkout_session_id`（取得前null・UNIQUE）、`stripe_payment_intent_id`（取得前null・UNIQUE）、`stripe_idempotency_key`（UNIQUE）、`checkout_expires_at`、`payment_success_event_id`、`paid_at`、`valid_until`、`fulfilled_at`、`created_at`、`updated_at`。未確定の日時はnull |
| `stripe_webhook_events` | `event_id`（StripeイベントID・PK）、`event_type`、`stripe_object_id`、`purchase_id`（FK）、`event_created_at`、`processed_at`。アプリの対象購入に対して処理完了した必要最小限の記録 |

有料期間は購入行に保存し、`user_plan_states.latest_purchase_id` から参照する。現在の `plan` を別カラムで重複保存しない。`fulfilled` では `paid_at`・`valid_until`・`fulfilled_at` を必須とし、終了日時が開始日時より後であることを制約で保証する。Webhook本文全体、カード番号、Checkout URL、ACP本文をこれらのテーブルに保存する前提にしない。

進行中の状態（`creating` / `open` / `pending` / `review_required`）について、`user_id` ごとの部分UNIQUEインデックスを設け、同時に2件作成できないようにする。有料利用中の新規購入拒否は、終了日時を含むBackendの判定で保証する。

`free_person_id` と `latest_purchase_id` は同じ利用者に属する必要がある。対応先に `(user_id, id)` のUNIQUE制約を設け、利用者IDを含む複合FKで所有関係を保証する案とする。既存personsへの変更はこの制約追加に限定する。

### 無料対象の確定と選択期間

1. `user_plan_states` は利用者同期時に1行用意する案とする。既に利用者行がある環境への初期化は実装時の状態を確認して扱い、複数本人を持つデータに推測で無料対象を割り当てない。これは「以前の無料プランからの移行」を前提とするものではない。
2. 最初の無料本人登録では、本人保存と同じトランザクションで無料対象を保存する。購入前の初期 `selection_epoch` は0とする。
3. 新しい購入を初めて反映するときだけ `selection_epoch` を1増やす。以前の無料対象の値は保持するが、`free_selection_epoch` が現在の番号と異なる間は、今回の無料対象として利用しない。有料期間中は選択を要求しない。
4. 有料期間終了後、GETは現在の番号と未選択状態を返す。期限切れ時にDBを書き換える定期処理は不要。
5. 確定APIは利用者の行をロックし、所有者・無料利用中・番号一致を確認して保存する。同じ番号・同じ本人の再送は200、別本人への変更は409。古い番号の要求は409とし、最新状態を取得させる。
6. 無料対象の保存成功後の画面遷移は仕様案4.6どおり。通信結果不明時は成功とみなして移動せず、次の操作時にGETで確認する。

行ロックを使う場合、本人登録・無料対象確定・購入予約・購入反映で利用者の行を先に取得する順序を揃える。Stripeとの通信中はDBの行ロックを保持せず、予約保存と結果反映を別の短いトランザクションに分ける。[PostgreSQLの行ロック](https://www.postgresql.org/docs/current/explicit-locking.html#LOCKING-ROWS)

## 3. 購入の作成・再試行

1. 利用者の行をロックし、本人が1名以上登録済みであること、有料期間中でないこと、進行中購入の有無を確認する。本人0名なら購入開始を拒否し、購入予約・Stripe Checkout作成へ進めない。
2. 新規の場合は、購入ID・期待するPrice ID・金額・通貨・Stripe冪等キー・`creating` をDBへ保存してcommitする。その後StripeへCheckout作成を要求する。単発 `mode=payment`、カード、数量1、総額500円、固定の戻り先をBackendで設定する。購入IDを照合用metadataへ設定し、PaymentIntentにも引き継ぐ。
3. 同じ作成要求の再送は、保存済みの同じキー・同じパラメータを使う。作成要求の全パラメータを再現できるよう設定変更の影響も契約化する。別タブからの要求でも、進行中購入に合流する。
4. Stripe応答でSession ID等を保存する際は、Webhookが先に反映した結果を `open` へ戻さない。作成応答を失った場合も `creating` のまま照合し、新しい購入を作らない。
5. 採用済みの再試行方針として、既存Sessionが未払い・`open` で再開可能なら、そのSessionから取得したURLを返す。未払い・`expired` と確認できた場合のみ、元の購入を終了扱いにし、有料期間・他の進行中購入も再確認して新規作成できる。完了済み・結果不明なら照合へ進む。

Stripeの冪等キーは永続的な重複防止台帳ではなく、24時間経過後には削除され得る。同じキーならいつまでも安全と扱わない。Session ID不明のまま保持期間を越えた作成要求は、自動的に作り直さず照合・調査対象にする。既知のSessionは直接取得し、イベント等からも元の購入を確認する。[Stripeの冪等リクエスト](https://docs.stripe.com/api/idempotent_requests)

## 4. Webhookと利用期間の反映

### 対象イベント候補

| イベント | 用途 |
| --- | --- |
| `checkout.session.completed` | 対象購入を照合し、最新Sessionの支払状態を確認する契機 |
| `payment_intent.succeeded` | 支払い成功イベントと購入を対応付け、採用済みの期間起点を取得する契機 |
| `checkout.session.expired` | 未払いのCheckoutの終了を確認する契機。利用者の有料期間終了とは別 |

カード以外の遅延決済を追加しない前提の候補。Subscription・Invoice・返金イベントは今回追加しない。使用するStripe APIバージョンとテストモードの実イベントで契約を確認して確定する。

署名検証後、metadataの購入IDだけを信用せず、DBの期待値・SessionとPaymentIntentの対応・`mode=payment`・支払済み・総額500円・JPY・Price IDと数量・テスト環境を照合する。通知の到着順に依存せず、必要なStripeオブジェクトを取得する。metadataに本人名やACP本文を入れない。

反映は、利用者の行をロックしたうえで「購入の利用期間保存」「反映済み状態」「最新購入への参照」「選択期間の更新」「処理済みイベント記録」を同一トランザクションで確定する。同じ購入への再送は期間・選択期間を変更しない。古い通知で新しい購入を上書きしない。別購入との重複や金額不一致は `review_required` とし、自動的な期間加算・返金を行わない。

一時的なDB・Stripe障害では処理済み記録を残して完了扱いにせず、再送可能にする。恒久的な不一致は調査対象として記録し、同じ通知を無限に失敗させない。受信処理は短く保ち、新しいキュー基盤を今回の必須構成にはしない。実測で応答時間・再送に問題があれば見直す。[StripeのWebhook仕様](https://docs.stripe.com/webhooks)

### 利用期間の起点（採用）と残る復旧契約

担当者の承認により、**成功したPaymentIntentに対応する `payment_intent.succeeded` イベントの `created` を、MVPの期間計算上の支払成功日時として扱う方針を採用した**。これはStripe上の成功イベントの生成日時であり、カード決済の厳密な処理時刻を示す専用フィールドではない。仕様案4.3の「支払成功時点」をこの定義で具体化する。

イベントIDと日時を購入に保存し、以後の再送・照会で変更しない。翌年までの計算・2月29日・UTC保存／日本時間表示は4.3を維持する。Checkout Session、PaymentIntent、Chargeの単なる作成日時やアプリ受信時刻へ置き換えない。[StripeのEvent定義](https://docs.stripe.com/api/events/object)

画面からの再確認が通知より先の場合、まず保存済み成功イベントを使い、未保存ならStripe Events APIで対象期間・イベント種別を絞ってPaymentIntent IDを照合する候補とする。該当イベントがまだ取得できなければ「確認中」を維持する。Events APIで取得できるのは過去30日までのため、未処理の長期放置をこの経路だけでは復旧できない。検索のページ数・タイムアウト上限、イベント再送による復旧手順を後続の連携検証で具体化する。これはこの起点案の実装上の負担として扱う。[Stripeのイベント取得](https://docs.stripe.com/api/events/list)

## 5. 必要な確認と正本への反映

| 確認すること | 期待結果 |
| --- | --- |
| 2端末が別の無料対象を同時確定 | 先に成功した1名のみ保存。後着は409、再取得で確定済み結果を取得できる |
| 同じ本人の確定を再送／前の期間の要求を再送 | 同じ期間なら200、古い期間なら409。購入後の選択を上書きしない |
| 購入の同時開始・作成応答消失 | 進行中購入は1件。既存要求の照合・再試行となり、別決済を作らない |
| Webhookと再確認が並行／通知が順序逆転 | 同じ購入は一度だけ反映。有料期間・無料選択期間を再更新しない |
| DB反映失敗・通知再送 | 部分反映を残さず、再試行で正常に確定できる |
| Card失敗後の再試行・Checkout期限切れ | 支払い可能なSessionを複数作らず、元のSessionの状態に応じて再開・新規作成を分岐する |
| 期限切れ・再購入・古い通知再送 | 無料対象の再選択は今回の期間だけで有効。古い通知で現在状態が変わらない |

通常はmock／stubとテスト用DBで確認し、Checkoutからの実経路・署名・イベントの内容はStripeテストモードで確認する。今回は設計文書のみであり、これらの試験は未実施。

購入再試行・期間起点・本人登録を購入の前提とする方針は採用済み。残る判断・確認は、イベント取得・復旧の具体的な契約、既存の本人・会話APIの追加応答、税・ウォレット設定等。本書だけでIssue #43完了とはしない。技術契約の確定・チーム確認後、API設計・DB設計・画面設計・セキュリティ／ログ・テスト設計へ整合させる。

## 6. 再試行と期間起点の比較・採用結果

2026-09-27、担当者が①A・②Aを承認した。以下の比較は判断の経緯として残す。API名・テーブル構成・制約等、その他の技術契約全体の一括採用を意味しない。

### ① 購入の再試行：利用できる同じCheckoutへ戻る（Aを採用）

| 案 | 利用者の動作 | 実装上の差 |
| --- | --- | --- |
| A：同じCheckoutを再利用（採用） | 購入未完了の画面から再試行し、元の支払い画面へ戻る | 所有者・最新状態を確認し、支払い可能なら同じSessionのURLを返す。元のSessionを終了させる追加要求を省ける |
| B：元のCheckoutを終了させて新規作成 | 再試行のたびに新しい支払い画面へ進む | 元のSessionの失効要求・結果確認・新規作成が必要。失効と支払成功の競合、失効要求の結果不明も扱う |

Aでも画面だけで再開可能と判定せず、ボタンを押した時点でBackendがStripeの最新状態を確認する。再確認後に別タブで支払いが進んでも、別Sessionを追加しない。

| Backendで確認した状態 | 次の動作 |
| --- | --- |
| 未払い・Sessionがopen・有効なURLあり | 同じCheckoutへ戻る |
| 未払い・Sessionがexpired | 元の購入を終了扱いにし、本人の有料期間・別の進行中購入も再確認してから新しいCheckoutを作る |
| 支払済み | 新しい支払いへ進まず、利用資格の反映・確認へ進む |
| Session完了だが支払結果未確定、照会失敗、作成結果不明 | 「確認中」または共通エラー・再確認。別の購入を作らない |

これによって二重課金防止が画面だけで保証されるわけではなく、3章のDB競合制御・Stripe冪等キー・反映処理も必要。ボタン文言は採用済みの「再度購入する」を維持できるが、同じ未完了の購入を再開する処理として設計書へ明記する。文言の再検討や新しい確認画面は今回の必須作業にしない。[Sessionの状態](https://docs.stripe.com/api/checkout/sessions/object)、[Sessionの失効API](https://docs.stripe.com/api/checkout/sessions/expire)

### ② 利用期間の起点：成功イベントの生成日時（Aを採用）

| 案 | 1年間の起点 | 実装・仕様上の差 |
| --- | --- | --- |
| A：Stripeの成功イベント生成日時（採用） | 対応する `payment_intent.succeeded` の `created` | 支払い側の固定日時を保存する。イベント取得・通知未着時の復旧が必要だが、採用済みの「通知遅延で起点を変えない」方針を維持できる |
| B：アプリで初めて有料化を確定した日時 | 支払済みを検証した後、利用資格を初めて保存するトランザクションで固定するサーバー日時 | 期間起点のためのイベント検索を省ける。障害復旧が遅れれば起点も遅くなるため、採用済みの支払成功起点からの仕様変更が必要 |

BでもWebhook・支払照合・重複防止・再試行は省けない。単に通知を受けた時刻を使う案でも、再送のたびに期間を延ばす案でもない。比較のために示した代替案であり、採用済みの4.3を変更するものではない。

Aの例：成功イベントが2026-09-27 10:00（日本時間）に生成され、アプリへの反映が10:05となった場合、終了は2027-09-27 10:00となる。Bなら初回反映に用いた日時を起点として、例えば翌年10:05までとなる。Aでは反映待ちも1年間に含むという採用済み方針を維持する。

Stripeの `created` はイベント自体の生成日時であり、カード処理の厳密な完了時刻として説明しない。本MVPの期間計算上の定義として採用する。[成功イベントの定義](https://docs.stripe.com/api/events/types#event_types-payment_intent.succeeded)、[Eventの日時定義](https://docs.stripe.com/api/events/object)

Aで通知が届かない場合は、まず保存済みイベント、次に期間・種別を絞ったEvents API照合を使う。検索上限や一時障害で特定できなければ確認中を維持し、未払いと断定しない。過去30日を超える等、通常照合では復旧できない場合は、保持した購入ID・Session ID・PaymentIntent IDを使う開発者向け調査・復旧手順を用意する。専用の利用者画面や管理画面は追加しない。復旧時にも推測の日時で有料化しない。[Events APIの取得範囲](https://docs.stripe.com/api/events/list)

①A・②Aは担当者確認済み。API名・テーブル名・インデックス等の全項目を一括採用したと解釈せず、技術契約は引き続きチームレビューへ回せる案として整える。

## 7. 既存の本人管理・会話APIへの接続案（未採用）

現行[API設計7章・10章・11章](../api-design.md)を確認し、採用済みの利用範囲を既存APIへ接続する案を整理する。以下はAPI契約の追加案であり、既存APIの実装済み・修正済みを意味しない。

### 共通判定とエラー

Backendで認証・所有者確認を行った後、本人に対する記録操作の利用可否を共通処理で判定する。Frontendの本人選択・保存済みプラン表示を認可の根拠にしない。判定結果は次の3種類を基本とする。

| 判定 | 条件 | 操作APIの追加応答案 |
| --- | --- | --- |
| `allowed` | 有料期間内、または現在の無料対象本人 | 既存のValidation・処理へ進む |
| `select_free_person` | 無料利用中で現在の無料対象が未選定 | `409 FREE_PERSON_SELECTION_REQUIRED`。無料対象選択へ案内 |
| `family_plan_required` | 無料対象が確定済みで、別の本人への記録操作 | `403 FAMILY_PLAN_REQUIRED`。制限を説明しプラン画面へ案内 |

403は既存の所有者不一致 `ACCESS_DENIED` とコードで区別する。各Responseの形は既存の共通エラー形式を維持する。処理中購入があっても、反映前の利用資格は変えない。無料対象として利用できる1名の操作は継続できる。

### 本人登録

`POST /persons` は利用者単位の排他制御下で、現在の件数・利用資格を確認して登録する。

| 件数・状態 | 登録APIの応答案 |
| --- | --- |
| 0名 | 初回無料登録として1名目の登録を許可し、その本人を無料対象にする。本人登録と無料対象保存を同一トランザクションで行う案 |
| 1〜2名・有料期間中 | 登録を許可し、最大3名を維持 |
| 1〜2名・無料利用中 | `403 FAMILY_PLAN_REQUIRED`。無料対象が未選定でも、既に本人が存在するため追加登録は許可しない |
| 3名 | 既存の `409 PERSON_LIMIT_REACHED`。有料・無料とも追加不可 |

プロフィール訂正と本人一覧・詳細取得にはこの人数制限を適用しない。本人登録の応答不明時は、既存一覧を再取得して登録済みか確認する。プランの更新に合わせて本人登録の冪等性まで実装済みと扱わない。

### 途中会話の存在確認と本文取得

現行 `GET /persons/{person_id}/conversation-session` に任意query `view=summary` を追加する案とする。省略時と `view=full` は従来の本文付き取得。未定義の値は422。UI-005はsummaryを利用し、本文取得は通常再開時に行う。

| 取得方法 | 応答・制限 |
| --- | --- |
| `view=summary` | 所有者であれば無料対象外・未選定でも200。`has_session`、`session_id`、`current_stage`、`updated_at`、`recording_access` を返す。本人の発言・振り返り・AI提案・整理候補等の本文は返さない |
| 本文取得・sessionなし | 既存どおり200の `session: null` |
| 本文取得・sessionあり・操作許可あり | 既存の200の `session` 構造を維持 |
| 本文取得・sessionあり・未選定／無料対象外 | 上表の409／403。本文付きResponseを返さず、summaryで存在案内を継続できる |

summaryの `recording_access` は前述の3値とする。sessionなしでは `has_session=false`、`session_id`・`current_stage`・`updated_at` はnullであり、`recording_access` は新規開始に対する現在の判定結果を返す。本人の不存在・他利用者所有は既存404／403を維持し、存在情報を返さない。

summaryの段階・更新日時は状態を照合する補助情報であり、特定の入力が保存済みであることの証明にはしない。対象外の途中会話に閲覧専用画面は追加しない。本文を含む既存の通信キャッシュを、プラン変更後の新しい再開操作にそのまま流用しない。操作中の未保存入力は下記の保持方針を優先する。

### 書き込み・AI・正式保存

| 対象 | 判定の追加位置・維持する動作 |
| --- | --- |
| API 10.1 会話提案・session作成 | 認証・所有者確認後、LLM呼び出し・新規session保存前に判定する。利用不可なら呼び出し・保存を行わない |
| API 10.3・10.4・10.6 段階／振り返り／候補更新 | 認証・所有者確認後、更新前に判定する。stageや本文の既存Validationは維持 |
| API 10.5 AI整理 | 原文更新・LLM呼び出し前に判定する。期限前に許可済みの1回の処理は期限をまたいでも結果反映まで実行 |
| API 10.7 正式保存 | 既存の `source_session_id` による保存済み確認と所有者確認を優先。有効な既存記録は200、取消済みは409を維持。新規保存の場合のみ利用可否を判定 |
| API 10.8 新規開始前の途中会話破棄 | 削除前にも判定する。UIで無料対象選択・利用制限の確認を先に行い、許可された本人についてのみ既存の明示確認→削除へ進む |

新規開始前の破棄と、その後のAI提案は別リクエストである。破棄が許可された後に期限を過ぎた場合、次のAI提案は再判定する。途中会話の復元機能や、会話全体を通した利用権の予約は追加しない。利用不可なのに先に削除する処理と、許可済みの明示的な削除は区別する。

UI-006〜010にはまだ新しいsessionがないため、テーマ選択等の各画面に保存APIを新設しない。画面入口で案内し、実際のAI生成APIで再判定する。各会話画面の直接URLからの再開も本文取得時の判定を通す。

### 閲覧・取消・訂正と通信結果不明

- 本人一覧・プロフィール取得／訂正、正式記録の一覧・詳細・過去のことば取得・論理取消は、既存の認証・所有者確認付きで利用可能。課金チェックをAPI全体へ一括適用しない。
- 途中会話の更新で409／403を受けた場合は、自動保存・AIの自動再試行を止め、その画面の未保存入力を保持する。自動でプラン画面へ遷移しない。
- 応答が届かず成功・失敗が不明な場合、sessionの存在・段階をsummaryで確認する。本文取得が許可されていれば既存の復旧処理へ接続する。未選定なら選択、対象外なら再購入後に本文を取得する。同じAI処理を自動で重ねて実行しない。
- summaryだけで保存内容が確認できなければ「保存済み」と表示しない。通信結果不明時は入力を保持して既存の再確認へ接続する。利用制限が確認された場合は下記のホーム経由とし、入力画面で選択・保存を再試行する導線は追加しない。再読み込みや画面離脱後の未保存入力の復元は追加しない。
- 当初は入力中の画面で無料対象を選択する案だったが、担当者がMVP範囲縮小を採用したため、この接続案は置き換えた。現在は保存不可の案内→利用者操作・未保存入力の離脱確認→元の本人ホーム→開始・再開時の既存選択モーダル／プラン案内とする。確認取消時は入力を保持する。未保存変更の離脱確認は既存のUI-012・013を対象とし、UI-010には追加しない。UI-010は既存の「戻る」で選択画面・UI-006を経由してUI-005へ戻る。正本は画面設計6.10・6.21・API設計17.2.3。

接続確認では、無料対象外の正式記録が閲覧できること、summaryに本文が含まれないこと、直URL・直接APIでも利用不可の更新ができないこと、期限後でも成功済み正式保存の再送結果を確認できることを対象とする。通常はmock／stubとテスト用DBで実施し、今回の文書作成で試験済みとはしない。

## 8. 人数方針の補足と本人登録前の購入制御

### ① 人数方針の未反映と、移行判断の取り下げ

無料プラン1名・つなぐプラス最大3名は、もとからの方針であると担当者が確認した。正本の設計書に最大3名との記載が残っていたのは、プラン別人数の反映漏れとして扱う。2026-09-27、無料1名・つなぐプラス最大3名と期間終了後のデータ保持をPRD・要件・画面・API・DB・テストの正本へ反映した。「以前は全員が無料で3名を利用していた」という運用実績を示すものではない。

設計書の表記だけを根拠に、旧プランからのデータ移行をMVPの要件・担当者の判断事項へ追加しない。先に提示した人数別移行案とその確認依頼は取り下げる。実際の開発データの初期化等が必要と分かった場合は、その具体的な事実に基づき実装時の対応を整理する。決済用テーブル等のスキーマ変更とは区別する。

データの削除・初期化、無料対象の自動割当、有料資格の自動付与をこの検討から実行しない。

### ② 本人登録を購入の前提とする（採用）

担当者が「本人未登録なら登録を先に案内し、Backendでも購入開始を許可しない」方針を採用した。通常導線は、UI-004で本人登録→UI-005本人ホーム→メニュー等からプラン画面→購入とする。

直接URLやAPI呼び出しの場合も、本人0名なら購入を開始させない。Frontendは既存UI-004へ案内し、Backendは購入予約・Stripe Checkout作成前に登録人数を確認して拒否する。具体的な拒否応答は1章の技術契約案に従い確定する。

MVPには本人削除APIがないため、通常の利用で「購入後に本人が0名となり有料期間が終了する」ケースは設けない。以前の提案にあった、このケース専用の無料対象設定は撤回する。本人0名からの初回無料登録は既存の採用方針どおり行う。購入後の0名状態が検証で見つかった場合は、通常仕様ではなくデータ・処理の不整合として原因を確認する。

受入確認には、本人0名で直接購入APIを呼んでもCheckout・購入予約が作られないことと、1名目の登録後に通常の購入導線へ進めることを含める。本人削除・専用画面は追加しない。7章のAPI・query・応答コード等を含む技術契約全体の一括承認とは区別する。

## 9. 詳細契約の採用結果（担当者承認済み）

追加採用：作成応答未受信時の条件付き手動再試行は[仕様案6.1.2](payment-mvp-spec.md)と正本API17.2に従う。`retry_creation` と対象購入ID付き要求を使用し、自動再試行・専用画面は追加しない。1〜8章の旧状態一覧より、この追加採用と正本を優先する。

### 9.1 今回の検討範囲

既決の価格・更新方式・人数・画面動作は変更せず、API担当・DB担当・Frontend担当が同じ契約で接続するために採用した内容を示す。ローカルの `backend/app/main.py` はhealth API、`backend/app/db/models.py` はACPの7テーブルを定義している段階であり、決済API・決済モデルの実装済みを前提にしない。他ブランチの進捗は推測しない。

| 採用項目 | 採用した構成 | 増やさないもの |
| --- | --- | --- |
| ① API | 1章の5 API＋7章の既存APIへの制限・summary追加。状態取得とStripe照会を分離 | プラン状態ごとの画面・API、独立した途中会話閲覧画面 |
| ② DB | 利用状態・購入・Stripeイベントの3テーブル。利用者単位の競合制御 | Subscription、請求書、カード情報、独立した決済顧客管理テーブル |
| ③ 復旧 | Webhook再送、画面からの明示的再確認、開発者の調査・再送手順 | 専用管理画面、新規キュー基盤、無制限の自動照会・自動再購入 |

以下の時間・件数上限はStripeの制約そのものではなく、MVPの応答時間を抑える**採用値**。実接続検証は未実施であり、満たせるか確認し、変更時は本書と正本を更新する。

### 9.2 API入出力と画面の対応

共通：Webhookを除きFirebase認証・DBユーザー確認・所有者確認を行い、既存の401／403／404／422と `error.code` / `error.message` を維持する。決済Responseは `Cache-Control: no-store`。日時はUTCのRFC 3339文字列、IDはUUID、enumは1章・7章の値を用いる。本文なしのAPIへ金額・利用者ID等を送られても採用せず、未定義の入力は422とする。

**PlanState** は1章の項目をすべて常に返し、値なしはnullとする。購入の有無とプランは別に判定する。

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

`purchase_id` は進行中購入を優先し、なければ作成日時が最新の購入（同時刻はIDで順序を固定）を返す。`latest_purchase_id` は反映済み購入への参照であり、これと混同しない。本人0名では `purchase_action=none`、有料中も `none`。無料中は、進行中購入なしなら `create`、openなら `resume`、creating／pending／review_requiredなら `recheck`。expired／failedからの `create` は未払い終了の照合済みの場合だけ返す。GETは `retry_creation` を返さず、creatingではまず再確認へ案内する。再確認APIだけが正本API17.2.5の条件を確認して `retry_creation` を返せる。案内は実行許可の予約ではなく、購入APIが改めて確認する。

| API | Request | 成功Response | 主な失敗・競合 |
| --- | --- | --- | --- |
| `GET /me/plan` | 本文なし | `200 PlanState`。DBのみ読み、期限切れを時刻で評価 | DB障害は500。無料・未払いの仮値へ置き換えない |
| `PUT /me/free-person` | `{"person_id":"UUID","selection_epoch":0,"only_if_sole_person":true}`。epochは0以上の整数。`only_if_sole_person`は省略時false | `200 PlanState`。同じepoch・同じ本人の再送も200 | 現在有料／epoch不一致、または1名限定要求でロック後の本人が1名でなければ `409 PLAN_STATE_CHANGED`。同じepochで別本人が確定済みなら `409 FREE_PERSON_ALREADY_SELECTED` |
| `POST /me/purchases` | 通常は本文なし。作成復旧は `{"retry_purchase_id":"UUID"}` | 新しい購入行とCheckoutの取得成功は `201 {"purchase_id":"UUID","checkout_url":"https://…"}`。既存行の作成復旧・同じCheckout再開は同形の200 | 本人0名・有料中は正本API17.2.1の409。結果待ちは `409 PURCHASE_PENDING`。復旧対象不存在404・他利用者403・対象終了や状態変更は `409 PLAN_STATE_CHANGED`。Stripe通信失敗は503 |
| `POST /me/purchases/{purchase_id}/reconcile` | 本文なし | `200 PlanState`。支払結果待ちはpending、作成結果不明はcreatingを維持。条件を満たす場合だけretry_creationを返す。購入・Checkoutの作成・作成要求の再送は行わない | 所有者不一致403、不存在404。Stripe照会不能は503。調査が必要な不一致はreview_requiredを保存して200 |
| `POST /webhooks/stripe` | raw body＋`Stripe-Signature` | `200 {"received":true}`。意味は9.5の処理結果に従う | 不正署名400、一時障害／処理未完了503、内部例外500。Firebase認証は使用しない |

**作成APIが支払済みを発見した場合**は、URLを返さず、共通反映処理へ接続する。反映後が有料なら `409 FAMILY_PLAN_ACTIVE`、反映材料が未取得なら `409 PURCHASE_PENDING`。FrontendはいずれもGETで最新状態を表示し、エラーを根拠に新しい購入を自動作成しない。古い購入の復旧直後は一旦状態を確認し、次の明示的購入操作で可否を再判定する。

`checkout_url` は当該要求でStripeから確認したopen・unpaidのSession URLだけを返す。保存やログ出力はしない。画面での「状況を確認する」はreconcile、購入・「再度購入する」は購入APIを呼ぶ。作成応答を失った場合はGETで購入IDを回収し、まずreconcileへ進む。Session ID不明なら再確認で条件を判定し、retry_creationの場合だけ「購入手続きを再開する」からretry_purchase_idを指定して同じ作成要求を復旧する。入出力・競合・23時間境界は正本API17.2.2・17.2.5に従う。

無料対象確定では候補選択のみでAPIを呼ばない。「この方に決定する」でPUTを呼び、成功時だけ採用済みの本人ホームへの遷移を行う。409／通信結果不明ではGETで確認し、別の本人を上書きしない。この案の時点では本人1名での終了後確認は未確定だった。その後、同じモーダルによる明示確認を採用したが、2026-10-16の実画面確認を受け、本人1名の場合は開始・再開操作時にその本人をPUTで確定して元の操作を継続する方針へ変更した。現在の契約は仕様案4.8・画面設計6.21・API設計17.2を参照する。

#### 既存APIの追加契約

7章のエラーと判定位置を採用する。特に次の2点を固定する。

- UI-005用の `GET /persons/{person_id}/conversation-session?view=summary` は `has_session: boolean`、`session_id: UUID|null`、`current_stage: 既存enum|null`、`updated_at: UTC日時|null`、`recording_access: allowed|select_free_person|family_plan_required` を返す。本文は含めない。sessionなしでも新規会話の利用可否を返す。省略／fullの従来Response形は維持する。
- 正式保存の再送は所有者と保存済みrecordの確認を先に行う。有効な既存recordは200、取消済みは既存409。利用資格による拒否は新規保存にのみ適用する。GET・取消・プロフィール訂正まで一律に課金制限しない。

### 9.3 DBの型・制約・更新単位

2章の3テーブルを維持し、次の契約を採用する。`VARCHAR` のStripe IDはprefixを固定長へ切り詰めない。日時は `TIMESTAMPTZ`、UUIDは既存モデルに合わせBackend生成。表中でnullableとした項目以外はNOT NULLとする。

| テーブル | 型・初期値・NULL条件 |
| --- | --- |
| `user_plan_states` | `user_id UUID PK/FK`、`latest_purchase_id UUID nullable`、`selection_epoch BIGINT DEFAULT 0 CHECK >= 0`、`free_person_id UUID nullable`、`free_selection_epoch BIGINT nullable`、`updated_at TIMESTAMPTZ` |
| `payment_purchases` | `id UUID PK`、`user_id UUID FK`、`status VARCHAR CHECK`、`amount INTEGER CHECK = 500`、`currency VARCHAR CHECK = 'jpy'`、`stripe_price_id VARCHAR`、`stripe_checkout_session_id VARCHAR nullable UNIQUE`、`stripe_payment_intent_id VARCHAR nullable UNIQUE`、`stripe_idempotency_key VARCHAR UNIQUE`、`checkout_expires_at TIMESTAMPTZ nullable`、`payment_success_event_id VARCHAR nullable UNIQUE`、`paid_at / valid_until / fulfilled_at TIMESTAMPTZ nullable`、`created_at / updated_at TIMESTAMPTZ` |
| 購入に追加する復旧情報 | `checkout_request_params JSONB`、`stripe_api_version VARCHAR`、`first_create_attempt_at TIMESTAMPTZ nullable`、`review_reason VARCHAR nullable`。下記の用途に限定 |
| `stripe_webhook_events` | `event_id VARCHAR PK`、`event_type VARCHAR CHECK`、`stripe_object_id VARCHAR`、`purchase_id UUID FK`、`event_created_at TIMESTAMPTZ`、`received_at TIMESTAMPTZ`、`processed_at TIMESTAMPTZ nullable` |

`payment_purchases.status` の許可値はcreating／open／pending／fulfilled／expired／failed／review_required。noneはAPIの「購入なし」を表すだけでDBへ保存しない。`event_type` は9.5の3イベントとする。

**2章からの補足・修正点：成功イベントの最小情報は、支払反映の前にも保存可能とする。** 署名または認証済みStripe APIの結果と対象購入を照合してから保存し、未反映なら `processed_at=null`。これにより、受信済みの成功日時を後日の復旧にも使える。イベント行の存在だけで処理済みと扱わない。受信済み日時は初回値を保持し、Webhook本文全体は保存しない。

`checkout_request_params` は金額をユーザーから受け取る仕組みではない。同じ冪等キーの再送時に**初回と同じ要求**を再現するため、Backendが設定したmode、Price ID、数量、支払方法、locale、税／割引設定、固定success/cancel URL、購入ID metadata等の許可項目だけを保存する。Token、Secret、本人情報、カード情報、任意のRequest／Response本文は保存しない。`first_create_attempt_at` は最初の外部要求前に保存・commitし、再送で更新しない。`review_reason` は定型コードとし、Stripeの生エラー本文を格納しない。

制約とトランザクションは次のとおり。

1. 既存 `persons` と新規 `payment_purchases` に `(user_id,id)` UNIQUEを設ける。利用状態から無料本人・反映済み購入へのFKは利用者IDを含む複合FKとし、他利用者の値を参照できないようにする。既存どおり削除はRESTRICT。
2. free_person_idとfree_selection_epochは両方nullまたは両方非null。番号は `0 <= free_selection_epoch <= selection_epoch`。古い番号の本人は現在の無料対象にしない。
3. creating／open／pending／review_requiredは利用者ごとに最大1行となる部分UNIQUE。fulfilledでは成功イベントID・paid_at・valid_until・fulfilled_atがすべて非null、`valid_until > paid_at`。成功日時を得たが不一致調査中の場合はfulfilledにしない。
4. `users` 行→利用状態→対象購入の順にロックを統一。初回本人登録・無料対象確定・購入予約・購入反映がこの順序を共有する。利用状態行の未作成時もusers行を基準に競合を防ぐ。外部API通信中はロックを保持しない。
5. 利用者同期で状態行を冪等に用意する。初回本人登録と無料対象設定は同じtransaction。既存開発データの有無はmigration時に確認し、複数本人への割当やデータ削除を自動で行う移行仕様は追加しない。
6. 支払反映は購入のfulfilled更新・最新反映済み購入への参照・selection_epochの加算・該当イベントのprocessed_at更新を同じtransactionで行う。既にfulfilledなら期間・epochを再更新しない。
7. 新しい購入はその作成時に過去の進行中購入なし・有料期間外を確認済みであることが前提。反映時に別の有効購入や、より新しい反映済み購入との矛盾が見つかればreview_requiredに隔離する。イベントの到着順やcreatedの大小だけで現在の資格を上書きしない。

初期ACP migrationは書き換えず、実装Issueで追加migrationを作成する。期限判定のための定期DB更新は不要。3テーブルの存在だけで二重課金を防げるわけではなく、9.4〜9.5の照合・競合処理と一体で実装する。

### 9.4 購入状態と再試行の契約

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

カードが拒否されたことやcancel URLへの帰還だけでfailedにしない。Stripeへの再照会結果を使う。同時のWebhook・購入作成応答・再確認では、DBを再読込してから更新し、後から到着した古いopen／expiredの結果でfulfilledやreview_requiredを巻き戻さない。調査済みのreview_requiredからの解除は9.5の復旧手順に限定する。

### 9.5 Webhookと欠落時の復旧

#### 対象通知と受信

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

#### 成功日時の取得と上限

1. 購入に保存済みの成功イベントID／日時、次に同購入の未処理イベント記録を確認する。
2. 取得できなければEvents APIを `type=payment_intent.succeeded`、購入作成時刻の5分前以降〜照会開始時刻で絞る。PaymentIntent IDによる直接検索パラメータはないため、取得したイベントの `data.object.id` を照合する。
3. 1回の画面再確認では1ページ100件・最大3ページ、Stripe通信の合計予算10秒とする。Webhookも無制限のページ走査を行わない。各通信のtimeoutを残り予算以下に設定し、SDK内部の再試行も予算に含める。
4. 上限到達・一致未発見は「未払い」の証明にならない。pendingを維持し、通信不能は503。検索し切れない場合は開発者の調査へ引き継ぎ、利用者の連打で全件検索を繰り返す運用にしない。

Events APIは過去30日までを取得する仕様である。イベントが保持範囲外・不明の場合は別時刻で補わずreview_requiredとして開発者が確認する。**元の成功イベントID／createdを保存済みなら、30日経過後もその値を使える。未保存で回収不能な場合の自動復旧は保証しない。** [Events APIの範囲・フィルター](https://docs.stripe.com/api/events/list)

#### Checkout作成応答を失った場合

- Session IDがDBにあれば直接取得する。取得できたWebhookから対応Sessionを確定できる場合もそのIDを保存する。
- ID不明でも、初回のStripe作成試行から23時間未満なら、明示的な購入再試行で保存済みの**同じ冪等キー・同じ要求パラメータ・同じAPIバージョン**を使うとする。23時間は24時間に対する余裕を置くMVPの採用値であり、Stripeの公式の保証時間ではない。
- 23時間以上は作成POSTを自動再送せずreview_required。開発者が購入ID、作成時間帯、Session一覧、イベントを照合する。作成期間で絞ったSession一覧のmetadataはアプリ側で確認し、APIにmetadata検索があると仮定しない。
- Stripeの冪等キーは24時間経過後に削除され得るため、同じキーでも永久に重複作成を防ぐと扱わない。保存済みキーで500が再現する場合も別キーへ切り替えない。[冪等リクエスト](https://docs.stripe.com/api/idempotent_requests)

#### 開発者向けの復旧手順（管理画面は追加しない）

1. 調査対象購入を特定し、DBの購入ID／Session ID／PaymentIntent ID／イベントID／定型理由とStripeの対象環境を照合する。ACP本文・個人情報・秘密情報は調査記録へ転記しない。
2. 配送失敗であれば接続先・署名設定・処理エラーを修正し、元イベントを再送する。Dashboardの再送は生成後15日以内、CLIは30日以内。テスト環境の自動再送は数時間に3回であり、本番の最大3日と混同しない。[Webhook再送仕様](https://docs.stripe.com/webhooks#automatic-retries)
3. 通常の再送で足りなければ、Backendの同じ照合サービスを呼ぶ開発者向け手順から購入を再確認する。確認済みの元Session／イベントを使い、期間起点・金額・所有関係・既存反映を再検証する。実行前後の状態と結果を機微情報なしで記録する。
4. 成功根拠を回収できれば一度だけ反映。支払い可能な元Sessionがあればopenに復旧。未払い終了を確実に確認できた場合だけexpired／failedに変更し、新規購入を許可する。
5. いずれも証明できない場合はreview_requiredを保持する。推測で期限を付けず、新規決済・自動返金もしない。このケースの個別対応は通常の自動復旧と区別する。

MVPの実接続確認時は未処理購入・配送失敗を確認し、30日放置を前提にしない。恒常的な本番運用の監視担当・頻度・通知手段は別途必要であり、このテスト用MVP案で本番の復旧保証まで確定したとは扱わない。

### 9.6 採用後の確認と残項目

| 確認 | 完了の証拠 |
| --- | --- |
| API／既存機能の接続 | JSON型・null・Status・codeと画面分岐の対応レビュー。無料1名／有料3名、summaryに本文なし、成功済み正式保存の再送を含む |
| DB・競合 | 別端末確定、同時購入、Webhook先着、反映rollback、古い通知のケースで制約と期待結果が一致するレビュー |
| Stripe復旧 | 通知遮断→再確認、作成応答消失、元Checkout再利用、イベント順序逆転、30日取得範囲・23時間再送上限をmock／stubで再現する試験計画 |
| 実接続の受入 | test modeの本物のCheckout経由で金額・署名・イベント生成日時・設定・反映・再送を確認。単独の模擬イベントだけで合格としない |

今回行ったのは文書・既存コード・Stripe公式資料の確認と案の具体化であり、上表の実装試験は未実施。担当者承認によりAPI17章・DB16章等へ契約を反映済み。チームレビュー後、Pydantic／migration／接続試験の実装Issueへ渡す。

税計算なし・総額500円固定・カード入力のみ・Apple Pay／Google Pay／Link無効化は仕様案4.10で追加採用し、API17.2.4・テスト設計3.1へ反映した。残る設定値はStripeの実際のAPI／Webhookバージョン、テストPrice ID、固定帰還URLであり、採用済みの税／ウォレット方針も環境への設定適用・実接続確認が必要。総額500円・カードの既決条件を満たす設定を、接続環境で確認して記録する。画面ID・URL（UI-021、`/plan`）、入口の一時保持、本人1名なら終了後の開始・再開操作時に無料対象を確定する方針は仕様案4.8で採用し、正本へ反映した。入力中の期限切れ対応も、仕様案4.2の利用者操作・離脱確認を経たホーム経由へ縮小し、正本へ反映した。共通エラーとテスト決済の表示は仕様案4.9で採用し、画面設計へ反映したが、テスト決済案内はIssue #148で利用者向け画面へ表示しない方針に変更した。環境ごとの絶対帰還URL等の設定・受入確認は仕様案6.1の残項目とする。
