import type { Metadata } from 'next'
import { SetlistRoom } from '@/components/setlist-room'
import { createClient } from '@/lib/superbase/server'

export const metadata: Metadata = {
  title: 'Join a room — SETLIST',
  description: 'Join a shared listening room on SETLIST.',
}

type InvitePageProps = {
  params: Promise<{ inviteToken: string }>
}

export default async function InvitePage({ params }: InvitePageProps) {
  const { inviteToken } = await params
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  const metadataName = typeof user?.user_metadata?.display_name === 'string'
    ? user.user_metadata.display_name.trim()
    : ''
  const emailName = user?.email?.split('@')[0]?.trim() ?? ''
  const initialDisplayName = (metadataName || emailName || '').slice(0, 40)

  return <SetlistRoom key={inviteToken} inviteToken={inviteToken} initialDisplayName={initialDisplayName} />
}