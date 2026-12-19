import { sanitizeConfig } from './index'
import { DEFAULT_SANITIZE_OPTIONS, type SanitizeOptions } from './types'

/**
 * ツールページ「実際に試した結果」の例（ADR-007 §3-2）。
 * 結果はページ作成時に sanitizeConfig で求め、値は単体テストで固定する。
 * 例の値はすべて架空（実在のキー形式に似せすぎると秘密検出に掛かるため、キー名で隠れる形にしている）。
 */
export interface ConfigSanitizerTrial {
  id: string
  scene: string
  input: string
  note: string
}

export interface ConfigSanitizerTrialRow extends ConfigSanitizerTrial {
  output: string
  maskedCount: number
}

export const CONFIG_SANITIZER_COVERED_TRIALS: ConfigSanitizerTrial[] = [
  {
    id: 'env-file',
    scene: '本番の .env をそのまま貼る',
    input: [
      'NODE_ENV=production',
      'PORT=3000',
      'DATABASE_URL=postgres://app:Sup3rS3cret@db.internal:5432/prod?sslmode=require',
      'STRIPE_PUBLISHABLE_KEY=pk_live_example0000',
      'STRIPE_SECRET_KEY=example-secret-value-0001',
    ].join('\n'),
    note: '接続URLはパスワードだけを隠し、ホスト名・DB名・sslmode は調査用に残します。NODE_ENV・PORT・公開してよい鍵（pk_ で始まる鍵）も残ります。',
  },
  {
    id: 'error-log',
    scene: '障害チケットに貼るエラーログ',
    input: [
      '2026-12-18T10:00:01Z ERROR 401 Unauthorized',
      'curl -H "Authorization: Bearer example.token.value-0001" https://api.example.com/v1/users',
      'user=yamada@example.co.jp ip=203.0.113.7',
    ].join('\n'),
    note: 'トークンとメールアドレスを隠しました。「Bearer」は残るので、どの認証方式で失敗したかは読めます。2026年12月19日の確認で、引用符で囲んだヘッダーだと「Bearer」まで消えて1件を2件と数えていたことが分かり、直しました。',
  },
  {
    id: 'japanese-keys',
    scene: '日本語で書いた引き継ぎメモ',
    input: ['パスワード: Tokyo2026!', '暗証番号＝4829', 'パスワード有効期限: 90日'].join('\n'),
    note: '「パスワード」「暗証番号」などの日本語のキー名の値を隠し、全角の「：」「＝」も区切りとして扱います。「有効期限」のような設定の値は残します。2026年12月19日の確認で日本語のキー名を見落としていたことが分かり、直しました。',
  },
  {
    id: 'mysql-command',
    scene: '手順書にある mysql コマンド',
    input: 'mysql -u root -pS3cretPass -h 10.0.3.25 app_prod',
    note: '-p の直後に続くパスワードだけを隠し、ユーザー名（-u root）とDB名は残します。2026年12月19日の確認で、ユーザー名を隠してパスワードを残していたことが分かり、直しました。',
  },
]

export const CONFIG_SANITIZER_LIMIT_TRIALS: ConfigSanitizerTrial[] = [
  {
    id: 'unknown-key-name',
    scene: '社内独自の名前のキー',
    input: 'LICENSE_CODE=ABCD-EFGH-IJKL-MNOP',
    note: 'キー名に PASSWORD・SECRET・TOKEN などが無く、値も規則的なので残ります。詳細設定の「追加で必ずマスクするキー名」に LICENSE_CODE と入れると隠せます。',
  },
  {
    id: 'password-in-sentence',
    scene: '文章の中に書いたパスワード',
    input: '初期パスワードは Tokyo2026! です。',
    note: '「キー: 値」の形になっていない文章からは、どこまでがパスワードかを決められないため残ります。文章で共有するものは、貼る前に目で確かめてください。',
  },
  {
    id: 'ip-address',
    scene: '接続先のIPアドレス',
    input: 'ssh deploy@10.0.3.25 -i ~/.ssh/id_rsa',
    note: '障害調査ではIPアドレスが必要なことが多いため、既定では残します。詳細設定の「IPv4アドレスをマスク」をオンにすると隠せます。鍵ファイルの場所（~/.ssh/id_rsa）は秘密ではないので残ります。',
  },
  {
    id: 'over-masking',
    scene: '秘密ではない設定値まで隠れる例',
    input: ['SESSION_SECRET_ROTATION_DAYS=30', 'request_id=Zx8kQ2LmN4pR7tV9wY1bC3dF5h'].join('\n'),
    note: 'キー名に SECRET が入る日数の設定と、ランダムに見える調査用のIDを隠してしまいます。残したいときは「マスク除外するキー名」にキー名を入れるか、「高エントロピー疑似ランダム文字列を検出」をオフにします。',
  },
]

export function buildConfigSanitizerTrialRows(
  trials: ConfigSanitizerTrial[],
  options: Partial<SanitizeOptions> = DEFAULT_SANITIZE_OPTIONS
): ConfigSanitizerTrialRow[] {
  return trials.map((trial) => {
    const result = sanitizeConfig(trial.input, options)
    return { ...trial, output: result.output, maskedCount: result.totalMasked }
  })
}
