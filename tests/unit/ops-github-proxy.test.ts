import { describe, expect, it } from 'vitest'
import { proxyReexecEnv } from '../../scripts/ops_github.mjs'

describe('proxyReexecEnv (L-28)', () => {
  it('returns null when no proxy is configured', () => {
    expect(proxyReexecEnv({ PATH: '/usr/bin' })).toBeNull()
  })

  it('enables NODE_USE_ENV_PROXY when HTTPS_PROXY is set', () => {
    const env = proxyReexecEnv({ HTTPS_PROXY: 'http://proxy:8080', FOO: 'bar' })
    expect(env).toMatchObject({ NODE_USE_ENV_PROXY: '1', FOO: 'bar' })
  })

  it('accepts lowercase https_proxy', () => {
    expect(proxyReexecEnv({ https_proxy: 'http://proxy:8080' })?.NODE_USE_ENV_PROXY).toBe('1')
  })

  it('does not re-exec again once NODE_USE_ENV_PROXY is set (no infinite loop)', () => {
    expect(
      proxyReexecEnv({ HTTPS_PROXY: 'http://proxy:8080', NODE_USE_ENV_PROXY: '1' })
    ).toBeNull()
  })
})
