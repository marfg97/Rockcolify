import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'

export async function POST(request: Request) {
  const body = await request.json().catch(() => null) as { code?: string } | null
  const code = body?.code?.trim().toUpperCase()

  if (!code) {
    return NextResponse.json({ error: 'Enter a party code.' }, { status: 400 })
  }

  const supabaseUrl = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceRoleKey = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY

  if (!supabaseUrl || !serviceRoleKey) {
    return NextResponse.json({ error: 'Server credentials are missing.' }, { status: 500 })
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  const { data, error } = await admin
    .from('rooms')
    .select('invite_token,status')
    .eq('code', code)
    .maybeSingle()

  if (error) {
    return NextResponse.json({ error: 'We could not validate the party code.' }, { status: 500 })
  }

  if (!data || data.status !== 'active') {
    return NextResponse.json({ error: 'That party code is not valid or the party is closed.' }, { status: 404 })
  }

  return NextResponse.json({ inviteToken: data.invite_token })
}
