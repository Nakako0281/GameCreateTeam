import { useMemo, useState } from 'react'
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileCode2,
  Info,
  Link2,
  QrCode,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Wifi,
} from 'lucide-react'
import {
  analyzePasswordStrength,
  buildStandaloneQrSvg,
  DEFAULT_CUSTOM_SYMBOLS,
  DEFAULT_PASSWORD_OPTIONS,
  formatWifiShareText,
  generatePasswordBatch,
  generateQrCode,
  generateSecurePassword,
  generateWifiQrCode,
  SAMPLE_URL_TEXT,
  SAMPLE_WEAK_PASSWORD,
  SAMPLE_WIFI_CONFIG,
  type PasswordGeneratorMode,
  type PasswordGeneratorOptions,
  type PasswordStrengthLevel,
  type QrErrorCorrection,
  type QrInputMode,
  type QrQuietZone,
  type WifiAuthType,
  type WifiConfig,
  type WordSeparator,
} from '../../lib/tools/offline-qr-password'

type ActiveMainTab = 'qr' | 'password'
type PngResolution = 256 | 512 | 1024

function strengthMeta(level: PasswordStrengthLevel): {
  barColor: string
  badgeClass: string
  bars: number
} {
  switch (level) {
    case 4:
      return {
        barColor: 'bg-emerald-500',
        badgeClass: 'border-emerald-300 bg-emerald-50 text-emerald-900',
        bars: 5,
      }
    case 3:
      return {
        barColor: 'bg-sky-500',
        badgeClass: 'border-sky-300 bg-sky-50 text-sky-900',
        bars: 4,
      }
    case 2:
      return {
        barColor: 'bg-amber-500',
        badgeClass: 'border-amber-300 bg-amber-50 text-amber-900',
        bars: 3,
      }
    case 1:
      return {
        barColor: 'bg-orange-500',
        badgeClass: 'border-orange-300 bg-orange-50 text-orange-900',
        bars: 2,
      }
    case 0:
    default:
      return {
        barColor: 'bg-rose-500',
        badgeClass: 'border-rose-300 bg-rose-50 text-rose-900',
        bars: 1,
      }
  }
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const lines: string[] = []
  let current = ''
  for (const ch of Array.from(text)) {
    const candidate = current + ch
    if (ctx.measureText(candidate).width > maxWidth && current.length > 0) {
      lines.push(current)
      current = ch
    } else {
      current = candidate
    }
  }
  if (current) lines.push(current)
  return lines.length > 0 ? lines : ['']
}

