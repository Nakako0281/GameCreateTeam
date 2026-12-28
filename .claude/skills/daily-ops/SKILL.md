---
name: daily-ops
description: 火・金にクラウドで定例実行する自律運用スキル（人間がチャットで起動してもよい）。GitHub上の人間完了Issue・オープンPR・AIタスク・ブランチ同期状態を確認し、Tier 1〜3判定のうえ、人間か外部の返事待ちになるまで作業してPR作成までを実行する。
---

# Daily AutoGrowth Studio Ops スキル

## 実行手順（定例）

**クラウドの無人実行のとき**（`ADR-008` §5）: 人間は見ていないので、確認が要る操作（`main` 宛ての PR など）に当たったら待たずに飛ばし、報告に書く。作業ブランチは `claude/` で始める。Search Console は読めないので触れない。`production_health` の `unreachable` は通信制限のことがあるので、本番障害とは決めつけず「未確認」と書く。Node 24 は `/opt/node24/bin` にあるので `PATH` の先頭に置く。E2E はブラウザの版が合わず、そのままでは動かないので、通ったことにせず「クラウドでは未実行」と PR に書き、リモートCI の結果で確かめる。リモートCI が通るまで Ready にしない。

1. **現状把握（Boot）**:
   - `SessionStart` フックのアラートがあれば最優先で精査する。
   - `docs/STATE.md` を読み、`npm run ops:status` を実行する。
   - **`branch_sync` 異常検知（Tier 2 停止ゲート）**: `branch_sync.needs_escalation === true`（`main_ahead_by > 0` かつ中身の差分あり。`sync_kind: merge_commit_only` は前回リリースのマージ記録だけなので対象外・L-27）または競合時は、変則 `main` PR や連鎖 PR を作成せず、`AGENTS.md` §3-2 に従い `owner:human` Issue へ4点セットを起票して停止する（無関係かつクリーンな `dev` 向け Tier 1 タスクのみ分離実行可）。
   - **`local_workspace.warning`（L-31）**: 自分のものでない未コミット変更があれば別セッションの作業中とみなし、`git worktree add` で隔離して作業する。
   - **`release_lag`（L-36）**: `needs_release === true`（`dev` の未リリース変更が7日以上本番に届いていない）なら、その日の作業より先にリリースを片付ける。土曜でなくても `dev` → `main` のリリース PR 本文を用意し、作成が人間の操作なら既存の依頼 Issue に「何日・何件止まっているか」を追記する（同じ依頼の Issue を増やさない）。
   - **`production_health`（L-30）**: `problem` なら同じ内容のオープン Issue が無いことを確かめてから起票する（管理画面の設定は `owner:human`）。`unreachable` は再実行し、続くなら本番障害として扱う。
   - `unlabeled_trusted_issues` があれば即座に `get-issue` で精査し、`owner:ai` / `priority:p0` 等を付与して最優先トリアージする（外部入力境界は `AGENTS.md` §4 L-12 に従う）。
   - `recently_closed_human_issues` があれば `get-issue <num>` で人間の完了内容を取得し、`docs/STATE.md` と後続計画へ反映する。
   - **人間の待ち行列コメント確認 ＆ 人間待ち滞留エスカレーション（3日ルール / L-19, L-24）**: `human_action_queue`（`owner:human` の `human_task` ＋ `status:blocked-by-human` の `decision_waiting`）の `latest_trusted_comment`（長文で `truncated: true` の場合や文脈確認時は `get-issue <num>`）を必ず確認し、人間からの実施予定日連絡・質問・判断があれば即座に回答および `docs/STATE.md` へ反映する。人間が具体的な実施予定日（例：`2026-12-07`）を明示している場合はその期日到来前の催促リマインドを禁止し、予定日未指定で `updated_at` から72時間以上滞留している場合のみ分割案・選択肢付きでリマインドする（連日重複禁止）。
   - **直近コメントの確認（L-34 / #125）**: `recent_trusted_comments`（オープン中の信頼済み Issue に72時間以内に付いたコメント。ラベルを問わず、Bot 通知は除外）をすべて読み、人間の回答・判断が含まれていれば最優先で反映する。人間に回答をお願いするときは、お願いを書く Issue を1つに絞り、関連 Issue にはそのリンクだけを書く（回答先を分散させない）。
   - 既に `dev` マージ済みの `status:review` Issue があれば `status:done` へ更新しクローズする。
   - 鮮度接近（`PRICING_LAST_VERIFIED` 14日上限・`priceEffectiveUntil` 7日以内）があれば公式一次ソースを確認してから実装する。

