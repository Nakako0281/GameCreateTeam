# 現在地ダッシュボード (`docs/STATE.md`)

> **単一真実（Single Source of Truth）**: 新しいチャットセッション・日次定例・週次振り返りは必ず本ファイルと `npm run ops:status` から開始すること。

- **最終更新日**: 2026-12-18
- **運用フェーズ**: `Phase 2 本番公開完了・Wave 3 全4ツール実装完遂（https://temotobox.com/ 本番10ツール稼働中＋11本目 regex-tester-jp PR提出）`
- **収益目標**: **2027-02-20 までに Google AdSense 月 100 円以上**（達成後は月 1,000 円 → 10,000 円へ拡大）
- **組織の本当の目的（2026-12-18 人間確認・`AGENTS.md` §1）**: AI が自律的に判断・実行し、仕組みで進化し続ける組織をつくること。AdSense 収益はその組織が機能しているかを測る最初の試験。毎日の日次運用では、これを前提に「どうすれば収益目標に近づくか」のタスクを作って消化する
- **マージとリリースの曜日（2026-12-18 人間決定・`ADR-007` §3-3）**: `dev` 宛ての Ready な PR は毎週**水曜と土曜**に人間がまとめてマージする。**土曜の日次運用では、AI が `dev` → `main` のリリース PR を用意する**（`branch_sync` が `content_diverged` なら Tier 2 で止める）。記事は note（運営者アカウント nakako）に投稿する
- **毎日の判断に使う物差し（2026-12-18 人間決定・`ADR-007` §4）**: 2027-02-20 までに再申請を済ませ、検索クリックを直近28日で100件（中間判定は1月中旬・1月末）。日々の判断はこの物差しで行い、上の収益目標は期日の評価にだけ使う。月100円のための近道（条件を満たす前の再申請・ページの量産・誤クリックを誘う広告配置）は禁止。2/20 に元の目標で判定し、未達なら POSTMORTEM に原因を残して、次の目標を人間の承認で決める
- **対象リポジトリ**: `Nakako0281/GameCreateTeam`（旧 GameCreateTeam v1 はタグ `archive/game-create-team-v1` で保全済み）
- **ブランド / サイト名**: **TemotoBox**（生成AI・社外共有前の下ごしらえ特化型・検証可能なブラウザ完結実務ワークベンチ／`ADR-004`）
- **テスト環境URL**: Cloudflare Workers / Pages（`*.workers.dev`・`*.pages.dev` ともに `X-Robots-Tag: noindex, nofollow` 保護済み、`PUBLIC_NOINDEX=true` でバナー・meta制御可）
- **本番URL**: **`https://temotobox.com/`**（2026-11-30 に Cloudflare Registrar 購入・PR #92 本番マージ＆HTTP 200 OK / HSTS / CSP 疎通確認済み）
- **AdSense状態**: **不合格（2026-12-13 に人間から共有。理由は「有用性の低いコンテンツ」）**。再申請は日付ではなく条件で決める（`ADR-007` §3）。経緯（2026-12-05 審査リクエスト済み。2026-12-10 に本番の `/ads.txt` と所有権確認 meta タグの配信を確認。2026-12-05 人間がアカウント作成・パブリッシャーID `ca-pub-4827778511264098` 取得。広告スクリプトを読み込まない meta タグ＋`/ads.txt` で所有権確認 ➔ 人間が審査リクエスト。広告スクリプト本体（`PUBLIC_ADSENSE_CLIENT`）は審査通過後に `LEGAL_AND_COMPLIANCE_CHECKLIST.md` §4-3 の手順で有効化）
- **AI実行環境**: **Claude Code**（2026-12-05 に Gemini / Antigravity から全面移行・`ADR-006`）。入口は `CLAUDE.md`、細則 `.claude/rules/OPERATIONS.md`、メンバー `.claude/agents/`、スキル `.claude/skills/`、ハーネス `.claude/settings.json`。旧設定はタグ `archive/gemini-antigravity-v1` で保全。AI の定期実行は 2026-12-05 に Claude デスクトップアプリの定期タスクへ再登録済み（`autogrowth-daily-ops` 毎日 9:00 / `autogrowth-weekly-retro` 毎週月曜 10:00、Auto モード）
- **本番の状態（2026-12-08 リリース後に実測）**: PR #122 で `main` へリリース済み（本番コミット 8c5b323）。全16ページで表示・CSP・canonical が正常、文字化け0件、`http://` は `https://` へ301転送。Cloudflare Web Analytics の自動差し込みは人間の設定で停止済み（#123 完了）。本番監査の検出は0件、実ブラウザでも外部通信0件。本番監査は `npm run audit:production` で行い、`ops:status` の `production_health` に表示する（L-30・L-32）。別の作業フォルダでもローカルガードが働くよう修正済み（#119・案A）。対象を特定できない `git commit` / `push` は人間確認になるので、フォルダは変数ではなく実際のパスで書く。来週の最優先3件は `docs/METRICS_LOG.md` の Week 4 を参照
- **GA4 / GSC接続**: GSC 登録済み（2026-12-05 人間）。GA4 は #102 決定（案A）により #94 の CSP 対応＋同意管理（CMP / Consent Mode v2）が揃うまで保留。**2026-12-12 人間決定：毎週の貼り付けは廃止し、AI がアプリ内ブラウザで読み取る**（週次の `audit-and-evolve` で実施。2026-12-13 の値: 表示59回・クリック2回・公開16ページ中15ページ登録、`image-exif-cleaner` が未登録。生データは `docs/gsc-snapshots.json`、分析は `npm run ops:gsc` と `docs/METRICS_LOG.md`。**2026-12-13 の定期タスクではログインが引き継がれず、人間の再ログインが必要だった**）

