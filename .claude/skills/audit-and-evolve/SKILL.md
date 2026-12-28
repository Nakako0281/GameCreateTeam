---
name: audit-and-evolve
description: 週次振り返りと自己進化スキル。直近1週間のPR・Issue・KPI・エラーや審査結果を総括し、POSTMORTEM更新と「新しい機械チェックルール（または構造改善）」をリポジトリへ実装する。
---

# 週次振り返り ＆ 自己進化スキル (`audit-and-evolve`)

## 目的
「同じ失敗を繰り返さない」「チャットのたびに記憶を失わない」「人間もAIもミスしても仕組みが止める」組織を維持・強化する。

**週次は、見直して判定し、来週の仕事を最大3つの Issue にするところまで。** 作った本人が作りながら判定すると甘くなるため、作るのは日次に渡す（サイト・測定・記事はフックで実行できない・L-43）。記録・判定・Issue がそろったら終える。

## 週次手順（毎週月曜・アプリの定期タスク）

1. **過去1週間の事実収集**:
   - `git log --since="7 days ago" --oneline` で変更履歴を確認。
   - `npm run ops:status` および `node scripts/ops_github.mjs list-issues --state all` / `list-prs --state all` で、完了・滞留・人間待ち日数を把握。クラウドの定期タスクの実行結果（RemoteTrigger の `list_runs`）と、アプリの定期タスクの履歴（`list_task_runs`）も見る。
   - `ops:status` の `local_workspace`（別セッション作業中なら `git worktree add` で隔離・L-31）と `production_health`（本番の公開状態・L-30）を確認する。
   - `docs/STATE.md`、`docs/METRICS_LOG.md`、`docs/POSTMORTEM_AND_LESSONS.md` を読む。
   - もし `npm audit --audit-level=high` やリンク/料金鮮度（`llm-pricing.ts` の `PRICING_LAST_VERIFIED` 14日以内上限・`priceEffectiveUntil` 7日以内改定予定・退役モデル非混入）で警告があれば即座に課題化する。

2. **KPI・自律度・収益・AdSense進捗の分析**:
   - **`docs/METRICS_LOG.md` の「賭けの記録」を最初に見る**（`ADR-008`）: 判定日が来たものを判定し、続ける・やめるを決める。似た条件のサイトの続報や反例が出ていないかも1回は外を調べる。
   - 目標（2027-02-20までに AdSense 月100円以上）に対する現在地を評価する。
   - **自律度は2つだけ記録する（`ADR-008` §5）**: `docs/METRICS_LOG.md` の「自律度の指標」に、①人が押さずに始まり、最後まで終えた回数 ②方向の誤り（何を作るか・何を信じるか・いつ出すかの誤り）と、それを先に見つけたのが AI か人間か。0件なら0件と書く。
   - **Search Console の数字は AI が読み取る（2026-12-12 人間決定・人間に貼り付けを頼まない）**: Claude アプリ内ブラウザで次を開き、`get_page_text` で読む。閲覧だけとし、設定変更・検証の開始・URL の送信はしない。
     - 検索パフォーマンス（過去28日間。`breakdown=page` に変えるとページ別）: `https://search.google.com/search-console/performance/search-analytics?resource_id=sc-domain%3Atemotobox.com&metrics=CLICKS%2CIMPRESSIONS%2CCTR%2CPOSITION&breakdown=query&num_of_days=28`
     - インデックス登録: `https://search.google.com/search-console/index?resource_id=sc-domain%3Atemotobox.com`
     - 読み取った数字は先に `docs/gsc-snapshots.json` へ1件追加し、`npm run ops:gsc` で未登録ページ・前回差・改善条件（#102）の該当を確認する。登録済みは件数だけでなく、一覧画面（「インデックスに登録済みのページのデータを表示」）の URL をすべて書く（L-35）。検索語に個人名などがあれば載せない。表示10回以上の検索語は `breakdown=date&query=!<検索語>` で日別を見て、1日の最大表示回数を `peak_day_impressions` に書く（L-38）。
     - `docs/METRICS_LOG.md` の週次表へ、表示回数・クリック数・CTR・平均掲載順位・登録済みページ数・上位のページとクエリを記録する。アカウント名やメールアドレスは書かない。
     - ログイン画面が出たら、数字を推測せず「未取得」と記録し、再ログインだけを人間に頼む。
   - 表示が多いのに CTR が低いページと、順位4〜15位のページがあれば、改善 Issue（`owner:ai`）にする。

3. **失敗を、文章ではなくシステムで止める**（L-44）:
   - 1週間のバグ・手戻り・人間の指摘を `docs/POSTMORTEM_AND_LESSONS.md` に記録する。まず「実行できなくする」（hooks の deny・CLI の拒否・CI の失敗・権限や道具を渡さない・担当を分ける）を考え、テストで確かめる。文章だけの対策は、システムで止められない理由が無いと検査で落ちる。
   - 仕組みで代わりになった文と、2週間使われていない仕組みを消す。行数と判断を `docs/METRICS_LOG.md` の監査ログへ記録する。

4. **記事は、確認と題材決めまで**（執筆は日次）: [`docs/promotions/README.md`](../../../docs/promotions/README.md) に従う。
   - note: 前週分の公開を確かめて URL を記録し、翌週分の題材を決める。下書きが済んでいれば、投稿を `owner:human` Issue に頼む（投稿の依頼は1つの Issue にまとめる）。
   - Qiita: その週の失敗・不具合・人間の指摘（良かった点も、従うと困った点も）を題材の一覧に足す。

5. **週次レポート記録（リモートCIリリースゲート）**:
   - `docs/METRICS_LOG.md` と `docs/STATE.md` に今週の総括・来週の最優先3アクションを記録する。
   - 変更をブランチへコミットし、`npm run check:all` を通して Push・Draft PR 作成後、`node scripts/ops_github.mjs ready-pr <pr_number>` でリモートCIの全通過を実測確認してから報告する。
