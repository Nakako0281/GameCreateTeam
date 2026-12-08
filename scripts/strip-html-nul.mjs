import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * React 18 のストリーミングSSRは、2048バイトのバッファ末尾に多バイト文字が収まらないとき、
 * 余った1〜2バイトをゼロのまま書き出す（react-dom-server の writeStringChunk）。
 * NUL はブラウザで U+FFFD（文字化け）として表示されるため、ビルド直後のHTMLから取り除く（L-28）。
 * 余分なバイトが挿入されるだけで元の文字は欠けないので、除去すれば原文に戻る。
 */
export function stripHtmlNul(distDir) {
  let fixedFiles = 0
  for (const rel of fs.readdirSync(distDir, { recursive: true })) {
    if (!String(rel).endsWith('.html')) continue
    const file = path.join(distDir, String(rel))
    const html = fs.readFileSync(file, 'utf-8')
    if (!html.includes('\0')) continue
    fs.writeFileSync(file, html.replaceAll('\0', ''))
    fixedFiles += 1
  }
  return fixedFiles
}

export function stripHtmlNulIntegration() {
  return {
    name: 'temotobox:strip-html-nul',
    hooks: {
      'astro:build:done': ({ dir, logger }) => {
        const fixedFiles = stripHtmlNul(fileURLToPath(dir))
        logger.info(`removed stray NUL bytes from ${fixedFiles} HTML file(s)`)
      },
    },
  }
}
