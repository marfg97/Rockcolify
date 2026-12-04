import { NextResponse } from 'next/server'
import { createClient } from '@/lib/superbase/server'

function getSafeNextPath(value: string | null, origin: string) {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.includes('\\')) {
    return '/'
  }

  try {
    const destination = new URL(value, origin)
    return destination.origin === origin
      ? `${destination.pathname}${destination.search}${destination.hash}`
      : '/'
  } catch {
    return '/'
  }
}

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url)
  const code = searchParams.get('code')
  const next = getSafeNextPath(searchParams.get('next'), origin)

  if (!code) {
    return NextResponse.redirect(new URL('/login?error=callback', origin))
  }

  const supabase = await createClient()
  const { error } = await supabase.auth.exchangeCodeForSession(code)

  if (error) {
    return NextResponse.redirect(new URL('/login?error=callback', origin))
  }

  return NextResponse.redirect(new URL(next, origin))
}
