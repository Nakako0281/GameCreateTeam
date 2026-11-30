import { describe, expect, it } from 'vitest'
import {
   analyzePasswordStrength,
  buildStandaloneQrSvg,
  buildWifiQrPayload,
  escapeWifiField,
  escapeXml,
  formatWifiShareText,
  generatePasswordBatch,
  generateQrCode,
  generateSecurePassword,
  generateWifiQrCode,
  inspectUrlOrTextPayload,
  PASSPHRASE_WORDLIST,
  QR_MAX_BYTE_CAPACITY,
  randomIntUnbiased,
  SAMPLE_WEAK_PASSWORD,
  SAMPLE_WIFI_CONFIG,
} from '../offline-qr-password'

describe('offline-qr-password core logic', () => {
  describe('escapeWifiField & buildWifiQrPayload (ZXing / IEEE 802.11)', () => {
    it('escapes all 5 ZXing special characters in a single pass without double-escaping', () => {
      const tricky = 'Corp\\Guest;5G,Room:A"1"'
      expect(escapeWifiField(tricky)).toBe(
        'Corp\\\\Guest\\;5G\\,Room\\:A\\"1\\"'
      )
    })

    it('builds standard WPA payload and omits H: when hidden is false', () => {
      const res = buildWifiQrPayload({
        ssid: 'Office;Net\\01',
        password: 'Pass:Word,123"!',
        authType: 'WPA',
        hidden: false,
      })
      expect(res.ok).toBe(true)
      expect(res.payload).toBe(
        'WIFI:T:WPA;S:Office\\;Net\\\\01;P:Pass\\:Word\\,123\\"!;'+ ';'
      )
      expect(res.payload).not.toContain('H:false')
      expect(res.warnings).toEqual([])
    })

    it('includes H:true; when hidden is true and omits P: when authType is nopass', () => {
      const hiddenWpa = buildWifiQrPayload({
        ssid: 'HiddenCorp',
        password: 'StrongPassword12345',
        authType: 'SAE',
        hidden: true,
      })
      expect(hiddenWpa.ok).toBe(true)
      expect(hiddenWpa.payload).toBe(
        'WIFI:T:SAE;S:HiddenCorp;P:StrongPassword12345;H:true;;'
      )

      const openWifi = buildWifiQrPayload({
        ssid: 'LobbyFreeWiFi',
        password: 'ResidualSecretShouldNotAppear',
        authType: 'nopass',
        hidden: false,
      })
      expect(openWifi.ok).toBe(true)
      expect(openWifi.payload).toBe('WIFI:T:nopass;S:LobbyFreeWiFi;;')
      expect(openWifi.payload).not.toContain('ResidualSecretShouldNotAppear')
      expect(openWifi.warnings.some((w) => w.id === 'nopass-unencrypted')).toBe(
        true
      )
    })

    it('validates IEEE 802.11 32-byte UTF-8 SSID limit and WPA 8..63 ASCII passphrase rules', () => {
      // 日本語11文字 = 33 bytes (> 32 bytes)
      const over32BytesSsid = 'あいうえおかきくけこさ'
      const resSsid = buildWifiQrPayload({
        ssid: over32BytesSsid,
        password: 'ValidAsciiPassword12345',
        authType: 'WPA',
        hidden: false,
      })
      expect(resSsid.ok).toBe(true)
      expect(
        resSsid.warnings.some((w) => w.id === 'ssid-bytes-over-32')
      ).toBe(true)

      // 7文字パスワード + 全角文字混入
      const badWpa = buildWifiQrPayload({
        ssid: 'CorpWiFi',
        password: 'short全',
        authType: 'WPA',
        hidden: false,
      })
      expect(
        badWpa.warnings.some((w) => w.id === 'wpa-length-invalid')
      ).toBe(true)
      expect(badWpa.warnings.some((w) => w.id === 'wpa-non-ascii')).toBe(true)

      // 64桁16進数キーは規格上許容されること
      const rawHex64 = 'a1b2c3d4'.repeat(8)
      const okHex = buildWifiQrPayload({
        ssid: 'CorpWiFi',
        password: rawHex64,
        authType: 'WPA',
        hidden: false,
      })
      expect(
        okHex.warnings.some((w) => w.id === 'wpa-length-invalid')
      ).toBe(false)
    })

    it('rejects empty SSID or missing WPA password gracefully', () => {
      expect(
        buildWifiQrPayload({
          ssid: '',
          password: 'ValidPassword12345',
          authType: 'WPA',
          hidden: false,
        }).errorCode
      ).toBe('WIFI_SSID_REQUIRED')

      expect(
        buildWifiQrPayload({
          ssid: 'ValidSsid',
          password: '',
          authType: 'WPA',
          hidden: false,
        }).errorCode
      ).toBe('WIFI_PASSWORD_REQUIRED')
    })
  })

  describe('QR generation, UTF-8 multibyte safety, capacity guard, and clean SVG', () => {
    it('encodes Japanese UTF-8, surrogate pairs, percent-encoded URLs, and lone surrogates without throwing', () => {
      const jpText =
        '株式会社サンプル会議室 / 𠮷野家テスト / https://temotobox.com/?q=%E6%A4%9C%E8%A8%BC%20OK'
      const res = generateQrCode(jpText, { ecc: 'M', quietZone: 4 })
      expect(res.ok).toBe(true)
      if (res.ok) {
        expect(res.version).toBeGreaterThanOrEqual(4)
        expect(res.moduleCount).toBe(res.version * 4 + 17)
        expect(res.viewBoxSize).toBe(res.moduleCount + 8)
        expect(res.pathData.startsWith('M')).toBe(true)
      }

      // 孤立サロゲートを含んでも URIError でクラッシュしないこと
      const loneSurrogate = 'broken-\uD800-text'
      const loneRes = generateQrCode(loneSurrogate, { ecc: 'L' })
      expect(loneRes.ok).toBe(true)
    })

    it('blocks dangerous URI schemes (javascript:, data:, vbscript:, file:) and warns on embedded credentials', () => {
      for (const bad of [
        'javascript:alert(1)',
        '  JaVaScRiPt:fetch("https://evil.example")',
        '\u200Bdata:text/html,<script>alert(1)</script>',
        'vbscript:msgbox(1)',
        'file:///etc/passwd',
      ]) {
        const check = inspectUrlOrTextPayload(bad)
        expect(check.blocked).toBe(true)
        const qr = generateQrCode(bad)
        expect(qr.ok).toBe(false)
        if (!qr.ok) {
          expect(qr.errorCode).toBe('BLOCKED_SCHEME')
        }
      }

      const basicAuthUrl = 'https://admin:superSecret@staging.example.com/app'
      const authQr = generateQrCode(basicAuthUrl)
      expect(authQr.ok).toBe(true)
      expect(authQr.warnings.some((w) => w.id === 'url-basic-auth')).toBe(true)
    })

    it('returns CAPACITY_EXCEEDED gracefully without crashing when payload exceeds Version 40 limit', () => {
      const hugeText = 'あ'.repeat(500) // 1,500 UTF-8 bytes > H max (1,273 bytes)
      const resH = generateQrCode(hugeText, { ecc: 'H' })
      expect(resH.ok).toBe(false)
      if (!resH.ok) {
        expect(resH.errorCode).toBe('CAPACITY_EXCEEDED')
        expect(resH.maxCapacityBytes).toBe(QR_MAX_BYTE_CAPACITY.H)
      }

      // L (max 2,953 bytes) なら同じ 1,500 bytes でも正常生成できること
      const resL = generateQrCode(hugeText, { ecc: 'L' })
      expect(resL.ok).toBe(true)
    })

    it('generates standalone SVG with pure white rect + single path and never embeds raw secret text', () => {
      const secretWifi: typeof SAMPLE_WIFI_CONFIG = {
        ssid: 'TopSecret_BoardRoom',
        password: 'UltraSecretKey_998877!',
        authType: 'WPA',
        hidden: true,
      }
      const qr = generateWifiQrCode(secretWifi, { ecc: 'Q', quietZone: 4 })
      expect(qr.ok).toBe(true)
      if (qr.ok) {
        const svg = buildStandaloneQrSvg(qr.matrix, 4, 10)
        expect(svg).toContain('<rect width=')
        expect(svg).toContain('fill="#ffffff"')
        expect(svg).toContain('<path d="M')
        expect(svg).toContain('fill="#000000"')
        // SVG ソース中に元のSSIDやパスワード文字列が平文残存しないこと
        expect(svg).not.toContain('TopSecret_BoardRoom')
        expect(svg).not.toContain('UltraSecretKey_998877!')
      }
      expect(escapeXml('<tag attr="a&b">\'x\'</tag>')).toBe(
        '&lt;tag attr=&quot;a&amp;b&quot;&gt;&#39;x&#39;&lt;/tag&gt;'
      )
    })
  })

  describe('CSPRNG password / passphrase generator & rejection sampling', () => {
    it('eliminates modulo bias via rejection sampling when values >= limit occur', () => {
      // max = 3 のとき limit = floor(2^32 / 3) * 3 = 4294967295 (0xffffffff)
      // 0xffffffff は棄却され、次の 5 % 3 = 2 が返ることを決定論的に検証
      const sequence = [0xffffffff, 0xffffffff, 5]
      let cursor = 0
      const mockRng = (buf: Uint32Array) => {
        buf[0] = sequence[cursor++] ?? 0
        return buf
      }
      const val = randomIntUnbiased(3, mockRng)
      expect(val).toBe(2)
      expect(cursor).toBe(3)
    })

    it('guarantees character classes, respects ambiguous char exclusion, and keeps wordlist clean', () => {
      expect(PASSPHRASE_WORDLIST.length).toBe(512)
      const uniqueWords = new Set(PASSPHRASE_WORDLIST)
      expect(uniqueWords.size).toBe(512)

      // 512語すべてが単体で脆弱辞書語にヒットしないこと
      for (const word of PASSPHRASE_WORDLIST) {
        expect(word).toMatch(/^[a-z]{3,10}$/)
        const report = analyzePasswordStrength(`${word}-beacon-cedar-delta-ember-42`)
        expect(
          report.findings.some((f) => f.code === 'dictionary-word'),
          `Word "${word}" unexpectedly triggered dictionary-word penalty`
        ).toBe(false)
      }

      for (let i = 0; i < 30; i++) {
        const pw = generateSecurePassword({
          mode: 'random',
          length: 20,
          includeUppercase: true,
          includeLowercase: true,
          includeDigits: true,
          includeSymbols: true,
          excludeAmbiguous: true,
        })
        expect(pw).toHaveLength(20)
        expect(pw).toMatch(/[A-Z]/)
        expect(pw).toMatch(/[a-z]/)
        expect(pw).toMatch(/[2-9]/)
        expect(pw).toMatch(/[!@#$%^&*_\-+=?]/)
        expect(pw).not.toMatch(/[0Oo1lI|]/)
      }

      const grouped = generateSecurePassword({
        mode: 'grouped',
        groupCount: 4,
        groupSize: 4,
      })
      expect(grouped).toMatch(/^[A-HJ-NP-Za-km-z2-9]{4}(?:-[A-HJ-NP-Za-km-z2-9]{4}){3}$/)

      const batch = generatePasswordBatch(5, { mode: 'passphrase', wordCount: 5 })
      expect(batch).toHaveLength(5)
      expect(new Set(batch).size).toBe(5)
    })
  })

  describe('Offline password strength & NIST SP 800-63B-4 analyzer', () => {
    it('heavily penalizes Leet dictionary + year passwords like P@ssw0rd2026! despite 4 character classes', () => {
      const report = analyzePasswordStrength(SAMPLE_WEAK_PASSWORD)
      expect(report.rawEntropyBits).toBeGreaterThan(75) // 単純計算だと高ビットに見える
      expect(report.effectiveEntropyBits).toBeLessThan(38) // 実質エントロピーは大幅減点
      expect(report.level).toBeLessThanOrEqual(1)
      expect(report.findings.some((f) => f.code === 'dictionary-word')).toBe(true)
      expect(report.findings.some((f) => f.code === 'year-pattern')).toBe(true)
    })

    it('detects context token reuse (e.g., Wi-Fi SSID inside password), keyboard walks, sequences, and repeats', () => {
      const ssidReuse = analyzePasswordStrength('TemotoGuest9988!', [
        'TemotoGuest_5G',
      ])
      expect(ssidReuse.findings.some((f) => f.code === 'context-match')).toBe(
        true
      )
      expect(ssidReuse.nistStatus).toBe('mfa-acceptable')

      const walkSeq = analyzePasswordStrength('qwerty1234aaaa')
      expect(walkSeq.findings.some((f) => f.code === 'keyboard-walk')).toBe(true)
      expect(walkSeq.findings.some((f) => f.code === 'sequential-chars')).toBe(
        true
      )
      expect(walkSeq.findings.some((f) => f.code === 'repeated-pattern')).toBe(
        true
      )
    })

    it('rates CSPRNG random, grouped keys, and 5-word passphrases as strong and NIST single-factor ready', () => {
      const strongRandom = generateSecurePassword({ mode: 'random', length: 18 })
      const repRandom = analyzePasswordStrength(strongRandom)
      expect(repRandom.level).toBeGreaterThanOrEqual(3)
      expect(repRandom.nistStatus).toBe('single-factor-ready')

      for (let i = 0; i < 30; i++) {
        const strongGrouped = generateSecurePassword({
          mode: 'grouped',
          groupCount: 4,
          groupSize: 4,
        })
        expect(strongGrouped).toMatch(/[A-Z]/)
        expect(strongGrouped).toMatch(/[a-z]/)
        expect(strongGrouped).toMatch(/[2-9]/)
        const repGrouped = analyzePasswordStrength(strongGrouped)
        expect(repGrouped.effectiveEntropyBits).toBeGreaterThan(80)
        expect(repGrouped.level).toBe(4)
        expect(repGrouped.nistStatus).toBe('single-factor-ready')
      }

      // 語中に大文字が混在するランダム英字グループキーを単語パスフレーズと誤認しないこと
      const mixedCaseGrouped = analyzePasswordStrength('xYzK-QpMn-VwRt-HbLc')
      expect(mixedCaseGrouped.effectiveEntropyBits).toBeGreaterThan(80)
      expect(mixedCaseGrouped.level).toBe(4)
      expect(mixedCaseGrouped.nistStatus).toBe('single-factor-ready')

      const strongPhrase = generateSecurePassword({
        mode: 'passphrase',
        wordCount: 5,
        appendDigits: true,
      })
      const repPhrase = analyzePasswordStrength(strongPhrase)
      expect(repPhrase.level).toBeGreaterThanOrEqual(3)
      expect(repPhrase.nistStatus).toBe('single-factor-ready')

      // 7文字以下は NIST 不適格
      const shortRep = analyzePasswordStrength('xK9#mP2')
      expect(shortRep.nistStatus).toBe('ineligible')
      expect(shortRep.level).toBe(0)
    })

    it('formats Wi-Fi share text cleanly', () => {
      const text = formatWifiShareText({
        ssid: 'Office_5G',
        password: 'SecretPassword12345',
        authType: 'WPA',
        hidden: true,
      })
      expect(text).toContain('Office_5G')
      expect(text).toContain('SecretPassword12345')
      expect(text).toContain('WPA2 / WPA3')
      expect(text).toContain('ステルスSSID')
    })
  })
})