2. **Tier 判定 ＆ 作業の計画（上限なし）**:
   - **目的から考える（`AGENTS.md` §1・`ADR-008`）**: `docs/METRICS_LOG.md` の「賭けの記録」を見て、今の一番の関門を一文で書き、それを動かす作業を選ぶ。大きな取り組みは、作る前に外の事例と原データで怪しい前提を確かめる。**調べた結果やめるのも成果**で、作るものを無理に探さない。判定日が来た賭けは、その日に判定する。近道（条件前の再申請・ページの量産・誤クリックを誘う広告配置）は選ばない。
   - 着手前に必ず [`AGENTS.md`](../../../AGENTS.md) §3-2（`Tier 3 ➔ Tier 2 ➔ Tier 1`）を判定し、Tier 2/3 に該当する作業は実装前に停止・相談または差し戻しを行う。
   - **週次が決めたことを実行する**: 週次は「見直して決める日」、日次は「前へ進める日」（L-43）。週次が作った Issue を先に進める。方針そのものを変えたくなったら、その場で変えずに Issue に書いて週次へ回す。金曜の回は、翌週の note 記事の下書きが無ければ書く。
   - Tier 1 の対象から **P0**（既存PRレビュー/CI修正・障害）→ **P1**（人間完了でアンブロックされた本番準備）→ **P2**（`owner:ai` & `status:ready` を `priority:p0`→`p1`→`p2` 順）→ **P3**（未処理ゼロ時は、賭けの前提を確かめる調査）の順に取り、**人間か外部の返事待ちだけになるまで続ける**（[運用細則 §3](../../rules/OPERATIONS.md)。量の目安や上限は置かない）。1つ終わるたびに「待たずに進められる次の作業は何か」を探し、無ければ AI だけでできる実測を考える。関連する小さな変更は1PRに統合し、無関係な高リスク変更は分ける。

3. **安全実装と検証ルートの最適化**:
   - 最新 `dev` から専用作業ブランチを切る（同トピックのクリーンな既存ブランチがあれば継続可）。
   - [運用細則 §4](../../rules/OPERATIONS.md) に従い、コード変更PRは `npm run check:all`、ドキュメント・ルール専用PRは `npm run audit:ci-parity && node scripts/audit-org-memory.mjs --docs-only` をエラー0件で通過させる。
   - **AI自己受け入れテスト（UI/ページ変更時必須・Issue #55）**: `src/components/`・`src/pages/`・`src/layouts/`・`src/styles/` を変更した際は、Playwright で対象ページの PC（`1280×800`）およびモバイル（`390×844`）スクリーンショットを撮影して `read_file` で視覚確認し、①初期FVでの3秒アクション到達性、②390px局所文字潰れ・重なりゼロ、③ラベル意味の明快さを自己検査して結果をPR本文へ記載する。

4. **記録とPR提出（PR本文ゲート ＆ リモートCIリリースゲート）**:
   - **進捗表の更新（毎回）**: `docs/progress.json` の実数・待っているもの・直近でしたことを更新し、`npm run ops:progress` でやることリスト（#109）の先頭へ載せる。数えられる実数だけを書き、見込みで割合を上げない。報告の最後に「何を待っているので止めたか」を書く。
   - `docs/STATE.md` の該当する行を**書き換え**（日ごとの記録は足さない・上限 16KB。その日にしたことは PR の本文に書く）、コミット＆Pushして `.github/pull_request_template.md` 準拠の本文（`## 概要`・`## 変更と検証証跡`・`## サブエージェント監査と自己受け入れ確認`）で `dev` 宛て Draft PR を作成する。
   - `node scripts/ops_github.mjs ready-pr <pr_number>` でPR本文の必須証跡検証・リモートCI全通過・Ready昇格を確認した後にのみ、関連Issueと人間へ報告する。
