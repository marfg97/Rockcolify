import { notFound, redirect } from 'next/navigation'
import { createClient } from '@/lib/superbase/server'

type HostPageProps = {
  params: Promise<{ roomId: string }>
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export default async function HostPage({ params }: HostPageProps) {
  const { roomId } = await params
  if (!UUID_PATTERN.test(roomId)) notFound()

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user || user.is_anonymous) {
    redirect(`/login?next=${encodeURIComponent(`/host/${roomId}`)}`)
  }

  const { data: room } = await supabase
    .from('rooms')
    .select('id,invite_token')
    .eq('id', roomId)
    .maybeSingle()

  if (!room) notFound()

  const { data: membership } = await supabase
    .from('room_members')
    .select('role')
    .eq('room_id', room.id)
    .eq('user_id', user.id)
    .maybeSingle()

  if (membership?.role !== 'owner') notFound()

  redirect(`/room/${room.invite_token}`)
   }