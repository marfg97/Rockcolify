import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { createClient as createUserClient } from '@/lib/superbase/server'

export async function POST(request: Request) {
  const body = await request.json().catch(() => null) as { name?: string; displayName?: string } | null
  const name = body?.name?.trim()
  const displayName = body?.displayName?.trim()

  if (!name || !displayName) {
    return NextResponse.json({ error: 'Room name and host name are required.' }, { status: 400 })
  }

  const supabase = await createUserClient()
  const { data: userData, error: userError } = await supabase.auth.getUser()
  const user = userData.user

  if (userError || !user || user.is_anonymous) {
    return NextResponse.json({ error: 'Sign in with Spotify before creating a room.' }, { status: 401 })
  }

  const { data, error } = await supabase.rpc('create_room', {
    p_name: name,
    p_display_name: displayName,
  })

  if (error) {
    console.error('create_room RPC failed', error)
    return NextResponse.json({ error: error.message }, { status: 400 })
  }

  const result = Array.isArray(data) ? data[0] : data
  if (!result?.room_id || !result?.invite_token) {
    return NextResponse.json({ error: 'Room setup is incomplete.' }, { status: 500 })
  }

  const serviceRoleKey = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY
  const supabaseUrl = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL

  if (!serviceRoleKey || !supabaseUrl) {
    return NextResponse.json({ error: 'Server credentials are missing.' }, { status: 500 })
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: sessionData } = await supabase.auth.getSession()
  const session = sessionData.session

  const spotifyIdentity = user.identities?.find((identity) => identity.provider === 'spotify')
  const providerId =
    (typeof user.user_metadata?.provider_id === 'string' && user.user_metadata.provider_id) ||
    spotifyIdentity?.identity_id ||
    user.id

  const { data: host, error: hostError } = await admin
    .from('hosts')
    .upsert({
      user_id: user.id,
      spotify_user_id: providerId,
      access_token: session?.provider_token ?? '',
      refresh_token: session?.provider_refresh_token ?? '',
      token_expires_at: session?.expires_at
        ? new Date(session.expires_at * 1000).toISOString()
        : new Date(Date.now() + 3600_000).toISOString(),
      updated_at: new Date().toISOString(),
    }, { onConflict: 'spotify_user_id' })
    .select('id')
    .single()

  if (hostError) {
    console.error('Could not save Spotify host:', hostError)
    return NextResponse.json({ error: `The room was created but the host could not be saved: ${hostError.message}` }, { status: 500 })
  }

  const code = crypto.randomUUID().replaceAll('-', '').slice(0, 8).toUpperCase()
  const { error: roomError } = await admin
    .from('rooms')
    .update({ host_id: host.id, code, is_active: true })
    .eq('id', result.room_id)

  if (roomError) {
    console.error('Could not link room to host:', roomError)
    return NextResponse.json({ error: `The room was created but could not be linked to the host: ${roomError.message}` }, { status: 500 })
  }

  return NextResponse.json({ roomId: result.room_id, inviteToken: result.invite_token })
}
