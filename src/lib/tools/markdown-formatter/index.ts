import {
  DEFAULT_FORMATTER_OPTIONS,
  type FormattedResult,
  type FormatterOptions,
  type ParseStats,
} from './types'
import {
  cleanUrl,
  inlineToPlainText,
  isSafeUrl,
  normalizeLatexExpression,
  parseInline,
  parseMarkdownBlocks,
} from './parser'
import { blocksToRichHtml, escapeHtml } from './word'
import {
  createExcelCsvBlobBytes,
  extractTables,
  isFormulaInjectionRisk,
  isLeadingZeroNumeric,
} from './excel'
import { blocksToSlack } from './slack'
import { blocksToPlainText, collectBlockStats } from './plain'

export * from './types'
export {
  cleanUrl,
  inlineToPlainText,
  isSafeUrl,
  normalizeLatexExpression,
  parseInline,
  parseMarkdownBlocks,
  escapeHtml,
  blocksToRichHtml,
  createExcelCsvBlobBytes,
  isFormulaInjectionRisk,
  isLeadingZeroNumeric,
}

export function formatAiMarkdown(
  markdown: string,
  partialOptions: Partial<FormatterOptions> = {}
): FormattedResult {
  const options: FormatterOptions = {
    ...DEFAULT_FORMATTER_OPTIONS,
    ...partialOptions,
  }
  const parseStats: ParseStats = {
    blockedUnsafeLinks: 0,
    blockedExternalImages: 0,
  }

  const blocks = parseMarkdownBlocks(markdown, options, parseStats)
  const tables = extractTables(blocks, options)
  const richHtml = blocksToRichHtml(blocks)
  const slackText = blocksToSlack(blocks, options)
  const plainText = blocksToPlainText(blocks, options)
  const allTablesTsv = tables
    .map((t) => `[${t.title}]\n${t.tsv}`)
    .join('\n\n')

  return {
    blocks,
    richHtml,
    plainText,
    slackText,
    tables,
    allTablesTsv,
    stats: collectBlockStats(blocks, tables, parseStats),
  }
}
