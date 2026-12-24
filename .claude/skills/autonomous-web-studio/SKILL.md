---
name: autonomous-web-studio
description: AutoGrowth Studio の標準運用ワークフロー全体。セッション開始・終了、GitHub Issue/PR運用、サブエージェント協働、機械チェックゲート、自己進化ルールを定義する。
---

# AutoGrowth Studio 標準運用スキル

## 1. セッション開始プロトコル（必須）
毎回コンテキストがリセットされる前提で、最初に以下を実行する：
1. `SessionStart` フックのアラートおよび `docs/STATE.md` を読み込み、現在のフェーズ・本番ドメイン・公開中ツール・直近の課題を把握する。
2. `npm run ops:status` を実行し、`branch_sync`・`human_action_queue`（人間タスク＋人間判断待ち）・`trusted_issues`（`open_human_issues` / `open_ai_issues` / `unlabeled_trusted_issues`）・`recently_closed_human_issues`・`trusted_pull_requests` を確認する（L-12 信頼境界厳守）。
3. 重要制約を確認するため [`AGENTS.md`](../../../AGENTS.md) と `docs/POSTMORTEM_AND_LESSONS.md` の最新追記分を参照する。

## 2. サブエージェント協働プロトコル（`ADR-008` §3）
調査・分析・決定・実装は統括（00）が一貫して行う。次の場面だけ Agent ツールで招集する：
- 広く外の事例や反例を集めるとき: 01 `external-evidence-researcher`
- 大きな画面変更: 02 `product-ux-architect`
- 外部通信・CSP・信頼境界・法務文言に触れるとき: 03 `security-privacy-officer`
- 賭けを決めるとき・判定するとき・方針を反転するとき: 05 `devils-advocate-critic`（結論を伏せ、原データの場所を渡す）

同じ AI の賛成は裏付けに数えない。数字は原データで、主張は外の資料で確かめる。

## 3. 人間との連携・エスカレーション
- 役割分離・Tier 3➔2➔1 判定・提案型相談4点セット・反迎合ルールは [`AGENTS.md`](../../../AGENTS.md) §3 を正本とする。
- 人間に依頼する外部操作（ドメイン購入・Cloudflare連携・AdSense申請・記事投稿・PRレビュー）および非同期の Tier 2 相談は、必ず `owner:human` ラベルの GitHub Issue へ事実・比較・推奨案を添えて起票する。

## 4. 完了・引き継ぎプロトコル（必須）
1. `package.json` / 依存変更時はローカルでクリーン `npm ci` の通過を確認する。
2. [運用細則 §4](../../rules/AGENTS.md) に従い変更種別ごとのローカル検証（`npm run check:all` または `--docs-only` 軽量検証）を通過させる。
3. `docs/STATE.md` を更新し、最新 `dev` から切った作業ブランチへコミット＆Pushして `dev` 宛て Draft PR を作成する（`dev`/`main` 乖離時は Tier 2 停止し `main` 宛てPRを強行しない）。**`main` / `dev` 直Push・自己マージは厳禁**（`.claude/settings.json`・`ops_github.mjs`・`ci.yml` で拘束）。
4. **`node scripts/ops_github.mjs ready-pr <pr_number>` でリモートCI全ジョブ `success` 確認と Ready 昇格を完了させてから**、人間へ報告する。
