import { SetlistHome } from '@/components/setlist-home'
import { createClient } from '@/lib/superbase/server'
import type { RoomRole, RoomStatus } from '@/lib/setlist/rooms'

type RoomRow = {
  id: string
  name: string
  invite_token: string
  status: RoomStatus
  created_at: string
}

export default async function Page() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  const isSignedIn = Boolean(user && !user.is_anonymous)
  const displayName = user
    ? (typeof user.user_metadata?.display_name === 'string' && user.user_metadata.display_name.trim())
      || user.email?.split('@')[0]
      || 'Listener'
    : 'Listener'

  let rooms: Array<RoomRow & { role: RoomRole }> = []
  let roomLoadFailed = false

  if (isSignedIn && user) {
    const [roomsResult, membershipsResult] = await Promise.all([
      supabase
        .from('rooms')
        .select('id,name,invite_token,status,created_at')
        .order('created_at', { ascending: false }),
      supabase
        .from('room_members')
        .select('room_id,role')
        .eq('user_id', user.id),
    ])

    if (roomsResult.error || membershipsResult.error) {
      roomLoadFailed = true
    } else {
      const roles = new Map<string, RoomRole>(
        (membershipsResult.data ?? []).map((membership) => [membership.room_id, membership.role as RoomRole]),
      )
      rooms = ((roomsResult.data ?? []) as RoomRow[])
        .map((room) => ({ ...room, role: roles.get(room.id) }))
        .filter((room): room is RoomRow & { role: RoomRole } => Boolean(room.role))
    }
  }

  return (
    <SetlistHome
      isSignedIn={isSignedIn}
      displayName={displayName.slice(0, 40)}
      rooms={rooms}
      roomLoadFailed={roomLoadFailed}
    />
  )
}