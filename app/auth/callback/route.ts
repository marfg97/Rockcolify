import { NextResponse } from 'next/server'
import { createClient as createAdminClient } from '@supabase/supabase-js'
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

  const { data: { session } } = await supabase.auth.getSession()
  const spotifyIdentity = session?.user.identities?.find((identity) => identity.provider === 'spotify')
  if (session?.provider_token && spotifyIdentity?.identity_id) {
    const supabaseUrl = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL
    const serviceRoleKey = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY
    if (supabaseUrl && serviceRoleKey) {
      const admin = createAdminClient(supabaseUrl, serviceRoleKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      })
      const now = new Date()
      const { error: saveError } = await admin.from('hosts').upsert({
        user_id: session.user.id,
        spotify_user_id: spotifyIdentity.identity_id,
        access_token: session.provider_token,
        refresh_token: session.provider_refresh_token ?? '',
        token_expires_at: new Date(now.getTime() + 3500_000).toISOString(),
        updated_at: now.toISOString(),
      }, { onConflict: 'user_id' })
      if (saveError) console.error('Could not save the linked Spotify account:', saveError.message)
    }
  }

  return NextResponse.redirect(new URL(next, origin))
}
