# AutoGrowth Studio 運用細則 (`.claude/rules/OPERATIONS.md`)

本ファイルは [`AGENTS.md`](../../AGENTS.md) を技術・運用レベルへ落とし込んだ実務規範である。

---

## 1. サイト・技術アーキテクチャ規約

- **プラットフォーム名**: `TemotoBox`（入力データ送信ゼロ・ブラウザ完結の実務ワークベンチ）
- **技術スタック**: Astro（`output: 'static'` SSG）＋ React 18 Islands（`client:load` / `client:idle`）＋ TypeScript（strict）＋ Tailwind CSS v4
- **ホスティング**: Cloudflare Pages（商用利用可・無料枠）＋ 独自ドメイン（Cloudflare Registrar 原価運用）
- **禁止構成**: `*.github.io` / `*.pages.dev` / `*.vercel.app` での AdSense 申請、Vercel Hobby での広告収益運用、初期HTMLが空になる純粋SPA。

---

## 2. コンテンツ品質・SEO・AdSense規約

- **1ツール1検索意図・充実テキスト**: 各ツールページへ 1,200 文字以上の静的解説・検証手順・FAQ 4問以上を含める。
- **量産スパム防止**: ツールページ間の 3-gram Jaccard 類似度を `0.55` 未満、`<title>`/`<meta description>` 重複 0 件を `audit:seo` で強制。
- **必須法務4ページ**: `/privacy/`（外部送信規律・GA4/AdSense分離・CMP・`localStorage`）、`/terms/`（免責・規約）、`/about/`（非送信設計・DevTools検証）、`/contact/`（ゼロPII窓口）。
- **AdSense審査前ルール**: 審査通過前は日本語（`/`）単一言語を維持し、ダミー広告枠は出さない（`PUBLIC_ADSENSE_CLIENT` 設定時のみ描画）。合格後に `/en/` 展開を実施する。

---

## 3. GitHub Issue・ラベル・PR運用規約

- GitHub 操作は必ず `node scripts/ops_github.mjs`（`npm run ops:*`）経由で行う。
- **`owner:human` Issue**: 先頭に `[Human]` を付け、手順・判断根拠・AI推奨案・完了条件チェックボックスを明記する。Close 済み課題とコメントは `ops:status` で検知し後続へ繋ぐ。
- **`owner:ai` トリアージと一次検証**: `unlabeled_trusted_issues` を最優先トリアージし（L-12 信頼境界）、変化の速い事実（LLM料金・法令等）は必ず当日の公式一次ソースを検証する（`llm-pricing.ts` 更新時は検証日・URL・確認者を記録）。
- **作業量（日次の決まり・2026-12-25 人間承認・上限なし）**: 週次は見直しと判定がそろったら終える（`audit-and-evolve`）。日次は、1回の量に目安や上限を置かない。関門を動かす作業が、人間か外部（Google など）の返事待ちだけになるまで進める。待ちの間は、AI だけでできる実測や前提の確認を先に探す。終えるときは「何を待っているので止めたか」を報告する。量を稼ぐための作業（ページの量産・説明の水増し）はしない。
- **PR のまとめ方**: 小さな変更（文言・設定・軽い修正）は関連するものを 1 PR に統合する。新規ツールや大きな構成変更は専用 PR にする。
- **2層ブランチ運用と3層ハーネス強制**:
  - 通常作業は最新 `dev` から作業ブランチを切り `dev` 宛て Draft PR を作成する。
  - `origin/main` が `origin/dev` より先行・競合時は、変則リリースPRや未マージ `main` を混ぜた連鎖PRを禁止し、`AGENTS.md` §3-2（Tier 2）に従い `main ➔ dev` 同期または事前相談を先行する（`.claude/settings.json` のフック・`ops_github.mjs`・`ci.yml` で物理拘束）。
  - ドキュメント・ルール専用PR（`docs/**`, `.claude/{agents,skills,rules}/**`・`CLAUDE.md`, `.github/ISSUE_TEMPLATE/**`, `README.md`, `AGENTS.md` のみ）は軽量検証のみ実行する。`ready-pr` 全通過前の Ready 昇格、`main`/`dev` 直Push、自己マージは厳禁。

---

## 4. 機械的品質ゲート（`npm run check:all` ＆ リモートCI）

コード変更PRは下記 1〜10 すべて、ドキュメント専用PRは `audit:ci-parity && node scripts/audit-org-memory.mjs --docs-only`＋リモート軽量CI全通過を完了条件とする（`llm-pricing.ts` 変更PRは `audit:memory:freshness` も必須）：
1. `npm run typecheck` (`astro check && tsc --noEmit`)
2. `npm run test` (Vitest 単体・ベンチマーク・property test・ハーネス単体テスト)
3. `npm run build` (Astro 静的ビルド)
4. `npm run audit:security` (禁止通信・危険構文・絵文字禁止・`_headers`・OSSライセンス)
5. `npm run audit:seo` (文字数・重複・JSON-LD・リンク・類似度・無条件ゼロ送信禁止 L-14)
6. `npm run audit:memory` (永続メモリ・ツール/テスト整合・料金構造・L-12信頼境界・ハーネス設定・ルール予算警告)
7. `npm run audit:ci-parity` (`.node-version` 統一・ロックファイル整合)
8. `npm run test:e2e` ＆ `npm run test:e2e:ads` (PC/モバイル・外部送信0件・広告有効時入力漏洩0件)
9. 依存変更時のクリーン `npm ci` 通過確認
10. `node scripts/ops_github.mjs ready-pr <pr_number>` によるリモートCI全ジョブ `success` 確認

---

## 5. サブエージェント協働ルール

- 調査・分析・決定・実装は統括（00）が一貫して行う（[ADR-008](../../docs/ADR/ADR-008-evidence-first-organization.md)）。大きな取り組みは、作る前に外の事例と原データで前提を確かめ、判定日を決める。
- 招集するのは、賭けの決定と判定・ルール例外・**人間指摘による方針反転**のとき `05 devils-advocate-critic`、セキュリティ境界・外部通信・法務文言のとき `03 security-privacy-officer`、大きな画面変更のとき `02`、外の事例を広く集めるとき `01`。結論を伏せてフラットな材料を渡す。同じ AI の賛成は裏付けに数えない。
