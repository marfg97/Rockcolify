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
    return NextResponse.json({ error: 'Sign in before creating a room.' }, { status: 401 })
  }

  const serviceRoleKey = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY
  const supabaseUrl = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL
  if (!serviceRoleKey || !supabaseUrl) {
    return NextResponse.json({ error: 'Server credentials are missing.' }, { status: 500 })
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { count, error: countError } = await admin
    .from('rooms')
    .select('id', { count: 'exact', head: true })
    .eq('owner_user_id', user.id)
    .eq('status', 'active')

  if (countError) {
    return NextResponse.json({ error: 'We could not verify room limits.' }, { status: 500 })
  }
  if ((count ?? 0) >= 3) {
    return NextResponse.json({ error: 'You can have up to 3 active rooms. Close one before creating another.' }, { status: 409 })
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

  const code = crypto.randomUUID().replaceAll('-', '').slice(0, 8).toUpperCase()
  const { data: host } = await admin.from('hosts').select('id').eq('user_id', user.id).maybeSingle()
  const { error: roomError } = await admin
    .from('rooms')
    .update({ code, is_active: true, ...(host?.id ? { host_id: host.id } : {}) })
    .eq('id', result.room_id)

  if (roomError) {
    console.error('Could not finish room setup:', roomError)
    return NextResponse.json({ error: 'The room was created but could not be fully set up.' }, { status: 500 })
  }

  return NextResponse.json({ roomId: result.room_id, inviteToken: result.invite_token })
}
