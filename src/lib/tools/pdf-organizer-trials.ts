import {
  A4_PORTRAIT_HEIGHT_PT,
  A4_PORTRAIT_WIDTH_PT,
  collateFrontAndBackPages,
  type CollateBackOrder,
  type OrganizerPageItem,
} from './pdf-organizer'

/**
 * ツールページ「丁合を実際に試した結果」の例（ADR-007 §3-2）。
 * 結果はページ作成時に collateFrontAndBackPages で求め、値は単体テストで固定する。
 * front / back は、PDFの1ページ目から順に「紙に印刷されていたページ番号」を並べたもの。
 */
export interface CollateTrial {
  id: string
  scene: string
  front: number[]
  back: number[]
  backOrder: CollateBackOrder
  isCaution: boolean
  note: string
}

export interface CollateTrialRow extends CollateTrial {
  buttonLabel: string
  output: number[]
}

export const COLLATE_TRIALS: CollateTrial[] = [
  {
    id: 'flip-stack',
    scene: '束を裏返して、続けて裏面を読み取った',
    front: [1, 3, 5],
    back: [6, 4, 2],
    backOrder: 'reversed',
    isCaution: false,
    note: '裏面のPDFは最後の紙の裏から始まります。逆順にしてから交互に並べるので、元の順番に戻ります。',
  },
  {
    id: 'same-order',
    scene: '裏面も1枚目から順に読み取った',
    front: [1, 3, 5],
    back: [2, 4, 6],
    backOrder: 'forward',
    isCaution: false,
    note: '裏面のPDFが2ページ目から始まるときは、そのまま交互に並べます。',
  },
  {
    id: 'wrong-button',
    scene: '裏面が逆順なのに「1枚目の裏から」を選んだ',
    front: [1, 3, 5],
    back: [6, 4, 2],
    backOrder: 'forward',
    isCaution: true,
    note: '枚数が同じなので警告は出ません。2ページ目に最後の裏面が来ていたら、もう一方のボタンを押せば直ります。',
  },
  {
    id: 'blank-skipped',
    scene: '白紙の裏（4ページ目）をスキャナが読み飛ばした',
    front: [1, 3, 5],
    back: [2, 6],
    backOrder: 'forward',
    isCaution: true,
    note: '読み飛ばした所から組み合わせがずれます。枚数が違うと警告を出すので、「位置移動」で直すか、白紙の読み飛ばしを切って裏面を読み取り直してください。',
  },
]

export const COLLATE_BUTTON_LABELS: Record<CollateBackOrder, string> = {
  forward: '1枚目の裏から',
  reversed: '最後の紙の裏から',
}

function toItems(fileId: string, printedNumbers: number[]): OrganizerPageItem[] {
  return printedNumbers.map((printed, index) => ({
    id: `${fileId}-${printed}`,
    kind: 'source',
    sourceFileId: fileId,
    sourceFileName: `${fileId}.pdf`,
    sourcePageIndex: index,
    originalPageNumber: index + 1,
    widthPt: A4_PORTRAIT_WIDTH_PT,
    heightPt: A4_PORTRAIT_HEIGHT_PT,
    baseRotation: 0,
    rotationDelta: 0,
    included: true,
    selected: false,
  }))
}

export function buildCollateTrialRows(trials: CollateTrial[]): CollateTrialRow[] {
  return trials.map((trial) => {
    const { items } = collateFrontAndBackPages(
      [...toItems('front', trial.front), ...toItems('back', trial.back)],
      'front',
      'back',
      trial.backOrder
    )
    return {
      ...trial,
      buttonLabel: COLLATE_BUTTON_LABELS[trial.backOrder],
      output: items.map((it) => Number(it.id.split('-')[1])),
    }
  })
}
