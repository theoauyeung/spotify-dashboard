import { createHash, timingSafeEqual } from 'crypto'
import { NextResponse } from 'next/server'

const digest = (s: string) => createHash('sha256').update(s).digest()

/**
 * Guard for routes that change data. Returns the response to send when the
 * request may not proceed, or null when it may. Header only: a password in the
 * URL ends up in logs and browser history.
 */
export function denyUnlessAdmin(req: Request): NextResponse | null {
  const secret = process.env.ADMIN_SECRET
  if (!secret) return NextResponse.json({ error: 'ADMIN_SECRET not configured' }, { status: 503 })
  const given = req.headers.get('x-admin-secret')
  if (!given || !timingSafeEqual(digest(given), digest(secret))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  return null
}
