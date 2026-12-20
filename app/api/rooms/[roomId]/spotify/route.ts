import { NextResponse } from 'next/server'
import { createClient as createUserClient } from '@/lib/superbase/server'
import { createAdminClient, getSpotifyAccessToken, spotifyRequest, type SpotifyHost } from '@/lib/spotify/host'

type RouteContext = { params: Promise<{ roomId: string }> }
type SpotifyTrack = {
  id: string
  uri: string
  name: string
  duration_ms: number
  album?: { name?: string; images?: Array<{ url: string }> }
  artists?: Array<{ name: string }>
  external_urls: { spotify: string }
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

async function getRoomContext(roomId: string) {
  if (!UUID_PATTERN.test(roomId)) return { response: NextResponse.json({ error: 'Invalid room.' }, { status: 400 }) }

  const userClient = await createUserClient()
  const { data: { user }, error: authError } = await userClient.auth.getUser()
  if (authError || !user) {
    return { response: NextResponse.json({ error: 'Join this room before using its Spotify controls.' }, { status: 401 }) }
  }

  let admin
  try {
    admin = createAdminClient()
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Server credentials are missing.'
    return { response: NextResponse.json({ error: message }, { status: 500 }) }
  }

  const [{ data: room }, { data: membership }] = await Promise.all([
    admin.from('rooms').select('id,owner_user_id,status').eq('id', roomId).maybeSingle(),
    admin.from('room_members').select('role').eq('room_id', roomId).eq('user_id', user.id).is('left_at', null).maybeSingle(),
  ])

  if (!room || !membership || (membership.role !== 'OWNER' && membership.role !== 'MEMBER')) {
    return { response: NextResponse.json({ error: 'Join this room before using its Spotify controls.' }, { status: 403 }) }
  }
  if (room.status !== 'active') {
    return { response: NextResponse.json({ error: 'This room is closed.' }, { status: 409 }) }
  }

  const { data: host } = await admin.from('hosts')
    .select('id,user_id,spotify_user_id,access_token,refresh_token,token_expires_at')
    .eq('user_id', room.owner_user_id)
    .maybeSingle()

  return {
    admin,
    host: host as SpotifyHost | null,
    isOwner: membership.role === 'OWNER' && room.owner_user_id === user.id,
  }
}

function spotifyError(error: unknown) {
  const message = error instanceof Error ? error.message : 'Spotify could not complete that request.'
  const status = message.includes('Reconnect Spotify') || message.includes('not configured') ? 409 : 502
  return NextResponse.json({ error: message }, { status })
}

export async function GET(request: Request, { params }: RouteContext) {
  const { roomId } = await params
  const context = await getRoomContext(roomId)
  if ('response' in context) return context.response

  const { searchParams } = new URL(request.url)
  const action = searchParams.get('action') ?? 'status'
  if (!context.host?.access_token) {
    return NextResponse.json({ connected: false, tracks: [] })
  }
  if (action === 'status') return NextResponse.json({ connected: true })

  try {
    const accessToken = await getSpotifyAccessToken(context.admin, context.host)
    if (action === 'search') {
      const query = searchParams.get('q')?.trim() ?? ''
      if (!query || query.length > 100) return NextResponse.json({ tracks: [] })
      const encodedQuery = new URLSearchParams({ q: query, type: 'track', limit: '8', market: 'from_token' })
      const result = await spotifyRequest<{ tracks: { items: SpotifyTrack[] } }>(accessToken, `/search?${encodedQuery}`)
      const tracks = result?.tracks.items.map((track) => ({
        id: track.id,
        uri: track.uri,
        name: track.name,
        durationMs: track.duration_ms,
        album: track.album?.name ?? '',
        imageUrl: track.album?.images?.at(-1)?.url ?? null,
        artists: track.artists?.map((artist) => artist.name) ?? [],
        url: track.external_urls.spotify,
      })) ?? []
      return NextResponse.json({ tracks })
    }
    if (action === 'state') {
      const [playback, devices] = await Promise.all([
        spotifyRequest<Record<string, unknown>>(accessToken, '/me/player'),
        spotifyRequest<{ devices: Array<{ id: string; name: string; type: string; is_active: boolean }> }>(accessToken, '/me/player/devices'),
      ])
      return NextResponse.json({ playback, devices: devices?.devices ?? [] })
    }
    if (action === 'queue') {
      const result = await spotifyRequest<{ queue: SpotifyTrack[] }>(accessToken, '/me/player/queue')
      const queue = result?.queue.map((track) => ({
        id: track.id,
        name: track.name,
        artists: track.artists?.map((artist) => artist.name) ?? [],
        imageUrl: track.album?.images?.at(-1)?.url ?? null,
      })) ?? []
      return NextResponse.json({ queue })
    }
    return NextResponse.json({ error: 'Unknown Spotify action.' }, { status: 400 })
  } catch (error) {
    return spotifyError(error)
  }
}

export async function POST(request: Request, { params }: RouteContext) {
  const { roomId } = await params
  const context = await getRoomContext(roomId)
  if ('response' in context) return context.response
  if (!context.host?.access_token) {
    return NextResponse.json({ error: 'The host must connect Spotify before this room can control music.' }, { status: 409 })
  }

  const body = await request.json().catch(() => null) as { action?: string; uri?: string; deviceId?: string } | null
  const action = body?.action
  const queueing = action === 'queue'
  if (!queueing && !context.isOwner) {
    return NextResponse.json({ error: 'Only the host can control playback.' }, { status: 403 })
  }
  if (action === 'transfer' && (!body?.deviceId || body.deviceId.length > 128)) {
    return NextResponse.json({ error: 'Choose a valid Spotify device.' }, { status: 400 })
  }
  if (queueing && (!body?.uri || !/^spotify:track:[A-Za-z0-9]+$/.test(body.uri))) {
    return NextResponse.json({ error: 'Choose a valid Spotify track.' }, { status: 400 })
  }

  try {
    const accessToken = await getSpotifyAccessToken(context.admin, context.host)
    let path: string
    let method: string
    let payload: object | undefined

    switch (action) {
      case 'queue':
        path = `/me/player/queue?${new URLSearchParams({ uri: body!.uri!, ...(body?.deviceId ? { device_id: body.deviceId } : {}) })}`
        method = 'POST'
        break
      case 'play':
        path = '/me/player/play'
        method = 'PUT'
        payload = body?.uri?.startsWith('spotify:') ? { uris: [body.uri] } : undefined
        break
      case 'transfer':
        path = '/me/player'
        method = 'PUT'
        payload = { device_ids: [body!.deviceId], play: true }
        break
      case 'pause': path = '/me/player/pause'; method = 'PUT'; break
      case 'next': path = '/me/player/next'; method = 'POST'; break
      case 'previous': path = '/me/player/previous'; method = 'POST'; break
      default: return NextResponse.json({ error: 'Unknown Spotify action.' }, { status: 400 })
    }

    await spotifyRequest(accessToken, path, {
      method,
      ...(payload ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) } : {}),
    })
    return NextResponse.json({ success: true })
  } catch (error) {
    return spotifyError(error)
  }
}