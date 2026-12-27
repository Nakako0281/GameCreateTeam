import { detectPiiCandidatesFromTextItems, type PdfTextItemBox } from './pdf-redactor'

/**
 * ツールページ「実際に試した結果」の例（ADR-007 §3-2）。
 */

/** 隠し方の比較に使った架空の1行 */
export const REDACTION_TRIAL_TEXT = 'Phone: 090-1234-5678'

export interface RedactionMethodTrial {
  id: 'black-shape' | 'black-annotation' | 'white-text' | 'burned-in'
  scene: string
  /** 処理後のPDFから取り出せた文字。空文字は「何も取り出せない」 */
  extracted: string
  isCaution: boolean
  note: string
}

/**
 * extracted は、単体テスト（図形・注釈・白文字）で実際にPDFを作って文字を取り出し、
 * このツールの出力（burned-in）は E2E で 0 文字になることを確かめて固定する。
 */
export const REDACTION_METHOD_TRIALS: RedactionMethodTrial[] = [
  {
    id: 'black-shape',
    scene: '黒い四角の図形を上に重ねた',
    extracted: REDACTION_TRIAL_TEXT,
    isCaution: true,
    note: '見た目は真っ黒でも、下の文字はすべて残ります。なぞってコピーするか、検索するだけで読めます。',
  },
  {
    id: 'black-annotation',
    scene: '注釈（コメント機能）の黒い四角で隠した',
    extracted: REDACTION_TRIAL_TEXT,
    isCaution: true,
    note: '文字が残るうえ、注釈は受け取った人が選んで消せるので、黒塗りそのものを外されるおそれがあります。',
  },
  {
    id: 'white-text',
    scene: '文字の色を白に変えた',
    extracted: REDACTION_TRIAL_TEXT,
    isCaution: true,
    note: '白い紙の上で見えなくなるだけです。全部を選んで貼り付けると、そのまま出てきます。',
  },
  {
    id: 'burned-in',
    scene: 'このツールで黒塗りして書き出した',
    extracted: '',
    isCaution: false,
    note: 'ページを画像に作り直すので、文字のデータが残りません。黒塗りしていない部分の文字も検索できなくなります。',
  },
]

export interface ScanTrial {
  id: 'scan-black-shape' | 'scan-burned-in'
  scene: string
  text: string
  image: string
  isCaution: boolean
  note: string
}

/**
 * 1ページが1枚の画像だけのPDF（スキャンした書類と同じ作り）で試した結果。
 * 図形を重ねた方は単体テスト、このツールの出力は E2E で、画像を取り出して確かめて固定する。
 */
export const SCAN_TRIALS: ScanTrial[] = [
  {
    id: 'scan-black-shape',
    scene: '黒い四角の図形を上に重ねた',
    text: 'なし（0文字）',
    image: '隠す前と1バイトも違わない画像',
    isCaution: true,
    note: '文字のコピーを試して何も出なくても、隠れたことにはなりません。画像ごと抜き出せば、四角の下が見えます。',
  },
  {
    id: 'scan-burned-in',
    scene: 'このツールで黒塗りして書き出した',
    text: 'なし（0文字）',
    image: '黒塗り済みの画像だけ',
    isCaution: false,
    note: '元の画像は引き継がず、黒く塗った後の画像に置き換えます。塗った範囲は、画像を抜き出しても黒のままです。',
  },
]

export interface CandidateTrial {
  id: string
  scene: string
  text: string
  isCaution: boolean
  note: string
}

export interface CandidateTrialRow extends CandidateTrial {
  found: string[]
}

export const CANDIDATE_TRIALS: CandidateTrial[] = [
  {
    id: 'fullwidth-and-brackets',
    scene: '全角の番号と、括弧を使った番号',
    text: '電話０３－１２３４－５６７８ 〒１００－０００１ 直通03(1234)5678',
    isCaution: false,
    note: '3つとも候補に出ます。2026年12月21日の確認で見落としていたことが分かり、直しました。',
  },
  {
    id: 'name-and-address',
    scene: '名前と住所',
    text: '担当：山田太郎 東京都千代田区丸の内1-1-1',
    isCaution: true,
    note: '候補には出ません。名前・住所・会社名・金額は、画面の上をなぞって枠を付けてください。',
  },
  {
    id: 'spaced-digits',
    scene: '字の間を空けた番号',
    text: '電話 0 9 0 - 1 2 3 4 - 5 6 7 8',
    isCaution: true,
    note: '1文字ずつ離れた番号は見つけられません。申請書のマス目や、全角の縦書きの番号も同じです。手で枠を付けてください。',
  },
  {
    id: 'order-number',
    scene: '12桁の注文番号',
    text: '注文番号 1234-5678-9012',
    isCaution: true,
    note: 'マイナンバーと同じ桁数なので、候補に出ます。隠さなくてよいときは、枠を消してください。',
  },
]

export function buildCandidateTrialRows(trials: CandidateTrial[]): CandidateTrialRow[] {
  return trials.map((trial) => {
    const item: PdfTextItemBox = {
      str: trial.text,
      xPt: 50,
      yPt: 100,
      widthPt: 400,
      heightPt: 14,
    }
    return {
      ...trial,
      found: detectPiiCandidatesFromTextItems([item], 1, 595, 842).map((c) => c.categoryLabel),
    }
  })
}
