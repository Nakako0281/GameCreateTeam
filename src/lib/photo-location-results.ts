/**
 * 「写真の撮影場所は、何をすると残り、何をすると消えるか」のページに載せる測定結果（#177・B-02）。
 * 正本は docs/experiments/photo-editing/README.md と docs/experiments/photo-to-pdf/README.md。
 * 食い違いは __tests__/photo-location-results.test.ts が止める。測っていないものは足さない。
 */
export type Remains = '残る' | '一部残る' | '消える'

export interface PhotoLocationResult {
  /** 記録（README の表）の「操作」または「PDF の作り方」と同じ文言 */
  source: string
  /** ページに出す操作名 */
  action: string
  location: Remains
  model: Remains
  takenAt: Remains
  note?: string
}

const KEPT = { location: '残る', model: '残る', takenAt: '残る' } as const
const GONE = { location: '消える', model: '消える', takenAt: '消える' } as const
const DATE_LEFT = { location: '消える', model: '消える', takenAt: '一部残る' } as const

export const PHOTO_SAVE_RESULTS: PhotoLocationResult[] = [
  { source: 'エクスプローラーの「右に回転」', action: 'エクスプローラーで「右に回転」', ...KEPT },
  { source: 'ペイントで開いて上書き保存（JPEG）', action: 'ペイントで開いて上書き保存', ...KEPT },
  { source: 'ペイントで回転して上書き保存（JPEG）', action: 'ペイントで回転して上書き保存', ...KEPT },
  { source: 'ペイントで切り抜いて上書き保存（JPEG）', action: 'ペイントで切り抜いて上書き保存', ...KEPT },
  { source: '「フォト」で回転して保存（JPEG）', action: '「フォト」で回転して保存', ...KEPT },
  { source: '「フォト」で切り抜いて上書き保存（JPEG）', action: '「フォト」で切り抜いて上書き保存', ...KEPT },
  {
    source: 'ペイントで PNG として保存',
    action: 'ペイントでPNGとして保存',
    location: '消える',
    model: '残る',
    takenAt: '残る',
    note: '作成者名も残る',
  },
  {
    source: 'エクスプローラーの「プロパティや個人情報を削除」→ コピーを作成',
    action: '「プロパティや個人情報を削除」でコピーを作成',
    ...DATE_LEFT,
    note: '画面では空でも、日時の記録が1つ残る',
  },
  {
    source: '同 → このファイルから削除（すべて選択）',
    action: '「プロパティや個人情報を削除」で元のファイルから削除',
    ...DATE_LEFT,
    note: '同じく、日時の記録が1つ残る',
  },
  {
    source: 'ペイントで全体をコピーし、新しい画像に貼り付けて保存',
    action: 'ペイントで全体をコピーし、新しい画像に貼り付けて保存',
    ...GONE,
  },
  { source: 'Snipping Tool で画面を切り取る', action: 'Snipping Toolで画面を切り取る', ...GONE },
]

export const PHOTO_TO_PDF_RESULTS: PhotoLocationResult[] = [
  { source: 'Chrome で写真を開き、PDF に保存', action: 'Chromeで写真を開き、PDFに保存', ...KEPT },
  { source: 'Edge で写真を開き、PDF に保存', action: 'Edgeで写真を開き、PDFに保存', ...KEPT },
  {
    source: 'Chrome 系ブラウザの PDF 保存（写真を載せたページ）',
    action: 'Chrome系ブラウザで、写真を載せたページをPDFに保存',
    ...KEPT,
  },
  {
    source: 'ペイントから「Microsoft Print to PDF」で印刷',
    action: 'ペイントから「Microsoft Print to PDF」で印刷',
    ...GONE,
    note: '作成者にWindowsのユーザー名が入る',
  },
  {
    source: '「フォト」から「Microsoft Print to PDF」で印刷',
    action: '「フォト」から「Microsoft Print to PDF」で印刷',
    ...GONE,
    note: '作成者にWindowsのユーザー名が入る',
  },
  {
    source: 'Windows の「Microsoft Print to PDF」',
    action: 'プログラムから「Microsoft Print to PDF」で印刷',
    ...KEPT,
    note: '同じ印刷先でも、上の2つと逆の結果',
  },
  {
    source: 'PDF 作成ライブラリ pdf-lib 1.x（ブラウザで動くツールで使われる）',
    action: 'PDFを作るプログラム部品「pdf-lib」で変換',
    ...KEPT,
  },
  {
    source: '画像ライブラリ Pillow 11.3 の PDF 保存',
    action: '画像を扱うプログラム部品「Pillow」で変換',
    ...GONE,
  },
]
