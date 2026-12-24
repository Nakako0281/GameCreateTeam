---
name: audit-and-evolve
description: 週次振り返りと自己進化スキル。直近1週間のPR・Issue・KPI・エラーや審査結果を総括し、POSTMORTEM更新と「新しい機械チェックルール（または構造改善）」をリポジトリへ実装する。
---

# 週次振り返り ＆ 自己進化スキル (`audit-and-evolve`)

## 目的
「同じ失敗を繰り返さない」「チャットのたびに記憶を失わない」「人間もAIもミスしても仕組みが止める」組織を維持・強化する。

## 週次手順（毎週月曜 10:00 JST 実行）

1. **過去1週間の事実収集**:
   - `git log --since="7 days ago" --oneline` で変更履歴を確認。
   - `npm run ops:status`、`npm run ops:autonomy`（`autonomy-report --days 7`）、および `node scripts/ops_github.mjs list-issues --state all` / `list-prs --state all` で完了・滞留・自律度KPI（`found-by:ai-judgment` / `found-by:ai-automation` / `found-by:human` / `found-by:external` の判断ベース・自動化込み自己発見率・人間待ち日数・手戻り率）を把握。
   - `ops:status` の `local_workspace`（別セッション作業中なら `git worktree add` で隔離・L-31）と `production_health`（本番の公開状態・L-30）を確認する。
   - `docs/STATE.md`、`docs/METRICS_LOG.md`、`docs/POSTMORTEM_AND_LESSONS.md` を読む。
   - もし `npm audit --audit-level=high` やリンク/料金鮮度（`llm-pricing.ts` の `PRICING_LAST_VERIFIED` 14日以内上限・`priceEffectiveUntil` 7日以内改定予定・退役モデル非混入）で警告があれば即座に課題化する。

2. **KPI・自律度・収益・AdSense進捗の分析**:
   - **`docs/METRICS_LOG.md` の「賭けの記録」を最初に見る**（`ADR-008`）: 判定日が来たものを判定し、続ける・やめるを決める。似た条件のサイトの続報や反例が出ていないかも1回は外を調べる。
   - 目標（2027-02-20までに AdSense 月100円以上）および実験目標（自律度KPI改善）に対する現在地を評価する。
   - 週内に発生した不具合・改善Issueに `found-by:ai-judgment` / `found-by:ai-automation` / `found-by:human` / `found-by:external`（計画案件は `origin:planned`）が付与されているか確認し、`autonomy-report` の実測値を `docs/METRICS_LOG.md` の自律度KPIログへ記録する。
   - **Search Console の数字は AI が読み取る（2026-12-12 人間決定・人間に貼り付けを頼まない）**: Claude アプリ内ブラウザで次を開き、`get_page_text` で読む。閲覧だけとし、設定変更・検証の開始・URL の送信はしない。
     - 検索パフォーマンス（過去28日間。`breakdown=page` に変えるとページ別）: `https://search.google.com/search-console/performance/search-analytics?resource_id=sc-domain%3Atemotobox.com&metrics=CLICKS%2CIMPRESSIONS%2CCTR%2CPOSITION&breakdown=query&num_of_days=28`
     - インデックス登録: `https://search.google.com/search-console/index?resource_id=sc-domain%3Atemotobox.com`
     - 読み取った数字は先に `docs/gsc-snapshots.json` へ1件追加し、`npm run ops:gsc` で未登録ページ・前回差・改善条件（#102）の該当を確認する。登録済みは件数だけでなく、一覧画面（「インデックスに登録済みのページのデータを表示」）の URL をすべて書く（L-35）。検索語に個人名などがあれば載せない。表示10回以上の検索語は `breakdown=date&query=!<検索語>` で日別を見て、1日の最大表示回数を `peak_day_impressions` に書く（L-38）。
     - `docs/METRICS_LOG.md` の週次表へ、表示回数・クリック数・CTR・平均掲載順位・登録済みページ数・上位のページとクエリを記録する。アカウント名やメールアドレスは書かない。
     - ログイン画面が出たら、数字を推測せず「未取得」と記録し、再ログインだけを人間に頼む。
   - 読み取った GSC/GA4/AdSense データから、「表示回数が多いのにCTRが低いページ」「順位4〜15位ページ」「離脱率」を抽出し、改善Issue（`owner:ai`）を作成する。
   - まだデータ取得連携が未設定（またはドメイン購入前）の場合、先行してツール品質・解説独自性・内部リンク・機械監査を強化する。

3. **「気をつけます」の禁止 → 機械チェック昇格 ＆ ルール棚卸し**:
   - 直近1週間で発生したバグ・テスト失敗・人間からの指摘・手戻り・CI警告を `docs/POSTMORTEM_AND_LESSONS.md` へ **再発防止レイヤー分類（`[Tier A: Code/Test]` / `[Tier B: Harness/CLI]` / `[Tier C: Principle]`）と実装証跡パス付きで** 記録する（常時ルール追記は `Tier C` 最終手段とし、必ず既存記述を統合・退避する `1-in-1-out` 原則を守る）。
   - 再発を機械的に防げるものは、コード改善（`scripts/audit-*.mjs` / `ops_github.mjs`・単体テスト・E2E）にする。**件数のノルマはない**（目標に効かないチェックを増やさない・`ADR-008`）。
   - **ルール退役・統合レビュー（Issue #56 / Sunset 3基準）**: `AGENTS.md` / `.claude/rules/OPERATIONS.md`（各90行予算）および運用仕組みについて、①ハーネス完全代替済み、②移行フェーズ完了、③2週間連続 `null`/発動ゼロの形骸化仕組み（「CLI強制へ昇格」か「廃止」の二択）を点検し、`docs/METRICS_LOG.md` の「週次ガバナンス・ルール予算監査ログ」へ実測行数と判断を記録する。

4. **記事の下書き（毎週・2026-12-25 人間決定）**: [`docs/promotions/README.md`](../../../docs/promotions/README.md) に従う。
   - note: 翌週分の1本を下書きし、投稿を `owner:human` Issue に頼む（投稿の依頼は1つの Issue にまとめる）。前週分の公開を確かめ、URL を記録する。
   - Qiita: その週の失敗・不具合・人間の指摘（良かった点も、従うと困った点も）を題材の一覧に足す。まとまった題材があれば下書きする。無理に毎週書かない。

5. **週次レポート記録（リモートCIリリースゲート）**:
   - `docs/METRICS_LOG.md` と `docs/STATE.md` に今週の総括・来週の最優先3アクションを記録する。
   - 変更をブランチへコミットし、`npm run check:all` を通して Push・Draft PR 作成後、`node scripts/ops_github.mjs ready-pr <pr_number>` でリモートCIの全通過を実測確認してから報告する。