function renderQrCanvas(params: {
  matrix: boolean[][]
  quietZone: QrQuietZone
  targetSize: PngResolution
  cardInfo?: {
    ssid: string
    password?: string
    authType: WifiAuthType
  }
}): HTMLCanvasElement {
  const { matrix, quietZone, targetSize, cardInfo } = params
  const moduleCount = matrix.length
  const totalCells = moduleCount + quietZone * 2
  const cellPx = Math.max(2, Math.floor(targetSize / totalCells))
  const qrDrawSize = totalCells * cellPx
  const qrBoxSize = Math.max(targetSize, qrDrawSize)
  const offset = Math.floor((qrBoxSize - qrDrawSize) / 2)

  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    canvas.width = qrBoxSize
    canvas.height = qrBoxSize
    return canvas
  }

  if (!cardInfo) {
    canvas.width = qrBoxSize
    canvas.height = qrBoxSize
    ctx.imageSmoothingEnabled = false
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.fillStyle = '#000000'
    for (let r = 0; r < moduleCount; r++) {
      for (let c = 0; c < moduleCount; c++) {
        if (matrix[r][c]) {
          ctx.fillRect(
            offset + (c + quietZone) * cellPx,
            offset + (r + quietZone) * cellPx,
            cellPx,
            cellPx
          )
        }
      }
    }
    return canvas
  }

  // Wi-Fi 掲示案内カード付きPNG描画
  const scale = qrBoxSize / 512
  const padX = Math.round(28 * scale)
  const headerHeight = Math.round(52 * scale)
  const textMaxWidth = qrBoxSize - padX * 2

  const ssidFont = `bold ${Math.max(13, Math.round(18 * scale))}px system-ui, -apple-system, sans-serif`
  const passFont = `600 ${Math.max(12, Math.round(16 * scale))}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`

  ctx.font = ssidFont
  const ssidLines = wrapCanvasText(ctx, `SSID: ${cardInfo.ssid}`, textMaxWidth)

  ctx.font = passFont
  const passLines =
    cardInfo.password !== undefined
      ? wrapCanvasText(ctx, `PASS: ${cardInfo.password}`, textMaxWidth)
      : []

  const lineGap = Math.round(25 * scale)
  const footerHeight =
    Math.round(24 * scale) +
    ssidLines.length * lineGap +
    (passLines.length > 0 ? Math.round(8 * scale) + passLines.length * lineGap : 0) +
    Math.round(24 * scale)

  canvas.width = qrBoxSize
  canvas.height = headerHeight + qrBoxSize + footerHeight
  ctx.imageSmoothingEnabled = false

  // 純白不透明背景（ダークモード端末での読取不能を防止）
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)

  // 外枠ボーダー
  ctx.strokeStyle = '#cbd5e1'
  ctx.lineWidth = Math.max(2, Math.round(2 * scale))
  ctx.strokeRect(
    ctx.lineWidth / 2,
    ctx.lineWidth / 2,
    canvas.width - ctx.lineWidth,
    canvas.height - ctx.lineWidth
  )

  // 上部タイトル
  ctx.fillStyle = '#0f172a'
  ctx.font = `bold ${Math.max(14, Math.round(19 * scale))}px system-ui, -apple-system, sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(
    'Wi-Fi 接続QRコード',
    canvas.width / 2,
    Math.round(headerHeight * 0.62)
  )

  // QRコード本体（整数座標）
  ctx.fillStyle = '#000000'
  for (let r = 0; r < moduleCount; r++) {
    for (let c = 0; c < moduleCount; c++) {
      if (matrix[r][c]) {
        ctx.fillRect(
          offset + (c + quietZone) * cellPx,
          headerHeight + offset + (r + quietZone) * cellPx,
          cellPx,
          cellPx
        )
      }
    }
  }

  // 区切り線
  const dividerY = headerHeight + qrBoxSize
  ctx.strokeStyle = '#e2e8f0'
  ctx.lineWidth = Math.max(1, Math.round(1 * scale))
  ctx.beginPath()
  ctx.moveTo(padX, dividerY)
  ctx.lineTo(canvas.width - padX, dividerY)
  ctx.stroke()

  // SSID & パスワード印字
  ctx.textAlign = 'left'
  ctx.textBaseline = 'top'
  let cursorY = dividerY + Math.round(16 * scale)

  ctx.fillStyle = '#0f172a'
  ctx.font = ssidFont
  for (const line of ssidLines) {
    ctx.fillText(line, padX, cursorY)
    cursorY += lineGap
  }

  if (passLines.length > 0) {
    cursorY += Math.round(6 * scale)
    ctx.fillStyle = '#1e293b'
    ctx.font = passFont
    for (const line of passLines) {
      ctx.fillText(line, padX, cursorY)
      cursorY += lineGap
    }
  }

  return canvas
}

export default function OfflineQrPassword() {
  const [activeTab, setActiveTab] = useState<ActiveMainTab>('qr')
  const [qrMode, setQrMode] = useState<QrInputMode>('wifi')

  // QR 入力ステート（永続ストレージ・URLパラメータへの保存は一切行わない）
  const [wifiConfig, setWifiConfig] = useState<WifiConfig>({
    ssid: '',
    password: '',
    authType: 'WPA',
    hidden: false,
  })
  const [showWifiPassword, setShowWifiPassword] = useState(false)
  const [urlTextInput, setUrlTextInput] = useState('')

  // QR 出力設定ステート
  const [ecc, setEcc] = useState<QrErrorCorrection>('M')
  const [quietZone, setQuietZone] = useState<QrQuietZone>(4)
  const [pngResolution, setPngResolution] = useState<PngResolution>(512)
  const [printSsidOnPng, setPrintSsidOnPng] = useState(true)
  const [printPasswordOnPng, setPrintPasswordOnPng] = useState(false)

  // パスワード生成・診断ステート
  const [targetPassword, setTargetPassword] = useState('')
  const [maskTargetPassword, setMaskTargetPassword] = useState(false)
  const [pwOptions, setPwOptions] = useState<PasswordGeneratorOptions>(
    () => DEFAULT_PASSWORD_OPTIONS
  )
  const [batchCandidates, setBatchCandidates] = useState<string[]>([])
  const [showTransferQr, setShowTransferQr] = useState(false)

  // コピー通知ステート
  const [copiedKey, setCopiedKey] = useState<string | null>(null)

  const triggerCopied = (key: string) => {
    setCopiedKey(key)
    window.setTimeout(() => {
      setCopiedKey((prev) => (prev === key ? null : prev))
    }, 2000)
  }

  const qrResult = useMemo(() => {
    if (qrMode === 'wifi') {
      return generateWifiQrCode(wifiConfig, { ecc, quietZone })
    }
    return generateQrCode(urlTextInput, { ecc, quietZone })
  }, [qrMode, wifiConfig, urlTextInput, ecc, quietZone])

  const wifiPasswordReport = useMemo(
    () =>
      analyzePasswordStrength(
        wifiConfig.authType === 'nopass' ? '' : wifiConfig.password,
        wifiConfig.ssid ? [wifiConfig.ssid] : []
      ),
    [wifiConfig.password, wifiConfig.ssid, wifiConfig.authType]
  )

  const contextHints = useMemo(() => {
    const hints: string[] = []
    if (wifiConfig.ssid) hints.push(wifiConfig.ssid)
    if (urlTextInput) hints.push(urlTextInput)
    return hints
  }, [wifiConfig.ssid, urlTextInput])

  const passwordReport = useMemo(
    () => analyzePasswordStrength(targetPassword, contextHints),
    [targetPassword, contextHints]
  )

  const transferQrResult = useMemo(() => {
    if (!showTransferQr || !targetPassword) return null
    return generateQrCode(targetPassword, {
      ecc: 'M',
      quietZone: 4,
      allowDangerousSchemes: true,
    })
  }, [showTransferQr, targetPassword])

  const handleLoadQrSample = () => {
    if (qrMode === 'wifi') {
      setWifiConfig({ ...SAMPLE_WIFI_CONFIG })
      setShowWifiPassword(true)
    } else {
      setUrlTextInput(SAMPLE_URL_TEXT)
    }
  }

  const handleClearQr = () => {
    setWifiConfig({
      ssid: '',
      password: '',
      authType: 'WPA',
      hidden: false,
    })
    setUrlTextInput('')
    setPrintPasswordOnPng(false)
  }

  const handleGenerateWifiPassword = () => {
    const generated = generateSecurePassword({
      mode: 'grouped',
      groupCount: 4,
      groupSize: 4,
    })
    setWifiConfig((prev) => ({
      ...prev,
      authType: prev.authType === 'nopass' ? 'WPA' : prev.authType,
      password: generated,
    }))
    setShowWifiPassword(true)
  }

  const handleJumpToPasswordAudit = () => {
    setTargetPassword(wifiConfig.password)
    setMaskTargetPassword(false)
    setActiveTab('password')
  }

  const handleApplyPasswordToWifi = (pw: string) => {
    setWifiConfig((prev) => ({
      ...prev,
      authType: prev.authType === 'nopass' ? 'WPA' : prev.authType,
      password: pw,
    }))
    setQrMode('wifi')
    setActiveTab('qr')
  }

  const handleSelectPwMode = (mode: PasswordGeneratorMode) => {
    const next = { ...pwOptions, mode }
    setPwOptions(next)
    const generated = generateSecurePassword(next)
    setTargetPassword(generated)
    setMaskTargetPassword(false)
  }

  const handleGenerateMainPassword = () => {
    const generated = generateSecurePassword(pwOptions)
    setTargetPassword(generated)
    setMaskTargetPassword(false)
  }

  const handleGenerateBatch = () => {
    setBatchCandidates(generatePasswordBatch(5, pwOptions))
  }

  const handleLoadWeakSample = () => {
    setTargetPassword(SAMPLE_WEAK_PASSWORD)
    setMaskTargetPassword(false)
    setShowTransferQr(false)
  }

  const handleClearPassword = () => {
    setTargetPassword('')
    setBatchCandidates([])
    setShowTransferQr(false)
  }

  const handleDownloadSvg = () => {
    if (!qrResult.ok) return
    const svgContent = buildStandaloneQrSvg(qrResult.matrix, qrResult.quietZone, 12)
    const blob = new Blob([svgContent], { type: 'image/svg+xml;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'temotobox-qr.svg'
    document.body.appendChild(a)
    a.click()
    a.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  const buildCurrentCanvas = () => {
    if (!qrResult.ok) return null
    const useWifiCard = qrMode === 'wifi' && printSsidOnPng
    return renderQrCanvas({
      matrix: qrResult.matrix,
      quietZone: qrResult.quietZone,
      targetSize: pngResolution,
      cardInfo: useWifiCard
        ? {
            ssid: wifiConfig.ssid,
            password:
              printPasswordOnPng && wifiConfig.authType !== 'nopass'
                ? wifiConfig.password
                : undefined,
            authType: wifiConfig.authType,
          }
        : undefined,
    })
  }

  const handleDownloadPng = () => {
    const canvas = buildCurrentCanvas()
    if (!canvas) return
    canvas.toBlob((blob) => {
      if (!blob) return
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download =
        qrMode === 'wifi' && printSsidOnPng
          ? 'temotobox-wifi-card.png'
          : 'temotobox-qr.png'
      document.body.appendChild(a)
      a.click()
      a.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    }, 'image/png')
  }

  const handleCopyPng = async () => {
    const canvas = buildCurrentCanvas()
    if (!canvas || typeof ClipboardItem === 'undefined') return
    try {
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/png')
      )
      if (!blob) return
      await navigator.clipboard.write([
        new ClipboardItem({ 'image/png': blob }),
      ])
      triggerCopied('qr-png')
    } catch {
      // Clipboard API 非対応・制限時は例外を投げない
    }
  }

  const handleCopyText = async (text: string, key: string) => {
    if (!text) return
    try {
      await navigator.clipboard.writeText(text)
      triggerCopied(key)
    } catch {
      // Clipboard API 制限時は無視
    }
  }

  const pwMeta = strengthMeta(passwordReport.level)
  const wifiPwMeta = strengthMeta(wifiPasswordReport.level)

  return (
    <div className="space-y-4">
      {/* 1段目: 2大モード切替タブ（390px幅でも1行収まり保証） */}
      <div
        role="tablist"
        aria-label="機能モード切替"
        className="grid grid-cols-2 gap-1.5 rounded-xl border border-slate-200 bg-slate-100/90 p-1"
      >
        <button
          type="button"
          role="tab"
          id="tab-qr"
          aria-selected={activeTab === 'qr'}
          aria-controls="panel-qr"
          onClick={() => setActiveTab('qr')}
          className={`inline-flex items-center justify-center gap-1 rounded-lg px-1.5 py-2 text-xs font-bold whitespace-nowrap transition sm:gap-1.5 sm:px-3 sm:text-sm ${
            activeTab === 'qr'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <QrCode
            className="h-3.5 w-3.5 shrink-0 text-sky-700 sm:h-4 sm:w-4"
            aria-hidden="true"
          />
          <span>QRコード作成</span>
        </button>
        <button
          type="button"
          role="tab"
          id="tab-password"
          aria-selected={activeTab === 'password'}
          aria-controls="panel-password"
          onClick={() => setActiveTab('password')}
          className={`inline-flex items-center justify-center gap-1 rounded-lg px-1.5 py-2 text-xs font-bold whitespace-nowrap transition sm:gap-1.5 sm:px-3 sm:text-sm ${
            activeTab === 'password'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <ShieldCheck
            className="h-3.5 w-3.5 shrink-0 text-emerald-700 sm:h-4 sm:w-4"
            aria-hidden="true"
          />
          <span>パスワード生成・診断</span>
        </button>
      </div>

      {/* ==================== タブ1: QRコード作成 ==================== */}
      {activeTab === 'qr' && (
        <div
          role="tabpanel"
          id="panel-qr"
          aria-labelledby="tab-qr"
          className="space-y-4"
        >
          {/* サブモード切替ピル ＆ サンプル/クリア */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              role="group"
              aria-label="QRコードの種類"
              className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5"
            >
              <button
                type="button"
                aria-pressed={qrMode === 'wifi'}
                onClick={() => setQrMode('wifi')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-bold transition ${
                  qrMode === 'wifi'
                    ? 'bg-sky-700 text-white shadow-xs'
                    : 'text-slate-700 hover:bg-white'
                }`}
              >
                <Wifi className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Wi-Fi接続</span>
              </button>
              <button
                type="button"
                aria-pressed={qrMode === 'url-text'}
                onClick={() => setQrMode('url-text')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-bold transition ${
                  qrMode === 'url-text'
                    ? 'bg-sky-700 text-white shadow-xs'
                    : 'text-slate-700 hover:bg-white'
                }`}
              >
                <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>URL・テキスト</span>
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleLoadQrSample}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-sky-300 hover:text-sky-700"
              >
                <Sparkles className="h-3.5 w-3.5 text-sky-600" aria-hidden="true" />
                <span>サンプルを試す</span>
              </button>
              <button
                type="button"
                onClick={handleClearQr}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 transition hover:border-rose-300 hover:text-rose-700"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>クリア</span>
              </button>
            </div>
          </div>

          {/* 主作業エリア: 左=入力 / 右=QRプレビュー＆書き出し */}
          <div className="grid gap-4 lg:grid-cols-[1.15fr_0.85fr]">
            <div className="min-w-0 space-y-3 rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 sm:p-4">
              {qrMode === 'wifi' ? (
                <>
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="wifi-ssid-input"
                        className="text-xs font-bold text-slate-800"
                      >
                        ネットワーク名（SSID）
                      </label>
                      <span className="text-[11px] font-medium text-slate-500">
                        {new TextEncoder().encode(wifiConfig.ssid).length} / 32 B
                      </span>
                    </div>
                    <input
                      id="wifi-ssid-input"
                      type="text"
                      value={wifiConfig.ssid}
                      onChange={(e) =>
                        setWifiConfig((prev) => ({ ...prev, ssid: e.target.value }))
                      }
                      placeholder="例: Corp_Guest_5G"
                      autoComplete="off"
                      autoCorrect="off"
                      autoCapitalize="off"
                      spellCheck={false}
                      data-1p-ignore="true"
                      data-lpignore="true"
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-600 focus:outline-none"
                    />
                  </div>

                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <label
                        htmlFor="wifi-password-input"
                        className="text-xs font-bold text-slate-800"
                      >
                        Wi-Fiパスワード
                      </label>
                      <button
                        type="button"
                        onClick={handleGenerateWifiPassword}
                        className="inline-flex items-center gap-1 rounded-md border border-sky-200 bg-sky-50 px-2 py-0.5 text-[11px] font-bold text-sky-800 transition hover:bg-sky-100"
                      >
                        <RefreshCw className="h-3 w-3" aria-hidden="true" />
                        <span>安全なPWを自動生成</span>
                      </button>
                    </div>

                    <div className="relative mt-1">
                      <input
                        id="wifi-password-input"
                        type={showWifiPassword ? 'text' : 'password'}
                        disabled={wifiConfig.authType === 'nopass'}
                        value={
                          wifiConfig.authType === 'nopass' ? '' : wifiConfig.password
                        }
                        onChange={(e) =>
                          setWifiConfig((prev) => ({
                            ...prev,
                            password: e.target.value,
                          }))
                        }
                        placeholder={
                          wifiConfig.authType === 'nopass'
                            ? '暗号化なしのためパスワード不要'
                            : '8〜63文字の半角英数字・記号'
                        }
                        autoComplete="off"
                        autoCorrect="off"
                        autoCapitalize="off"
                        spellCheck={false}
                        data-1p-ignore="true"
                        data-lpignore="true"
                        className="w-full rounded-lg border border-slate-300 bg-white py-2 pr-10 pl-3 font-mono text-sm text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-sky-600 focus:outline-none disabled:bg-slate-100 disabled:text-slate-400"
                      />
                      {wifiConfig.authType !== 'nopass' && (
                        <button
                          type="button"
                          onClick={() => setShowWifiPassword((v) => !v)}
                          aria-label={
                            showWifiPassword
                              ? 'Wi-Fiパスワードを伏字にする'
                              : 'Wi-Fiパスワードを表示する'
                          }
                          className="absolute inset-y-0 right-0 flex items-center px-2.5 text-slate-500 hover:text-slate-800"
                        >
                          {showWifiPassword ? (
                            <EyeOff className="h-4 w-4" aria-hidden="true" />
                          ) : (
                            <Eye className="h-4 w-4" aria-hidden="true" />
                          )}
                        </button>
                      )}
                    </div>

                    {/* Wi-Fiパスワード連動ミニ強度バー */}
                    {wifiConfig.authType !== 'nopass' &&
                      wifiConfig.password.length > 0 && (
                        <div
                          data-testid="wifi-pw-mini-strength"
                          className="mt-1.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px]"
                        >
                          <div className="flex items-center gap-2">
                            <div
                              className="flex items-center gap-0.5"
                              aria-hidden="true"
                            >
                              {[1, 2, 3, 4, 5].map((idx) => (
                                <span
                                  key={idx}
                                  className={`h-1.5 w-3.5 rounded-full ${
                                    idx <= wifiPwMeta.bars
                                      ? wifiPwMeta.barColor
                                      : 'bg-slate-200'
                                  }`}
                                />
                              ))}
                            </div>
                            <span className="font-bold text-slate-800">
                              強度: {wifiPasswordReport.label}
                            </span>
                            <span className="text-slate-500">
                              ({wifiPasswordReport.effectiveEntropyBits} bit)
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={handleJumpToPasswordAudit}
                            className="font-bold text-sky-700 underline hover:text-sky-900"
                          >
                            詳細診断・調整へ
                          </button>
                        </div>
                      )}
                  </div>

                  <div className="grid gap-2.5 sm:grid-cols-[1fr_auto] sm:items-end">
                    <div>
                      <label
                        htmlFor="wifi-auth-select"
                        className="text-xs font-bold text-slate-800"
                      >
                        暗号化方式
                      </label>
                      <select
                        id="wifi-auth-select"
                        value={wifiConfig.authType}
                        onChange={(e) =>
                          setWifiConfig((prev) => ({
                            ...prev,
                            authType: e.target.value as WifiAuthType,
                          }))
                        }
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold text-slate-800 focus:border-sky-600 focus:outline-none"
                      >
                        <option value="WPA">WPA / WPA2 / WPA3（標準・推奨）</option>
                        <option value="SAE">WPA3専用（SAE）</option>
                        <option value="WEP">WEP（旧規格・非推奨）</option>
                        <option value="nopass">なし（暗号化なし）</option>
                      </select>
                    </div>

                    <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700">
                      <input
                        type="checkbox"
                        checked={wifiConfig.hidden}
                        onChange={(e) =>
                          setWifiConfig((prev) => ({
                            ...prev,
                            hidden: e.target.checked,
                          }))
                        }
                        className="h-3.5 w-3.5 rounded border-slate-300 text-sky-700"
                      />
                      <span>ステルスSSID</span>
                    </label>
                  </div>
                </>
              ) : (
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="qr-text-input"
                      className="text-xs font-bold text-slate-800"
                    >
                      URL または テキスト
                    </label>
                    <span className="text-[11px] font-medium text-slate-500">
                      {qrResult.utf8ByteLength.toLocaleString()} /{' '}
                      {qrResult.maxCapacityBytes.toLocaleString()} B (ECC:{ecc})
                    </span>
                  </div>
                  <textarea
                    id="qr-text-input"
                    rows={3}
                    value={urlTextInput}
                    onChange={(e) => setUrlTextInput(e.target.value)}
                    placeholder="https://example.com/... またはオフラインで渡したいテキストを入力"
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="off"
                    spellCheck={false}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-600 focus:outline-none"
                  />
                  {qrResult.ok && (
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
                      <span className="rounded-md border border-slate-200 bg-white px-2 py-0.5 font-semibold text-slate-800">
                        QR Version {qrResult.version}（{qrResult.moduleCount}×
                        {qrResult.moduleCount} セル）
                      </span>
                      <span>
                        読取密度:{' '}
                        <strong className="text-slate-800">
                          {qrResult.densityLevel === 'optimal'
                            ? '良好（名刺・スマホ画面でも高速読取）'
                            : qrResult.densityLevel === 'moderate'
                              ? '標準（一般的な印刷サイズ推奨）'
                              : '高密度（大きめの印刷・表示推奨）'}
                        </strong>
                      </span>
                    </div>
                  )}
                </div>
              )}

              {/* 規格・セキュリティ警告リスト */}
              {qrResult.warnings.length > 0 && (
                <div
                  data-testid="qr-warnings-panel"
                  className="space-y-1.5"
                  aria-live="polite"
                >
                  {qrResult.warnings.map((w) => (
                    <div
                      key={w.id}
                      className={`flex items-start gap-2 rounded-lg border p-2.5 text-xs leading-relaxed ${
                        w.severity === 'error'
                          ? 'border-rose-300 bg-rose-50 text-rose-900'
                          : w.severity === 'warning'
                            ? 'border-amber-300 bg-amber-50 text-amber-900'
                            : 'border-sky-200 bg-sky-50/80 text-sky-900'
                      }`}
                    >
                      {w.severity === 'error' ? (
                        <ShieldAlert
                          className="mt-0.5 h-4 w-4 shrink-0 text-rose-700"
                          aria-hidden="true"
                        />
                      ) : w.severity === 'warning' ? (
                        <AlertTriangle
                          className="mt-0.5 h-4 w-4 shrink-0 text-amber-700"
                          aria-hidden="true"
                        />
                      ) : (
                        <Info
                          className="mt-0.5 h-4 w-4 shrink-0 text-sky-700"
                          aria-hidden="true"
                        />
                      )}
                      <span>{w.message}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* 右カラム: QRプレビュー ＆ PNG/SVG/案内カード保存 */}
            <div className="flex min-w-0 flex-col justify-between rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4">
              <div className="flex flex-col items-center">
                {qrResult.ok ? (
                  <div className="rounded-xl border border-slate-200 bg-white p-2 shadow-2xs">
                    <svg
                      data-testid="qr-preview-svg"
                      viewBox={`0 0 ${qrResult.viewBoxSize} ${qrResult.viewBoxSize}`}
                      shapeRendering="crispEdges"
                      role="img"
                      aria-label="生成されたQRコード"
                      className="h-44 w-44 max-w-full"
                    >
                      <rect
                        width={qrResult.viewBoxSize}
                        height={qrResult.viewBoxSize}
                        fill="#ffffff"
                      />
                      <path d={qrResult.pathData} fill="#000000" />
                    </svg>
                  </div>
                ) : (
                  <div
                    data-testid="qr-empty-state"
                    className={`flex h-44 w-44 max-w-full flex-col items-center justify-center rounded-xl border border-dashed p-3 text-center text-xs leading-relaxed ${
                      qrResult.errorCode === 'BLOCKED_SCHEME' ||
                      qrResult.errorCode === 'CAPACITY_EXCEEDED'
                        ? 'border-rose-300 bg-rose-50/70 text-rose-800'
                        : 'border-slate-300 bg-slate-50 text-slate-500'
                    }`}
                  >
                    <QrCode
                      className="mb-2 h-8 w-8 opacity-60"
                      aria-hidden="true"
                    />
                    <span>{qrResult.message}</span>
                  </div>
                )}

                {qrMode === 'wifi' && (
                  <div className="mt-3 w-full space-y-1.5 rounded-lg border border-slate-200 bg-slate-50/80 p-2.5 text-xs">
                    <label className="flex cursor-pointer items-center gap-2 font-semibold text-slate-800">
                      <input
                        type="checkbox"
                        checked={printSsidOnPng}
                        onChange={(e) => setPrintSsidOnPng(e.target.checked)}
                        className="h-3.5 w-3.5 rounded border-slate-300 text-sky-700"
                      />
                      <span>PNG画像にSSID名を印字（掲示カード形式）</span>
                    </label>
                    {printSsidOnPng && wifiConfig.authType !== 'nopass' && (
                      <label className="flex cursor-pointer items-center gap-2 pl-5 text-[11px] font-medium text-slate-700">
                        <input
                          type="checkbox"
                          checked={printPasswordOnPng}
                          onChange={(e) => setPrintPasswordOnPng(e.target.checked)}
                          className="h-3.5 w-3.5 rounded border-slate-300 text-sky-700"
                        />
                        <span>パスワードも画像下部に印字する（来客掲示用）</span>
                      </label>
                    )}
                  </div>
                )}
              </div>

              <div className="mt-3 space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    data-testid="download-qr-png-btn"
                    disabled={!qrResult.ok}
                    onClick={handleDownloadPng}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-sky-700 px-3 py-2 text-xs font-bold text-white transition hover:bg-sky-800 disabled:cursor-not-allowed disabled:bg-slate-300"
                  >
                    <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>
                      {qrMode === 'wifi' && printSsidOnPng
                        ? '案内PNG保存'
                        : 'PNGを保存'}
                    </span>
                  </button>
                  <button
                    type="button"
                    data-testid="download-qr-svg-btn"
                    disabled={!qrResult.ok}
                    onClick={handleDownloadSvg}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-800 transition hover:border-sky-400 hover:text-sky-800 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <FileCode2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>SVGを保存</span>
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    data-testid="copy-qr-png-btn"
                    disabled={!qrResult.ok}
                    onClick={handleCopyPng}
                    className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {copiedKey === 'qr-png' ? (
                      <Check
                        className="h-3.5 w-3.5 text-emerald-600"
                        aria-hidden="true"
                      />
                    ) : (
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>
                      {copiedKey === 'qr-png' ? '画像コピー完了' : 'PNG画像をコピー'}
                    </span>
                  </button>

                  {qrMode === 'wifi' ? (
                    <button
                      type="button"
                      data-testid="copy-wifi-text-btn"
                      disabled={!qrResult.ok}
                      onClick={() =>
                        handleCopyText(formatWifiShareText(wifiConfig), 'wifi-text')
                      }
                      className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {copiedKey === 'wifi-text' ? (
                        <Check
                          className="h-3.5 w-3.5 text-emerald-600"
                          aria-hidden="true"
                        />
                      ) : (
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span>
                        {copiedKey === 'wifi-text'
                          ? '案内文コピー済'
                          : '案内文をコピー'}
                      </span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={!qrResult.ok}
                      onClick={() => handleCopyText(urlTextInput, 'raw-payload')}
                      className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {copiedKey === 'raw-payload' ? (
                        <Check
                          className="h-3.5 w-3.5 text-emerald-600"
                          aria-hidden="true"
                        />
                      ) : (
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span>
                        {copiedKey === 'raw-payload'
                          ? '文字列コピー済'
                          : '入力文字列コピー'}
                      </span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* 2カラム外側の全幅詳細設定 <details> */}
          <details className="group rounded-xl border border-slate-200 bg-slate-50/70">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-2.5 text-xs font-bold text-slate-800">
              <span className="inline-flex items-center gap-1.5">
                <SlidersHorizontal
                  className="h-3.5 w-3.5 text-slate-500"
                  aria-hidden="true"
                />
                <span>
                  QR詳細設定・格納文字列の確認（誤り訂正: {ecc} / 余白: {quietZone}
                  セル / PNG基準幅: {pngResolution}px）
                </span>
              </span>
              <span className="text-[11px] font-semibold text-sky-700">
                開閉
              </span>
            </summary>
            <div className="space-y-3 border-t border-slate-200 px-4 py-3.5 text-xs">
              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label
                    htmlFor="qr-ecc-select"
                    className="font-bold text-slate-800"
                  >
                    誤り訂正レベル（汚れ耐性）
                  </label>
                  <select
                    id="qr-ecc-select"
                    value={ecc}
                    onChange={(e) => setEcc(e.target.value as QrErrorCorrection)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-slate-800"
                  >
                    <option value="L">L（約7%復元・低密度長文向け）</option>
                    <option value="M">M（約15%復元・標準バランス）</option>
                    <option value="Q">Q（約25%復元・会議室/店舗掲示推奨）</option>
                    <option value="H">H（約30%復元・最高耐性）</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="qr-quiet-select"
                    className="font-bold text-slate-800"
                  >
                    周囲の白余白（Quiet Zone）
                  </label>
                  <select
                    id="qr-quiet-select"
                    value={quietZone}
                    onChange={(e) =>
                      setQuietZone(Number(e.target.value) as QrQuietZone)
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-slate-800"
                  >
                    <option value={4}>4セル（ISO規格準拠・推奨）</option>
                    <option value={2}>2セル（スリム余白）</option>
                    <option value={0}>0セル（白背景へ配置時のみ）</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="qr-png-size-select"
                    className="font-bold text-slate-800"
                  >
                    PNG出力解像度（基準幅）
                  </label>
                  <select
                    id="qr-png-size-select"
                    value={pngResolution}
                    onChange={(e) =>
                      setPngResolution(Number(e.target.value) as PngResolution)
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-slate-800"
                  >
                    <option value={256}>256 px（Web・チャット貼付）</option>
                    <option value={512}>512 px（標準・社内資料向け）</option>
                    <option value={1024}>1024 px（高解像度・A4掲示印刷向け）</option>
                  </select>
                </div>
              </div>

              {qrResult.ok && (
                <div>
                  <span className="font-bold text-slate-800">
                    QRへ格納されるエスケープ済みペイロード（ローカル検証用）
                  </span>
                  <input
                    type="text"
                    readOnly
                    data-testid="qr-encoded-payload"
                    value={
                      qrMode === 'wifi' && !showWifiPassword && wifiConfig.password
                        ? qrResult.payload.replace(
                            /;P:.*?;(?=H:true;;|;$)/,
                            ';P:••••••••;'
                          )
                        : qrResult.payload
                    }
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-[11px] text-slate-700"
                  />
                </div>
              )}
            </div>
          </details>
        </div>
      )}

      {/* ==================== タブ2: パスワード生成・診断 ==================== */}
      {activeTab === 'password' && (
        <div
          role="tabpanel"
          id="panel-password"
          aria-labelledby="tab-password"
          className="space-y-4"
        >
          {/* 生成方式ピル ＆ 弱点診断サンプル / クリア */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              role="group"
              aria-label="パスワード形式"
              className="inline-flex flex-wrap rounded-lg border border-slate-200 bg-slate-50 p-0.5"
            >
              {(
                [
                  { id: 'random', label: 'ランダム文字列' },
                  { id: 'grouped', label: '区切り英数字' },
                  { id: 'passphrase', label: '英単語パスフレーズ' },
                ] as { id: PasswordGeneratorMode; label: string }[]
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={pwOptions.mode === item.id}
                  onClick={() => handleSelectPwMode(item.id)}
                  className={`rounded-md px-2 py-1.5 text-[11px] font-bold transition sm:px-2.5 sm:text-xs ${
                    pwOptions.mode === item.id
                      ? 'bg-emerald-700 text-white shadow-xs'
                      : 'text-slate-700 hover:bg-white'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleLoadWeakSample}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-amber-300 hover:text-amber-800"
              >
                <Sparkles
                  className="h-3.5 w-3.5 text-amber-600"
                  aria-hidden="true"
                />
                <span>弱点診断サンプル</span>
              </button>
              <button
                type="button"
                onClick={handleClearPassword}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 transition hover:border-rose-300 hover:text-rose-700"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>クリア</span>
              </button>
            </div>
          </div>

          {/* 主作業エリア: 左=生成・入力 / 右=強度・NIST診断カルテ */}
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="min-w-0 space-y-3 rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 sm:p-4">
              <div>
                <label
                  htmlFor="pw-target-input"
                  className="text-xs font-bold text-slate-800"
                >
                  生成・診断するパスワード
                </label>
                <div className="relative mt-1">
                  <input
                    id="pw-target-input"
                    type={maskTargetPassword ? 'password' : 'text'}
                    value={targetPassword}
                    onChange={(e) => setTargetPassword(e.target.value)}
                    placeholder="自動生成ボタンを押すか、診断したい文字列を入力"
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="off"
                    spellCheck={false}
                    data-1p-ignore="true"
                    data-lpignore="true"
                    className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pr-10 pl-3 font-mono text-sm text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setMaskTargetPassword((v) => !v)}
                    aria-label={
                      maskTargetPassword
                        ? 'パスワードを表示する'
                        : 'パスワードを伏字にする'
                    }
                    className="absolute inset-y-0 right-0 flex items-center px-2.5 text-slate-500 hover:text-slate-800"
                  >
                    {maskTargetPassword ? (
                      <Eye className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <EyeOff className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              {/* アクションバー */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-testid="generate-password-btn"
                  onClick={handleGenerateMainPassword}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-bold text-white transition hover:bg-emerald-800"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>自動生成</span>
                </button>

                <button
                  type="button"
                  disabled={!targetPassword}
                  onClick={() => handleCopyText(targetPassword, 'main-pw')}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-800 transition hover:border-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {copiedKey === 'main-pw' ? (
                    <Check
                      className="h-3.5 w-3.5 text-emerald-600"
                      aria-hidden="true"
                    />
                  ) : (
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>{copiedKey === 'main-pw' ? 'コピー完了' : 'コピー'}</span>
                </button>

                <button
                  type="button"
                  data-testid="apply-pw-to-wifi-btn"
                  disabled={!targetPassword}
                  onClick={() => handleApplyPasswordToWifi(targetPassword)}
                  className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-2 text-xs font-bold text-sky-800 transition hover:bg-sky-100 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Wifi className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Wi-Fi QRへ反映</span>
                </button>

                <button
                  type="button"
                  disabled={!targetPassword}
                  aria-pressed={showTransferQr}
                  onClick={() => setShowTransferQr((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-700 transition hover:border-slate-300 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <QrCode className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{showTransferQr ? 'スマホQRを閉じる' : 'スマホ読取QR'}</span>
                </button>
              </div>

              {/* スマホ実機転送用の一時QRコード展開 */}
              {showTransferQr && transferQrResult && transferQrResult.ok && (
                <div
                  data-testid="pw-transfer-qr-box"
                  className="flex items-center gap-3 rounded-lg border border-amber-200 bg-amber-50/60 p-2.5 text-xs"
                >
                  <div className="shrink-0 rounded-md border border-slate-200 bg-white p-1">
                    <svg
                      viewBox={`0 0 ${transferQrResult.viewBoxSize} ${transferQrResult.viewBoxSize}`}
                      shapeRendering="crispEdges"
                      role="img"
                      aria-label="スマホ転送用パスワードQRコード"
                      className="h-24 w-24"
                    >
                      <rect
                        width={transferQrResult.viewBoxSize}
                        height={transferQrResult.viewBoxSize}
                        fill="#ffffff"
                      />
                      <path d={transferQrResult.pathData} fill="#000000" />
                    </svg>
                  </div>
                  <p className="leading-relaxed text-amber-950">
                    <strong>手元スマホへのオフライン転送用:</strong>{' '}
                    チャット等で送らずカメラ読取で入力できます。周囲からの画面覗き見にご注意の上、読み取り後は閉じてください。
                  </p>
                </div>
              )}

              {/* 生成条件（モード別コンパクトUI） */}
              {pwOptions.mode === 'random' && (
                <div className="space-y-2.5 rounded-lg border border-slate-200 bg-white p-3 text-xs">
                  <div>
                    <div className="flex items-center justify-between font-bold text-slate-800">
                      <label htmlFor="pw-length-range">文字数（NIST単体推奨: 15文字以上）</label>
                      <span className="font-mono text-sm text-emerald-800">
                        {pwOptions.length} 文字
                      </span>
                    </div>
                    <input
                      id="pw-length-range"
                      type="range"
                      min={8}
                      max={64}
                      value={pwOptions.length}
                      onChange={(e) =>
                        setPwOptions((prev) => ({
                          ...prev,
                          length: Number(e.target.value),
                        }))
                      }
                      className="mt-1.5 w-full accent-emerald-700"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2 font-semibold text-slate-700">
                    <label className="flex cursor-pointer items-center gap-2">
                      <input
                        type="checkbox"
                        checked={pwOptions.includeUppercase}
                        onChange={(e) =>
                          setPwOptions((prev) => ({
                            ...prev,
                            includeUppercase: e.target.checked,
                          }))
                        }
                        className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-700"
                      />
                      <span>英大文字 (A-Z)</span>
                    </label>
                    <label className="flex cursor-pointer items-center gap-2">
                      <input
                        type="checkbox"
                        checked={pwOptions.includeLowercase}
                        onChange={(e) =>
                          setPwOptions((prev) => ({
                            ...prev,
                            includeLowercase: e.target.checked,
                          }))
                        }
                        className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-700"
                      />
                      <span>英小文字 (a-z)</span>
                    </label>
                    <label className="flex cursor-pointer items-center gap-2">
                      <input
                        type="checkbox"
                        checked={pwOptions.includeDigits}
                        onChange={(e) =>
                          setPwOptions((prev) => ({
                            ...prev,
                            includeDigits: e.target.checked,
                          }))
                        }
                        className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-700"
                      />
                      <span>数字 (0-9)</span>
                    </label>
                    <label className="flex cursor-pointer items-center gap-2">
                      <input
                        type="checkbox"
                        checked={pwOptions.includeSymbols}
                        onChange={(e) =>
                          setPwOptions((prev) => ({
                            ...prev,
                            includeSymbols: e.target.checked,
                          }))
                        }
                        className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-700"
                      />
                      <span>記号 (!@#$...)</span>
                    </label>
                  </div>

                  <label className="flex cursor-pointer items-center gap-2 border-t border-slate-100 pt-2 font-semibold text-slate-700">
                    <input
                      type="checkbox"
                      checked={pwOptions.excludeAmbiguous}
                      onChange={(e) =>
                        setPwOptions((prev) => ({
                          ...prev,
                          excludeAmbiguous: e.target.checked,
                        }))
                      }
                      className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-700"
                    />
                    <span>誤読しやすい文字を除外（0 / O / 1 / l / I / |）</span>
                  </label>
                </div>
              )}

              {pwOptions.mode === 'grouped' && (
                <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-3 text-xs">
                  <div className="flex items-center justify-between font-bold text-slate-800">
                    <label htmlFor="pw-group-range">
                      4文字ブロック数（スマホ手入力・来客Wi-Fi向け）
                    </label>
                    <span className="font-mono text-emerald-800">
                      {pwOptions.groupCount} ブロック（
                      {pwOptions.groupCount * 4 + (pwOptions.groupCount - 1)} 文字）
                    </span>
                  </div>
                  <input
                    id="pw-group-range"
                    type="range"
                    min={3}
                    max={8}
                    value={pwOptions.groupCount}
                    onChange={(e) =>
                      setPwOptions((prev) => ({
                        ...prev,
                        groupCount: Number(e.target.value),
                      }))
                    }
                    className="w-full accent-emerald-700"
                  />
                  <p className="text-[11px] text-slate-500">
                    紛らわしい文字（0/O/1/l/I）を自動除外した英数字をハイフンで区切ります。
                  </p>
                </div>
              )}

              {pwOptions.mode === 'passphrase' && (
                <div className="space-y-2.5 rounded-lg border border-slate-200 bg-white p-3 text-xs">
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label
                        htmlFor="pw-word-count"
                        className="font-bold text-slate-800"
                      >
                        英単語数
                      </label>
                      <select
                        id="pw-word-count"
                        value={pwOptions.wordCount}
                        onChange={(e) =>
                          setPwOptions((prev) => ({
                            ...prev,
                            wordCount: Number(e.target.value),
                          }))
                        }
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold"
                      >
                        {[4, 5, 6, 7, 8].map((n) => (
                          <option key={n} value={n}>
                            {n} 単語{n === 5 ? '（推奨）' : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label
                        htmlFor="pw-word-sep"
                        className="font-bold text-slate-800"
                      >
                        区切り文字
                      </label>
                      <select
                        id="pw-word-sep"
                        value={pwOptions.wordSeparator}
                        onChange={(e) =>
                          setPwOptions((prev) => ({
                            ...prev,
                            wordSeparator: e.target.value as WordSeparator,
                          }))
                        }
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold"
                      >
                        <option value="-">ハイフン (-)</option>
                        <option value=".">ピリオド (.)</option>
                        <option value="_">アンダースコア (_)</option>
                        <option value=" ">スペース ( )</option>
                      </select>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-4 pt-1 font-semibold text-slate-700">
                    <label className="flex cursor-pointer items-center gap-2">
                      <input
                        type="checkbox"
                        checked={pwOptions.capitalizeWords}
                        onChange={(e) =>
                          setPwOptions((prev) => ({
                            ...prev,
                            capitalizeWords: e.target.checked,
                          }))
                        }
                        className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-700"
                      />
                      <span>先頭を大文字化</span>
                    </label>
                    <label className="flex cursor-pointer items-center gap-2">
                      <input
                        type="checkbox"
                        checked={pwOptions.appendDigits}
                        onChange={(e) =>
                          setPwOptions((prev) => ({
                            ...prev,
                            appendDigits: e.target.checked,
                          }))
                        }
                        className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-700"
                      />
                      <span>末尾に数字2桁を付加</span>
                    </label>
                  </div>
                </div>
              )}
            </div>

            {/* 右カラム: 強度・エントロピー・NIST SP 800-63B-4 診断カルテ */}
            <div className="flex min-w-0 flex-col justify-between space-y-3 rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4">
              <div className="space-y-3" aria-live="polite">
                {/* 5分割強度メーター */}
                <div data-testid="pw-strength-meter">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-700">
                      オフライン強度判定
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-bold ${
                        passwordReport.codePointLength === 0
                          ? 'border-slate-200 bg-slate-100 text-slate-600'
                          : pwMeta.badgeClass
                      }`}
                    >
                      {passwordReport.codePointLength === 0 ? null : passwordReport.level >=
                        3 ? (
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : passwordReport.level === 2 ? (
                        <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span>{passwordReport.label}</span>
                    </span>
                  </div>
                  <div
                    className="mt-2 grid grid-cols-5 gap-1.5"
                    aria-hidden="true"
                  >
                    {[1, 2, 3, 4, 5].map((idx) => (
                      <div
                        key={idx}
                        className={`h-2 rounded-full transition-colors ${
                          passwordReport.codePointLength > 0 &&
                          idx <= pwMeta.bars
                            ? pwMeta.barColor
                            : 'bg-slate-200'
                        }`}
                      />
                    ))}
                  </div>
                </div>

                {/* エントロピー＆GPU解読時間カード */}
                <div className="grid grid-cols-2 gap-2">
                  <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5">
                    <div className="text-[11px] font-semibold text-slate-500">
                      推定実効エントロピー
                    </div>
                    <div
                      data-testid="pw-effective-entropy"
                      className="mt-0.5 font-mono text-base font-bold text-slate-900"
                    >
                      {passwordReport.effectiveEntropyBits} bit
                    </div>
                    {passwordReport.codePointLength > 0 && (
                      <div className="text-[10px] text-slate-500">
                        単純文字種計算: {passwordReport.rawEntropyBits} bit
                      </div>
                    )}
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5">
                    <div className="text-[11px] font-semibold text-slate-500">
                      総当たり解読目安
                    </div>
                    <div className="mt-0.5 text-sm font-bold text-slate-900">
                      {passwordReport.crackTimeDisplay}
                    </div>
                    <div className="text-[10px] text-slate-500">
                      オフラインGPU 100億回/秒想定
                    </div>
                  </div>
                </div>

                {/* NIST SP 800-63B-4 基準適合度 */}
                <div
                  data-testid="pw-nist-badge"
                  className={`rounded-lg border px-3 py-2 text-xs leading-relaxed ${
                    passwordReport.nistStatus === 'single-factor-ready'
                      ? 'border-emerald-200 bg-emerald-50/70 text-emerald-950'
                      : passwordReport.nistStatus === 'mfa-acceptable'
                        ? 'border-sky-200 bg-sky-50/70 text-sky-950'
                        : passwordReport.nistStatus === 'ineligible'
                          ? 'border-rose-300 bg-rose-50 text-rose-950'
                          : 'border-slate-200 bg-slate-50 text-slate-600'
                  }`}
                >
                  {passwordReport.nistSummary}
                </div>

                {/* 弱点・構造検査リスト */}
                {passwordReport.findings.length > 0 && (
                  <ul
                    data-testid="pw-findings-list"
                    className="space-y-1.5 text-xs"
                  >
                    {passwordReport.findings.map((f) => (
                      <li
                        key={f.code}
                        className={`flex items-start gap-1.5 rounded-lg border px-2.5 py-2 leading-relaxed ${
                          f.severity === 'critical'
                            ? 'border-rose-300 bg-rose-50 text-rose-900'
                            : f.severity === 'warning'
                              ? 'border-amber-300 bg-amber-50 text-amber-900'
                              : 'border-emerald-200 bg-emerald-50/60 text-emerald-900'
                        }`}
                      >
                        {f.severity === 'critical' ? (
                          <ShieldAlert
                            className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-700"
                            aria-hidden="true"
                          />
                        ) : f.severity === 'warning' ? (
                          <AlertTriangle
                            className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700"
                            aria-hidden="true"
                          />
                        ) : (
                          <CheckCircle2
                            className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-700"
                            aria-hidden="true"
                          />
                        )}
                        <span>{f.message}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* 常時可視の過信防止・外部DB非照合明示（03必須要件） */}
              <div
                data-testid="pw-offline-limit-notice"
                className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] leading-relaxed text-slate-600"
              >
                <strong className="text-slate-800">
                  オフライン診断の範囲について:
                </strong>{' '}
                入力データを外部へ一切送信しない設計のため、外部の漏洩パスワードDB（Have I Been Pwned等）への通信照合は行っていません。高評価でも、他サービスで使い回したパスワードは絶対に使用しないでください。
              </div>
            </div>
          </div>

          {/* 2カラム外側の全幅詳細設定・5件一括候補生成 <details> */}
          <details className="group rounded-xl border border-slate-200 bg-slate-50/70">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-2.5 text-xs font-bold text-slate-800">
              <span className="inline-flex items-center gap-1.5">
                <SlidersHorizontal
                  className="h-3.5 w-3.5 text-slate-500"
                  aria-hidden="true"
                />
                <span>
                  生成の詳細設定・5件一括候補リスト（使用記号の個別指定・候補比較）
                </span>
              </span>
              <span className="text-[11px] font-semibold text-emerald-800">
                開閉
              </span>
            </summary>
            <div className="space-y-3 border-t border-slate-200 px-4 py-3.5 text-xs">
              <div className="flex flex-wrap items-end gap-3">
                <div className="min-w-56 flex-1">
                  <label
                    htmlFor="pw-custom-symbols"
                    className="font-bold text-slate-800"
                  >
                    使用する記号一覧（社内システムの記号制限に合わせて編集可）
                  </label>
                  <input
                    id="pw-custom-symbols"
                    type="text"
                    value={pwOptions.customSymbols}
                    onChange={(e) =>
                      setPwOptions((prev) => ({
                        ...prev,
                        customSymbols: e.target.value,
                      }))
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900"
                  />
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setPwOptions((prev) => ({
                      ...prev,
                      customSymbols: DEFAULT_CUSTOM_SYMBOLS,
                    }))
                  }
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-600 hover:text-slate-900"
                >
                  既定の記号へ戻す
                </button>
              </div>

              <div className="border-t border-slate-200 pt-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-slate-800">
                    複数候補をまとめて比較（履歴は保存されません）
                  </span>
                  <button
                    type="button"
                    data-testid="generate-batch-pw-btn"
                    onClick={handleGenerateBatch}
                    className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-3 py-1.5 font-bold text-white hover:bg-slate-900"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>候補を5件生成</span>
                  </button>
                </div>

                {batchCandidates.length > 0 && (
                  <ul className="mt-2.5 space-y-1.5">
                    {batchCandidates.map((cand, idx) => {
                      const rep = analyzePasswordStrength(cand, contextHints)
                      const cKey = `batch-${idx}`
                      return (
                        <li
                          key={`${idx}-${cand}`}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2"
                        >
                          <code className="break-all font-mono text-xs text-slate-900">
                            {cand}
                          </code>
                          <div className="flex items-center gap-1.5">
                            <span className="text-[11px] font-semibold text-slate-500">
                              {rep.effectiveEntropyBits} bit
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setTargetPassword(cand)
                                setMaskTargetPassword(false)
                              }}
                              className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
                            >
                              診断枠へセット
                            </button>
                            <button
                              type="button"
                              onClick={() => handleCopyText(cand, cKey)}
                              className="rounded-md border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100"
                            >
                              {copiedKey === cKey ? 'コピー済' : 'コピー'}
                            </button>
                          </div>
                        </li>
                      )
                    })}
                  </ul>
                )}
              </div>
            </div>
          </details>
        </div>
      )}

      {/* 登録商標表記（法務必須） */}
      <p className="text-[11px] text-slate-500">
        ※「QRコード」は株式会社デンソーウェーブの登録商標です。生成・診断データはブラウザのメモリ上のみで処理され、永続ストレージ（localStorage等）やURLには一切保存されません。
      </p>
    </div>
  )
}