---

## 1. 実装済みコンテンツ（公開中11ツール ＋ 一時保留1 ＋ 法務4ページ）

| 種別 | URLパス | 状態 | 概要 |
| :--- | :--- | :---: | :--- |
| トップページ | `/` | 強化済み (2026-12-02) | ファーストビュー即アクセス型レイアウト・`/#tools` 見出しアンカー＆ヘッダー高さ連動スクロール位置補正（#98）・モバイル2段スリムナビ（#93） |
| Tool 1 | `/tools/ai-pii-masker/` | 強化済み (2026-12-03) | AI入力前・個人情報（PII）自動マスキング＆回答復元（電話番号表記ゆれ・`KEY=値`/JSON/DB URL秘密値・文脈氏名検出・独立ブラインドホールドアウト45件検証 [全体Strict 91.8%/Zero-Leak 93.8%/Precision 96.1%]・Chip UI／#95, #97, L-21, L-22） |
| Tool 2 | `/tools/llm-cost-calculator/` | 一時非公開調整中 (#88, #90) | `status: 'planned'`・`_llm-cost-calculator.astro` へ退避しルーティング/Sitemap/日次鮮度アラート(#83)から分離済み。2026-12-10 に UI 再設計スライス1（結論カード「最安・予算内で最も高性能・最高性能」、詳細条件の折りたたみ、表の列ソートとスマホ3列化、散布図のキーボード操作）を PR #128 で `dev` マージ。2026-12-11 にスライス2（散布図を表示幅どおりに描いてスマホでも文字を実寸11pxに、狭い画面ではパレート最適を番号ラベル化して一覧と対応、ラベルの重なり・マーカー被り0件を単体テストで固定）を PR #129 で `dev` マージ。棒グラフタブは残す。2026-12-12 に公式料金ページとの差分検知を PR 提出。残りは料金表の更新と再公開（#90） |
| Tool 3 | `/tools/csv-encoding-fixer/` | 刷新済み (2026-11-22) | Excel CSV文字化け修復（Shift-JIS ⇔ UTF-8 BOM付）＆列マスキング（ドロップ対応単一枠化） |
| Tool 4 | `/tools/image-exif-cleaner/` | 刷新済み (2026-11-22) | 画像 EXIF/GPS位置情報 完全削除＆WebP/JPG/PNG一括軽量化（ドロップ枠最上段配置・設定簡素化） |
| Tool 5 | `/tools/pdf-redactor/` | 実装済み (2026-11-26) | PDF「真の墨消し（黒塗り/白塗り）」＆Info/XMPメタデータ完全削除（全ページ画像化・PII候補1クリック提案・処理後0文字/0件再検査証明） |
| Tool 6 | `/tools/pdf-organizer/` | 実装済み (2026-11-27) | PDF 完全ローカル結合・範囲分割（ZIP一括出力）・90度回転・白紙挿入・A4縦統一＆ページ単位注釈/XMP/不要構造除去＋再スキャン証明 |
| Tool 7 | `/tools/ai-markdown-formatter/` | 実装済み (2026-11-22) | AI出力（Markdown・表）➔ Word書式付きHTML・Excel用TSV/BOM付CSV・Slack mrkdwn・平文整形（外部画像遮断・数式インジェクション防御付き） |
| Tool 8 | `/tools/config-sanitizer/` | 実装済み (2026-11-22) | `.env`・JSON/JSONC・マルチドキュメントYAML（K8s Secret含む）・JSONLログの非破壊秘匿値マスク＆`.env.example`生成・相互変換 |
| Tool 9 | `/tools/text-cleaner/` | 強化済み (2026-12-02) | 不可視文字・康煕部首/部首補助（常用漢字修復）・CP932機種依存（`㍿`/二重丸数字含む）X線検査＆既定`form-csv`変換・モバイルバッジカード内折り返し対応（#89, #93, L-20, L-21） |
| Tool 10 | `/tools/offline-qr-password/` | 実装済み (2026-11-29) | 社内/来客Wi-Fi（特殊文字1パスエスケープ・IEEE 802.11規格検査・掲示用案内カード印字）＆URLのSVG/PNG QR作成＋CSPRNG生成・NIST SP 800-63B-4実質エントロピー診断（#34 Wave 3 優先②） |
| Tool 11 | `/tools/jp-business-days/` | 強化済み (2026-12-02) | 日本の営業日・稼働日数計算＆納期逆算・支払期日・和暦シミュレーター（2019〜2035年祝日法・振替/国民の休日・PC/モバイル計算方向ボタン＆休日調整select幅適正化／#34, #93, L-21） |
| Tool 12 | `/tools/regex-tester-jp/` | 実装済み (2026-12-04) | 日本語実務向け 正規表現ビジュアルテスター＆置換検証（インボイス番号・法人番号MOD 9検査用数字自動検算・電話/郵便・全角カナ・漢字`\p{Script=Han}`・和暦プリセット10種＋色分けハイライト・置換・ReDoS静的診断／#34 Wave 3 優先④完遂） |
| 法務ページ | `/privacy/` | 更新済み (2026-12-08) | プライバシーポリシー・電気通信事業法 外部送信規律公表・CMP記載（入力データ送信ゼロ＋GA4/AdSense分離明記） |
| 法務ページ | `/terms/` | 更新済み (2026-11-22) | 利用規約・免責事項（設定ファイル・ログ秘匿化の免責＆露出キー無効化案内を追記・H1フレーズ制御適用） |
| 法務ページ | `/about/` | 更新済み (2026-12-08) | 入力データ非送信設計・DevTools検証手順（GA4/AdSense通信と入力処理の分離検証手順へ統一・L-14） |
| 法務ページ | `/contact/` | 刷新済み (2026-11-23) | ユーザー向けフィードバックテンプレート（`user_feedback.md`）直結のお問い合わせ窓口（L-11, L-14） |

---

## 2. 最新の機械チェック結果 ＆ オープンIssue状況

- `npm run check:all`: `.node-version` / ロックファイル整合監査（`audit:ci-parity`）、決定論的組織メモリ＆信頼境界監査（`audit:memory`：L-09 退行ガード・L-11 公開境界・L-12 テンプレート/信頼境界分類・L-13 `scheduledPricing` 構造検証・L-22 内部ベンチマーク対外引用禁止＆ホールドアウト実在検査）、`audit:seo` 内の **無条件ゼロ送信表現機械検出（`findUnqualifiedZeroSendClaims` / L-14）** ＆ **JSバンドルサイズ予算（`validateJsBundleBudget` / #59）**、Vitest 内の **独立ブラインドホールドアウトCI別枠計測（`pii-holdout.test.ts` / L-22）**、Playwright による **`h1` 文節/単語途中折り返しゼロ物理計測（`L-10`）** ＆ **全16ルート・`<details>`展開・動的サンプル状態の要素単位はみ出し/重なりゼロ検査（`assertNoLayoutViolations` / `L-21`）** とビルド時バージョン表示確認、さらに **広告(AdSense)・GA4有効ビルドでの公開全11ツール入力漏洩ゼロ証明（`npm run test:e2e:ads` / L-14）** を含む全9ゲート + リモート GitHub Actions CI（`wait-ci` / `ready-pr` ゲート）を標準装備。
- **アクセシビリティ＆文字化けゲート（#59 / L-28・2026-12-08）**: `tests/e2e/a11y.spec.ts` が全16ルート×PC/モバイル・サンプル実行後・各タブを axe（WCAG 2.1 A/AA）で検査し違反0件を強制。`tests/e2e/site.spec.ts` は1ルート/1ツール1テストへ分割し、外部送信・実行時エラー・ブラウザ保存・URL混入0件をツールごとに証明。ルート一覧は `tests/e2e/support/site.ts` へ一本化。`audit:seo` は公開HTMLの NUL / U+FFFD を検出する。
- **時刻依存鮮度ゲートの分離（`L-13`）**: 14日鮮度および `priceEffectiveUntil` 期限切れチェックは `--time-sensitive`（`npm run audit:memory:freshness`）へ分離し、日次監視（`.github/workflows/daily-freshness-check.yml` 毎日 08:30 JST・`audit:memory --docs-only --time-sensitive`）および `src/data/llm-pricing.ts` 変更PRのみで失敗判定する（※ `llm-cost-calculator` が `planned` 一時保留中の間は鮮度/期限アラートを自動抑止）。
- **外部入力の信頼境界（`L-12`）**: `ops_github.mjs` は `OWNER`/`COLLABORATOR`/`MEMBER` と公式 `github-actions[bot]`（`type: Bot`）・同一リポPRのみを信頼し、外部Issue・外部コメント・フォークPRは隔離して本文/タイトルをデフォルト省略する。
- **運用ルール刷新（`L-09` & 人間待ち3日ルール）**: タスク規模（Size S / M / L）と関連性に応じて1セッションあたり目安 3〜4pt を自律バッチ消化する **Adaptive Batching** 運用。ドキュメント専用PRは軽量検証（`audit:ci-parity` ＋ `audit:memory --docs-only`）で高速完了し、`owner:human` Issue の3日以上滞留時は分割案・代替案付きでリマインドする。
- **ガバナンス ＆ 3層ハーネス（`ADR-005` / L-15 / #55 / #56）**: `.claude/settings.json` ＋ `scripts/hooks/`（`SessionStart` 乖離警告、`PreToolUse` の `main`/`dev` 直操作 `deny` ＆ 保護ファイル/`main` PR `ask`）、`ops_github.mjs`（`status` の `branch_sync`・`create-pr` の `main`/連鎖ガード・`ready-pr` の `.github/pull_request_template.md` 必須見出し/PC・モバイル自己受け入れ証跡/料金一次ソースURL検証）、`.github/workflows/ci.yml`（`base_ref=main` サーバーゲート）を標準装備。常時読み込みルールも純減完了（Issue #56 クローズ済み）。
- **人間向けやることリスト（`L-25`）**: `.github/workflows/human-todo-board.yml` ＋ `scripts/human-todo-board.mjs` で、`github-actions[bot]` がピン留めIssue「[Human] あなたのやることリスト（自動更新）」（ラベル `type:todo-board`）を毎日08:00 JST・Issue/PRイベント時に更新し、新規項目のみ人間を @メンション通知。週次データ共有 Issue の自動起票は 2026-12-12 に廃止（AI が読み取るため。`main` へのリリースまでは旧ワークフローが土曜に起票する。届いたら AI がクローズする。12/12 分の #134 はクローズ済み）。
- **人間の待ち行列の可視化（`L-24`）**: `ops:status` 先頭の `human_action_queue`（`summary.human_action_queue_total`）に、`owner:human` の人間タスク（`human_task`）と `owner:ai` + `status:blocked-by-human` の人間判断待ち（`decision_waiting`）を統合表示し、72時間滞留判定・最新コメント取得も同キューへ拡張。2026-12-05 時点のキュー: #102（GSC/GA4 計測方針）・#94（本番CSP方針、同日 `status:ready` ➔ `status:blocked-by-human` へ付け替え）。Tier 2 で停止する際は必ず `status:blocked-by-human` を付与すること。
- **ブランチ同期状態（2026-12-05 更新）**: PR #110（リリース）・#111（Claude Code 移行）マージ後、`main` はリリースのマージ記録1件だけ先行（ファイル差分0）。L-27 によりこれは乖離扱いせず、同期PR不要のまま次のリリースPRを出せる。`ops:status` の `branch_sync.sync_kind` が `content_diverged` のときだけ Tier 2。以下は過去経緯: PR #99（`main ➔ dev` 同期）・PR #100（#75 保護WF統一）・PR #101（#93/#98/#97 UI修正）・PR #103（#95 PII強化＆ブラインドホールドアウト）・PR #104（#96 自律度KPI 4分類＆記事02帰属修正）が `dev` マージ完了済み（`main_ahead_by = 0`, `dev_ahead_by = 10`）。また `ops:status` の `open_human_issues` に信頼済み最新コメント（`latest_trusted_comment`）を自動同梱し、人間からの日程連絡・質問の見落としを防止（`L-19`）。
- **クラウド実行環境の GitHub 接続（L-29）**: `ops_github.mjs` は `HTTPS_PROXY` があるとき、プロキシを使う設定で自分自身を1回だけ再実行する。ローカルPCの動作は変わらない。
- **Milestone 2 (`M1: Local MVP & 12 Tools`, 期限 2026-12-05)**:
  - Issue #32 `[Human] Cloudflare Pages テスト環境（*.pages.dev）実機確認 ＆ 独自ドメイン購入判断` (`owner:human`, **2026-12-02 クローズ完了**：`https://temotobox.com/` 本番公開・疎通完了)
  - Issue #68 `[Human] GitHub Branch Rulesets の設定` (`owner:human`, **2026-12-04 クローズ完了**)
  - Issue #33 / #57 / #89 (`owner:ai`, `status:done`, クローズ済み)
  - Issue #34 `[AI] Wave 3（第3弾4ツール）の実装` (**2026-12-06 `status:done` クローズ完了**：4ツールすべて `dev` マージ＆PR #110 で `main` リリース済み)
- **Milestone 3 (`M2: Custom Domain, Production Launch & AdSense Approval`, 期限 2026-12-25 / `https://temotobox.com/` 本番公開完了・12月上旬〜中旬申請予定)**:
  - クローズ済み: Issue #93 / #98 / #97（PR #101 `dev` マージ＆クローズ完了）、Issue #66（公開記念技術記事投稿・**2026-12-04 クローズ完了**）
  - Issue #94 `[AI] GA4/AdSense有効化前の本番CSP実環境検証` (`owner:ai`, `priority:p1`, **2026-12-05 人間決定：Phase 1 実装 ＋ Phase 2 は案2-A（Pages Functions nonce Strict CSP）**。2026-12-07 Phase 1（PR #114）`dev` マージ完了：`_headers` に `form-action 'none'`・`frame-ancestors 'none'`・`worker-src 'self' blob:` と GA4 公式ドメイン（2026-12-06 一次ソース確認）を追加、`tests/e2e/csp-headers.spec.ts` で `_headers` 実適用・全16ルート＋PDF.js Worker の CSP 違反0件を証明、`audit:security` に退行ガード、`LEGAL_AND_COMPLIANCE_CHECKLIST.md` §4 に Report-Only 観測手順。**2026-12-08 人間決定：Phase 2 は案C**（本番は Workers 静的配信で案2-A は動かないため変更。広告ページだけ CSP を緩和し、機密性の高い5ツールは広告も GA4 もなし）。同日 PR 提出。残: 審査通過後の実広告での Report-Only 観測と `enforce` への切り替え)
  - Issue #102 `アナリティクスについて` (`owner:ai`, `type:seo-growth`, `priority:p1`, `status:ready`, `origin:planned`, **2026-12-05 人間決定：GSC 先行・GA4 は案A・データ共有は毎週土曜**。以下は当時の提案経緯: **2026-12-03 トリアージ完了・`01/06`＆`03/05` 独立監査済みTier 2提案提示済み**：GSC最優先 ➔ #94後GA4標準PV［拡張計測のフォーム/検索/DL OFF・GoogleシグナルOFF］➔ 合格後AdSense、Cloudflare Web Analytics自動挿入OFF維持、認証鍵ゼロPhase 1スナップショットPDCA・GA4先行時のEEA/UK［GDPR］扱い等3論点につき人間判断待ち)
- **その他 AI運用・品質強化バックログ**:
  - クローズ済み: Issue #95（PR #103）、Issue #75（PR #100）、#93/#98/#97（PR #101）、#88/#83/#89/#79/#55/#56
  - クローズ済み（2026-12-06）: Issue #96（PR #104・自律度KPI 4分類／L-23）
  - 残バックログ: Issue #90（`llm-cost-calculator` 再公開基盤＋UI全面再設計）、Issue #59（スライス2＝E2Eのツール別分割・axe 導入・本番文字化け修正を 2026-12-08 に PR 提出。2026-12-11 人間決定：問い合わせ窓口は残す（法的義務はなく AdSense 要件にも明記はないが、審査中に外さない）。同日 `/contact/` の「メール準備中」表記を削除（作成中ページと見られないため）。審査通過後に、メールアドレスを集めない匿名 Google フォームを GitHub Issue と併設する（フォーム作成は人間）。2026-12-12 人間決定：リポジトリは公開を続け、改名は審査後に改めて判断。同日、`dev` マージ済みの旧ブランチ58本を削除（SHA は #59 のコメントに記録。未マージの6本は残す）。残りは審査後の匿名フォームと改名の判断だけ）
- **Milestone 4 (`M3: Growth PDCA, EN Expansion & 100 JPY/mo`, 期限 2027-02-20)**: 収益化・英語展開・週次PDCA目標。

---

## 3. 次セッションの実行プラン（Next Action）

0. **方針（2026-12-13 人間承認・`ADR-007`。同日朝の「最優先3件」はこれで置き換え）**: ツールの本数は増やさず、今ある11本を厚くし、使ってもらう活動を並行する。①弱点の修正（「追加予定」欄の削除と2027年の月末支払日の早見表は PR 提出。運営者情報・連絡先・利用規約に残る非公開ツールの説明は、人間の回答待ち）。②有望な3〜5本に実際に試した結果を載せる（2026-12-14 に `text-cleaner` の1本目を PR #139 で `dev` マージ。2026-12-17 に2本目の `csv-encoding-fixer` を PR 提出: 直る例4件と注意が要る例4件。あわせて、Shift-JIS で書き出すと「?」に化ける文字（¥・𠮷・ダッシュなど）を黙って失っていた不具合を、出力形式で Shift-JIS を選んだときの警告で修正。2026-12-18 に3本目の `jp-business-days` を PR 提出: 土日だけを除く数え方（祝日を渡さない WORKDAY 関数と同じ）とのずれ4件と、設定で答えが変わる例4件。2026-12-18 夜に4本目の `ai-pii-masker` を PR #149 で提出: 既定の設定で隠せた例4件と、隠れない・隠しすぎる例4件（敬称の無い名字・住所・英語名・バージョン番号）。あわせて、全角で書いた電話番号・郵便番号・カード番号・12桁番号が素通りしていた不具合を修正。`pdf-redactor` はブラウザでのPDF描画が要りページ作成時に計算しにくいため、4本目は計算を純粋な関数で再現できる方を先にした。5本目の候補は `config-sanitizer`）。③事務・経理向けの記事を週1本（12/14 週分の `docs/promotions/04-draft-2027-month-end-payment-days.md` は 2026-12-18 に人間が note へ投稿し、Qiita の1本目から note へリンクした。URL は同ファイルの冒頭と #147。次は 12/21 週分の下書き）。**#90・運用の仕組みの新設・GA4・`/en/` は再申請まで止める**（下の2と3も、再申請の見通しが立つまで保留）。人間の回答待ち（#142）: 載せる名前とメールアドレス、目標の置き換え、週2回のマージと記事投稿の可否。
1. **`image-exif-cleaner` の未登録を 2026-12-20 以降の最初の週次で判定**: それまで編集しない。登録済みなら終了。12/06 より後に再クロールされても未登録なら内容を1回で補強して28日間は触らない。再クロールがなければ登録リクエストを人間に依頼する。サイトマップは Search Console へ未送信（人間の操作・効果は限定的）。2027年1月中旬に目標の中間判定を行う。日次・週次の定期タスクは 2026-12-13 時点でも停止中（手動実行のみ）で、再開は人間の判断待ち。
2. **#94 Phase 2（案C）を審査通過後に有効化**（実装は PR #121 で本番反映済み・広告と GA4 は無効のまま）: 手順は `LEGAL_AND_COMPLIANCE_CHECKLIST.md` §4-3、決定は `ADR-002` §3。有効化の前に同意管理（CMP）が必要。機密性の高い5ツールには広告も GA4 も載せない（2026-12-08 決定）ため、その閲覧状況は GSC で見る。GA4 は #102 案A により CMP / Consent Mode v2 完了後に標準PVのみで有効化する。
3. **#90 の続き**: 2026-12-12 人間決定により、自動更新は「差分を検知して Issue を起票」まで（コードの書き換えと PR の自動作成はしない。書き込み権限と鍵の管理を増やさないため。PC が止まっている間は修正PRが遅れる）。同日、`scripts/check-llm-pricing.mjs`（`npm run check:pricing`）と `.github/workflows/daily-pricing-check.yml`（毎日 07:40 JST）を PR 提出。**既定ブランチが `main` のため、毎日の実行は本番リリース後に始まる**。リリース後に手動実行し、GitHub Actions からも4社を読めることを確認する（手元では確認済み）。ツールが非公開の間はログに残すだけで起票しない。次は料金表の更新と再公開: 2026-12-12 の実測で、表の15モデルの現在の単価はすべて公式と一致。ただし `gemini-4-argon` は 12/15 に Gemini 4 Carbon へ自動転送されるので置き換え、`gpt-6.3-astra` などの追加を検討し、スコアの出典も確認する。
- **2026-12-18 の日次確認（2回目・夜に人間が手動実行）**: #147（note のアカウント作成と月末払いの記事の投稿）が人間により完了（note と Qiita の URL をコメント済み）。記録して #147 をクローズした。人間の待ち行列は0件、オープンPRは0件、本番監査は16ページ問題0件、`main` の先行はリリースのマージ記録3件のみ（L-27 により対応不要）。前のセッションで作った `AGENTS.md` の「本当の目的」のコミットが PR 未作成のまま残っていたため、本記録と合わせて `dev` 宛ての PR にした。物差しとの差: 検索クリックは 12/13 時点で2回と、直近28日100件に遠い。差を縮めるタスクとして `ADR-007` ②の4本目（`ai-pii-masker`）を PR #149 で提出した。
- **2026-12-18 の日次確認**: 人間の待ち行列は #142 の1件（返事はまだ）・直近72時間の人間コメント0件・オープンPR 0件（PR #140 は `dev` マージ済み）。本番監査は16ページ問題0件。`main` の先行はリリースのマージ記録3件のみ（L-27 により対応不要）。未分類の #141（AsciiDoc を HTML / PDF に変換するツールの依頼）は、ブラウザだけで作れると回答したうえで、`ADR-007`（再申請までの新ツールは需要を確かめた1本・候補は提出前の検査）と、使う人が事務・経理と重ならないことから、再申請後に判断する候補として残した（`status:ready` なし）。今すぐ作る場合の返事は #142 の「4」にまとめた。`ADR-007` ②の3本目（`jp-business-days`）を実装した。
- **2026-12-17 の日次確認**: 人間の待ち行列0件・直近72時間の人間コメント0件・オープンPR 0件（PR #139 は `dev` マージ済み）。本番監査は16ページ問題0件。`main` の先行はリリースのマージ記録3件のみ（L-27 により対応不要）。`ADR-007` ②の2本目（`csv-encoding-fixer`）を実装した。STATE に書かれた人間の回答待ち（載せる名前とメールアドレス・目標の置き換え・週2回のマージと記事投稿）は、Issue になっておらず待ち行列に出ていなかったため、人間の指示で #142 にまとめて起票した（回答先は #142 だけ）。
- **2026-12-14 の日次確認**: #136（PR #135 のマージとサイトマップ送信）が人間により完了し、PR #137 も `dev` へマージ済み。新しい Issue #138（作業用BGMを Web API で生成するアイデア）は、憲法 §2-3（外部通信の禁止）と `ADR-007`（再申請まで新ツールは1本）に当たるため、理由と再検討の条件を書いて見送り、クローズした。本番監査は16ページ問題0件。`main` の先行はリリースのマージ記録3件のみ（L-27 により対応不要）。
- **2026-12-12 の日次確認**: 人間の新しい完了Issueは無し。チャットで4点の判断を得た（本番リリース・#90 の方式・旧ブランチの削除・公開方針）。本番監査は16ページ問題0件。`main` の先行はリリースのマージ記録2件のみ（L-27 により対応不要）。週次データ共有は、AI がアプリ内ブラウザで読み取る方式へ変更した。
- **2026-12-11 の日次確認**: 人間の新しい回答・完了Issueは無し（直近コメント3件はいずれも AI の報告）。本番監査は16ページ問題0件。`main` の先行はリリースのマージ記録2件のみ（L-27 により対応不要）。
- **2026-12-10 の日次確認**: 人間の新しい回答・完了Issueは無し（直近コメント2件はいずれも AI の報告）。本番監査は16ページ問題0件。`main` の先行はリリースのマージ記録2件のみ（L-27 により対応不要）。`gh` CLI の認証が切れている（`ops_github.mjs` は動作）。
- **2026-12-09 の日次確認**: 人間の新しい回答・完了Issueは無し。本番監査は16ページ問題0件。`main` の先行はリリースのマージ記録2件のみ（ファイル差分0・L-27 により対応不要）。
- **完了（2026-12-08）**: #115・#118（Search Console「代替ページ」通知）の原因は `http://` の未転送と確定し、人間の設定で解消。#119（別の作業フォルダでのローカルガード）は PR #124 で、#123（Web Analytics の停止）は人間の設定で完了。
- **運用上の注意（2026-12-08）**: 12/7 の定期実行は PC がモダンスタンバイに入るたびに中断し、E2E が約12時間止まって見えた（起きている間は正常終了）。E2E が極端に長いときは、まずスリープ履歴（Kernel-Power 506/507）を確認する。
