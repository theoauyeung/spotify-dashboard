import { afterEach, describe, it, expect, vi } from 'vitest'
import { denyUnlessAdmin } from '@/app/auth'

const req = (secret?: string, url = 'http://x/api') => new Request(url, { headers: secret ? { 'x-admin-secret': secret } : {} })
afterEach(() => vi.unstubAllEnvs())

describe('denyUnlessAdmin', () => {
  it('lets only the right password through, and not from the URL', () => {
    vi.stubEnv('ADMIN_SECRET', 'right')
    expect(denyUnlessAdmin(req('right'))).toBeNull()
    expect(denyUnlessAdmin(req('wrong'))?.status).toBe(401)
    expect(denyUnlessAdmin(req())?.status).toBe(401)
    expect(denyUnlessAdmin(req(undefined, 'http://x/api?secret=right'))?.status).toBe(401)
  })
  it('denies everyone when no password is configured', () => {
    vi.stubEnv('ADMIN_SECRET', '')
    expect(denyUnlessAdmin(req(''))?.status).toBe(503)
  })
})
