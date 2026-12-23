import { NextResponse } from 'next/server'
import { createClient as createUserClient } from '@/lib/superbase/server'
import { createAdminClient } from '@/lib/spotify/host'

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

async function getMemberContext(roomId: string) {
  if (!UUID_PATTERN.test(roomId)) return { response: NextResponse.json({ error: 'Invalid room.' }, { status: 400 }) }
  const userClient = await createUserClient()
  const { data: { user }, error } = await userClient.auth.getUser()
  if (error || !user) return { response: NextResponse.json({ error: 'Join the room before using its queue.' }, { status: 401 }) }

  const admin = createAdminClient()
  const [{ data: room }, { data: member }] = await Promise.all([
    admin.from('rooms').select('id,status').eq('id', roomId).maybeSingle(),
    admin.from('room_members').select('user_id').eq('room_id', roomId).eq('user_id', user.id).is('left_at', null).maybeSingle(),
  ])
  if (!room || room.status !== 'active') return { response: NextResponse.json({ error: 'This room is closed.' }, { status: 409 }) }
  if (!member) return { response: NextResponse.json({ error: 'Join the room before using its queue.' }, { status: 403 }) }

  return { admin, user }
}

export async function GET(_request: Request, { params }: { params: Promise<{ roomId: string }> }) {
  const { roomId } = await params
  const context = await getMemberContext(roomId)
  if ('response' in context) return context.response

  const { data, error } = await context.admin
    .from('room_queue')
    .select('id,room_id,user_id,spotify_track_id,spotify_uri,track_name,artist_names,album_name,image_url,created_at')
    .eq('room_id', roomId)
    .order('created_at', { ascending: true })

  if (error) return NextResponse.json({ error: 'Room queue could not be loaded.' }, { status: 500 })
  return NextResponse.json({ queue: data ?? [] })
}

export async function POST(request: Request, { params }: { params: Promise<{ roomId: string }> }) {
  const { roomId } = await params
  const context = await getMemberContext(roomId)
  if ('response' in context) return context.response

  const body = await request.json().catch(() => null) as {
    id?: string
    uri?: string
    name?: string
    artists?: string[]
    album?: string
    imageUrl?: string
  } | null

  if (!body?.id || !body?.uri || !body?.name || !/^spotify:track:[A-Za-z0-9]+$/.test(body.uri)) {
    return NextResponse.json({ error: 'Choose a valid Spotify track.' }, { status: 400 })
  }

  const { data, error } = await context.admin
    .from('room_queue')
    .insert({
      room_id: roomId,
      user_id: context.user.id,
      spotify_track_id: body.id,
      spotify_uri: body.uri,
      track_name: body.name,
      artist_names: (body.artists ?? []).slice(0, 20),
      album_name: body.album?.slice(0, 100) ?? null,
      image_url: body.imageUrl?.slice(0, 500) ?? null,
    })
    .select('id,room_id,user_id,spotify_track_id,spotify_uri,track_name,artist_names,album_name,image_url,created_at')
    .single()

  if (error) return NextResponse.json({ error: 'Song could not be added to the room queue.' }, { status: 500 })
  return NextResponse.json({ item: data })
}
