# ADR-006: AI 実行環境を Gemini（Antigravity）から Claude Code へ全面移行する

- **日付**: 2026-12-05
- **ステータス**: 採用（Accepted）
- **決定者**: 人間（ロール1：法的最終責任者）の明示判断「Gemini の設定はアーカイブし、完全に Claude へ乗り換える」＋ AI トップリーダー
- **関連**: [`CLAUDE.md`](../../CLAUDE.md)、[`AGENTS.md`](../../AGENTS.md)、[`.claude/rules/OPERATIONS.md`](../../.claude/rules/OPERATIONS.md)、[`.claude/settings.json`](../../.claude/settings.json)、[ADR-005](ADR-005-governance-escalation-and-roles.md)、`docs/POSTMORTEM_AND_LESSONS.md` L-26

---

## 1. 背景

- 組織は Gemini（Antigravity）上で `.agents/`（細則・メンバー・スキル・`hooks.json`）を読み込んで運用してきた。
- 人間オーナーが Gemini の性能に疑問を持ち、Claude（Claude Code）での運用を試した結果、**両方を残す併用ではなく、Claude へ全面移行する**と判断した。
- 併用は「ルールの二重管理」「どちらのハーネスが効いているか分からない状態」を生むため、単一ランタイムに寄せる方が組織レールの信頼性が高い。

## 2. 決定

1. **旧設定の保全**: 移行直前の `dev`（`bf723d5`）に注釈付きタグ `archive/gemini-antigravity-v1` を付けて GitHub へ Push した。旧設定は `git show archive/gemini-antigravity-v1:.agents/hooks.json` などでいつでも参照・復元できる。
2. **構成の置き換え**（内容は原則そのまま移設し、意味の変更はしない）:

| 旧（Antigravity） | 新（Claude Code） | 備考 |
| :--- | :--- | :--- |
| `.agents/rules/AGENTS.md` | `.claude/rules/OPERATIONS.md` | `CLAUDE.md` から `@import` で常時読み込み |
| `.agents/members/00_ceo_orchestrator.md` | `CLAUDE.md`（CEO 役割節） | メインセッション自身が 00 を担う |
| `.agents/members/01〜06_*.md` | `.claude/agents/<name>.md` | Agent ツールの `subagent_type` で招集 |
| `.agents/skills/*/SKILL.md` | `.claude/skills/*/SKILL.md` | `/daily-ops` などのスラッシュコマンドとしても起動可 |
| `.agents/hooks.json` | `.claude/settings.json` | 同じ `scripts/hooks/*.mjs` を Claude の入出力形式へ改修 |
| `~/.gemini/GEMINI.md`（保護対象） | `CLAUDE.md` / `~/.claude/CLAUDE.md` / `.claude/settings.json`（保護対象） | `pre-tool-guard` の保護パス |

3. **ハーネス（Layer 1）の入出力変更**:
   - `PreToolUse`: 入力は `{tool_name, tool_input}`。`Bash`/`PowerShell`/`Write`/`Edit`/`MultiEdit`/`NotebookEdit` を対象とし、判定は `deny` / `ask`（旧 `force_ask`）/ `allow`。`allow` は何も出力せず、通常の権限確認に委ねる（フックが自動承認することはない）。判定処理が例外を出した場合は `ask` に倒す（fail-closed）。
   - `SessionStart`: `hookSpecificOutput.additionalContext` で乖離・保護ブランチ警告を注入する。
4. **機械的担保**: `audit:memory` の `auditClaudeHarnessSettings` が `.claude/settings.json` の存在・JSON 妥当性・必須フック配線・ガード対象ツールの網羅・参照スクリプト実在を検査し、`tests/unit/harness-hooks.test.ts` が判定ロジックと配線を検証する。
5. **軽量CI 判定**: ドキュメント専用PRの対象から `.agents/**` を外し、`.claude/{agents,skills,rules}/**` と `CLAUDE.md` を追加した。`.claude/settings.json`（ハーネス本体）はフル CI 対象のまま。

## 3. 却下した選択肢

- **併用（`.agents/` と `.claude/` の二重管理）**: 片方だけ更新される乖離が必ず起き、L-15 の「規範衝突時の無相談迂回」を誘発する。保全はタグで足りる。
- **`.agents/` をリポジトリ内に残したまま無効化**: 読み手（AI・人間）がどちらを正とするか迷う。履歴はタグと Git 履歴に残るため削除した。

## 4. 影響と人間側の作業

- **定期実行の再登録**: Antigravity Automations（毎日 9:00 Daily Ops / 毎週月曜 10:00 Retrospective）は動かなくなる。Claude デスクトップアプリの定期タスク、またはクラウドの `/schedule` に再登録する（`docs/HUMAN_OPERATIONS_GUIDE.md` §2 入口③）。GitHub Actions 側（週次監査・やることリスト・鮮度チェック）は影響なし。
- **フックの有効化**: `.claude/settings.json` は新しいセッションから読み込まれる。移行後は Claude Code のセッションを開き直す。
- **ユーザー全体設定の衝突に注意**: `~/.claude/CLAUDE.md` に別プロジェクト用のルールがある場合、本リポジトリでは `CLAUDE.md` 冒頭の宣言どおり本リポジトリの憲法・細則を優先する。
- **Gemini 側**: `~/.gemini/GEMINI.md` は変更していない（必要なら人間が手動で整理する）。
