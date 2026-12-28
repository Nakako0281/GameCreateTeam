/**
 * 守らせたい上限を、文章ではなく数値で置く場所（L-44）。
 * このフォルダの変更は PreToolUse フックで人間の確認になるので、AI だけでは緩められない。
 * 検査は scripts/audit-org-memory.mjs（ローカルの check:all と CI の両方で実行）。
 */

/** AI が毎回読む指示（CLAUDE.md・AGENTS.md・.claude の rules / skills / agents）の合計。増やすなら、どこかを削る */
export const INSTRUCTION_MAX_BYTES = 46 * 1024

/** AdSense の合格前は、ツールを増やさず、ページは審査用の1つ（#177）だけ足せる（ADR-007 §3・ADR-008 §4） */
export const PRE_APPROVAL_SCOPE = { tools: 11, pages: 17, forbiddenPageDirs: ['en'] }
