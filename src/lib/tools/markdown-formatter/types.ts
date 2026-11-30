export type FormatTarget = 'word' | 'excel' | 'slack' | 'plain'

export type SlackTableStyle = 'codeblock' | 'bullets'

export type TableAlign = 'left' | 'center' | 'right' | null

export interface FormatterOptions {
  normalizeMath: boolean
  stripAiCitations: boolean
  guardFormulaInjection: boolean
  slackTableStyle: SlackTableStyle
  collapseBlankLines: boolean
}

export const DEFAULT_FORMATTER_OPTIONS: FormatterOptions = {
  normalizeMath: true,
  stripAiCitations: true,
  guardFormulaInjection: true,
  slackTableStyle: 'codeblock',
  collapseBlankLines: true,
}

export type InlineNode =
  | { type: 'text'; text: string }
  | { type: 'strong'; children: InlineNode[] }
  | { type: 'em'; children: InlineNode[] }
  | { type: 'strike'; children: InlineNode[] }
  | { type: 'code'; code: string }
  | { type: 'link'; label: InlineNode[]; url: string; safe: boolean }
  | { type: 'image'; alt: string; url: string }
  | { type: 'br' }

export interface ListItemNode {
  ordered: boolean
  number?: number
  task?: 'checked' | 'unchecked'
  content: InlineNode[]
  children: ListItemNode[]
}

export type BlockNode =
  | { type: 'heading'; level: 1 | 2 | 3 | 4 | 5 | 6; children: InlineNode[] }
  | { type: 'paragraph'; children: InlineNode[] }
  | { type: 'codeblock'; lang: string; code: string }
  | { type: 'blockquote'; blocks: BlockNode[] }
  | { type: 'list'; ordered: boolean; items: ListItemNode[] }
  | {
      type: 'table'
      headers: InlineNode[][]
      alignments: TableAlign[]
      rows: InlineNode[][][]
    }
  | { type: 'hr' }

export interface ExtractedTable {
  index: number
  title: string
  headers: string[]
  rows: string[][]
  tsv: string
  csv: string
  formulaDangerCount: number
  leadingZeroCount: number
}

export interface FormatStats {
  headingCount: number
  tableCount: number
  codeBlockCount: number
  listItemCount: number
  formulaDangerCount: number
  blockedUnsafeLinks: number
  blockedExternalImages: number
}

export interface FormattedResult {
  blocks: BlockNode[]
  richHtml: string
  plainText: string
  slackText: string
  tables: ExtractedTable[]
  allTablesTsv: string
  stats: FormatStats
}

export interface ParseStats {
  blockedUnsafeLinks: number
  blockedExternalImages: number
}

export const SAMPLE_AI_MARKDOWN = `# 四半期業務改善レポート案[1]

今回の導入テストでは、処理時間の削減と手戻りの防止で**高い効果**が確認されました[1][2]。
旧手順の一部（~~手動転記フロー~~）は廃止し、詳細は[公式ガイドライン](https://example.com/docs/guide?utm_source=chatgpt.com&section=2)を参照してください。

## 1. 部門別の検証結果サマリー

| 部門 | 削減時間 | 主な改善内容 | 担当者コード |
| :--- | :---: | :--- | :---: |
| 営業企画 | 12.5時間/週 | **定例資料**の自動集計<br>顧客リストの整形 | 00124 |
| カスタマー対応 | 8.0時間/週 | 返信テンプレート標準化 | 00458 |
| 情報システム | -1.5時間 | 初期設定スクリプト整備 | 00901 |

## 2. 今週のアクションと試算

- [x] 営業企画チームへ共有（確認済み）
  - [ ] 週次定例での運用フィードバック収集
- [ ] 次期フェーズのROI試算：$ROI = \\frac{120 - 80}{80} \\times 100 = 50\\%$ （予算目安 $1,200）

\`\`\`python
# このコードブロック内の # や ** や | は変換されません
def calc_summary(rows):
    total = sum(r["hours"] for r in rows)
    return f"total={total} | status=**ok**"
\`\`\`
`
