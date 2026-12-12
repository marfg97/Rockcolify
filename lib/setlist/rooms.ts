import { createClient } from '@/lib/superbase/client'

export type RoomStatus = 'active' | 'closed'
export type RoomRole = 'owner' | 'participant'

type DatabaseRoomRole = 'OWNER' | 'MEMBER'

export function normalizeRoomRole(role: DatabaseRoomRole | string | null | undefined): RoomRole | null {
  if (role === 'OWNER') return 'owner'
  if (role === 'MEMBER') return 'participant'
  return null
}

export type RoomRecord = {
  id: string
  name: string
  invite_token: string
  code?: string | null
  owner_id: string
  status: RoomStatus
  created_at: string
  closed_at: string | null
}

export type RoomMember = {
  room_id: string
  user_id: string
  display_name: string
  role: RoomRole
  joined_at: string
}

function friendlyRoomError(message: string) {
  if (message.includes('ROOM_NOT_FOUND')) return new Error('That invite link is not valid.')
  if (message.includes('ROOM_CLOSED')) return new Error('This room has already been closed.')
  if (message.includes('OWNER_ACCOUNT_REQUIRED')) return new Error('Sign in with email before creating a room.')
  if (message.includes('OWNER_MUST_CLOSE_ROOM')) return new Error('Room owners close the room instead of leaving it.')
  if (message.includes('OWNER_REQUIRED')) return new Error('Only the room owner can close this room.')
  if (message.toLowerCase().includes('anonymous')) {
    return new Error('Guest access is unavailable right now. Please ask the host to try again later.')
  }
  return new Error('We could not complete that action. Please try again.')
}

function throwRoomError(message: string): never {
  throw friendlyRoomError(message)
}

export async function createRoom(name: string, displayName: string) {
  const response = await fetch('/api/rooms/create', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: name.trim(), displayName: displayName.trim() }),
  })

  const result = await response.json().catch(() => null) as
    | { roomId?: string; inviteToken?: string; error?: string }
    | null

  if (!response.ok) {
    throw new Error(result?.error || 'We could not create the room. Please try again.')
  }

  if (!result?.roomId || !result?.inviteToken) {
    throw new Error('Room setup is incomplete. Please try again.')
  }

  return { roomId: result.roomId, inviteToken: result.inviteToken }
}

const INVITE_TOKEN_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isValidInviteToken(token: string) {
  return INVITE_TOKEN_PATTERN.test(token)
}

export async function joinRoomByInvite(inviteToken: string, displayName: string) {
  if (!isValidInviteToken(inviteToken)) {
    throw new Error('That invite link is not valid.')
  }

  const supabase = createClient()
  const { data: userData, error: userError } = await supabase.auth.getUser()
  if (userError) {
    throw new Error('We could not verify your session. Please refresh and try again.')
  }

  let userId: string | undefined = userData.user?.id
  if (!userId) {
    const { data, error } = await supabase.auth.signInAnonymously({
      options: { data: { display_name: displayName.trim() } },
    })
    if (error) {
      console.error('Anonymous sign-in failed', error)
      throw new Error(error.message || 'Guest access is unavailable. Enable Anonymous Sign-In in Supabase Auth.')
    }
    userId = data.user?.id
  }

  if (!userId) throw new Error('Guest access could not be started. Please try again.')

  const { data, error } = await supabase.rpc('join_room_by_invite', {
    p_invite_token: inviteToken,
    p_display_name: displayName.trim(),
  })
  if (error) {
    const rpcError = error as typeof error & { message?: string; code?: string; details?: string; hint?: string }
    const diagnostic = JSON.stringify({
      message: rpcError.message,
      code: rpcError.code,
      details: rpcError.details,
      hint: rpcError.hint,
    })

    console.error(`join_room_by_invite RPC failed ${diagnostic}`)

    const readableMessage = rpcError.message
      || (rpcError.code ? `Room RPC error (${rpcError.code})` : 'We could not join that room.')
    throw new Error(readableMessage)
  }

  const result = Array.isArray(data) ? data[0] : data
  if (!result?.room_id) throw new Error('The room could not be opened. Please try again.')
  const role = normalizeRoomRole(result.member_role)
  if (!role) throw new Error('The room returned an invalid membership role. Please try again.')

  return {
    roomId: result.room_id as string,
    roomName: result.room_name as string,
    status: result.room_status as RoomStatus,
    role,
    userId,
  }
}

export async function loadRoomView(roomId: string) {
  const supabase = createClient()
  const [roomResult, membersResult] = await Promise.all([
    supabase
      .from('rooms')
      .select('id,name,invite_token,code,owner_id,status,created_at,closed_at')
      .eq('id', roomId)
      .maybeSingle(),
    supabase
      .from('room_members')
      .select('room_id,user_id,display_name,role,joined_at')
      .eq('room_id', roomId)
      .is('left_at', null)
      .order('joined_at', { ascending: true }),
  ])

  if (roomResult.error || membersResult.error || !roomResult.data) {
    throw new Error('We could not load this room. Please refresh and try again.')
  }

  return {
    room: roomResult.data as RoomRecord,
    members: (membersResult.data ?? []).flatMap((member) => {
      const role = normalizeRoomRole(member.role)
      return role ? [{ ...member, role } as RoomMember] : []
    }),
  }
}

export async function loadRoomMembers(roomId: string) {
  const supabase = createClient()
  const { data, error } = await supabase
    .from('room_members')
    .select('room_id,user_id,display_name,role,joined_at')
    .eq('room_id', roomId)
    .is('left_at', null)
    .order('joined_at', { ascending: true })

  if (error) throw new Error('The participant list could not be refreshed.')
  return (data ?? []).flatMap((member) => {
    const role = normalizeRoomRole(member.role)
    return role ? [{ ...member, role } as RoomMember] : []
  })
}

export async function closeRoom(roomId: string) {
  const { error } = await createClient().rpc('close_room', { p_room_id: roomId })
  if (error) throwRoomError(error.message)
}

export async function leaveRoom(roomId: string) {
  const { error } = await createClient().rpc('leave_room', { p_room_id: roomId })
  if (error) throwRoomError(error.message)
}
