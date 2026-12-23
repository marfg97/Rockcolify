'use client'

import { useEffect, useMemo, useState, type FormEvent, type KeyboardEvent } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft, ArrowRight, Check, Copy, DoorOpen, LoaderCircle, Music2, Users, Waves } from 'lucide-react'
import { createClient } from '@/lib/superbase/client'
import {
  closeRoom,
  isValidInviteToken,
  joinRoomByInvite,
  leaveRoom,
  loadRoomMembers,
  loadRoomView,
  normalizeRoomRole,
  type RoomMember,
  type RoomRecord,
  type RoomStatus,
} from '@/lib/setlist/rooms'
import QRCode from 'qrcode'
import { Button } from '@/components/ui/button'
import { RoomSpotify } from '@/components/room-spotify'

type SetlistRoomProps = {
  inviteToken: string
  initialDisplayName: string
}

type InviteResult = {
  roomId: string
  roomName: string
  status: RoomStatus
  role: 'owner' | 'participant'
  userId: string
}

export function SetlistRoom({ inviteToken, initialDisplayName }: SetlistRoomProps) {
  const router = useRouter()
  const [displayName, setDisplayName] = useState(() => {
    if (typeof window === 'undefined') return initialDisplayName
    return window.localStorage.getItem('setlist-display-name')?.trim().slice(0, 40) || initialDisplayName
  })
  const [room, setRoom] = useState<RoomRecord | null>(null)
  const [members, setMembers] = useState<RoomMember[]>([])
  const [userId, setUserId] = useState('')
  const [role, setRole] = useState<'owner' | 'participant' | null>(null)
  const [isJoining, setIsJoining] = useState(false)
  const [isClosing, setIsClosing] = useState(false)
  const [isLeaving, setIsLeaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [onlineIds, setOnlineIds] = useState<Set<string>>(new Set())
  const [copied, setCopied] = useState(false)
  const [qrDataUrl, setQrDataUrl] = useState('')

  function guardComposition(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter' && (event.nativeEvent.isComposing || event.keyCode === 229)) {
      event.preventDefault()
    }
  }

  async function handleJoin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (isJoining) return
    setError('')
    setNotice('')
    setIsJoining(true)

    try {
      window.localStorage.setItem('setlist-display-name', displayName.trim())
      const result: InviteResult = await joinRoomByInvite(inviteToken, displayName)
      const view = await loadRoomView(result.roomId)
      setRoom(view.room)
      setMembers(view.members)
      setRole(result.role)
      setUserId(result.userId)
    } catch (joinError) {
      setError(joinError instanceof Error ? joinError.message : 'We could not join that room.')
    } finally {
      setIsJoining(false)
    }
  }

  useEffect(() => {
    if (typeof window === 'undefined' || new URLSearchParams(window.location.search).get('spotify') !== 'connected') return

    let active = true
    setIsJoining(true)
    void joinRoomByInvite(inviteToken, initialDisplayName || 'Host')
      .then(async (result) => {
        const view = await loadRoomView(result.roomId)
        if (!active) return
        setRoom(view.room)
        setMembers(view.members)
        setRole(result.role)
        setUserId(result.userId)
        window.history.replaceState({}, '', window.location.pathname)
      })
      .catch((joinError) => {
        if (active) setError(joinError instanceof Error ? joinError.message : 'We could not reopen your room.')
      })
      .finally(() => {
        if (active) setIsJoining(false)
      })

    return () => { active = false }
  }, [inviteToken, initialDisplayName])

  useEffect(() => {
    if (room || !displayName.trim() || !tokenIsValid) return

    let active = true
    setIsJoining(true)
    void joinRoomByInvite(inviteToken, displayName)
      .then(async (result) => {
        const view = await loadRoomView(result.roomId)
        if (!active) return
        setRoom(view.room)
        setMembers(view.members)
        setRole(result.role)
        setUserId(result.userId)
      })
      .catch((joinError) => {
        if (active) setError(joinError instanceof Error ? joinError.message : 'We could not join that room.')
      })
      .finally(() => {
        if (active) setIsJoining(false)
      })

    return () => { active = false }
  }, [])

  useEffect(() => {
    if (!room) return
    const inviteUrl = `${window.location.origin}/room/${room.invite_token}`
    void QRCode.toDataURL(inviteUrl, {
      width: 320,
      margin: 2,
      color: { dark: '#11120f', light: '#f5f5ef' },
    }).then(setQrDataUrl).catch(() => setQrDataUrl(''))
  }, [room?.id, room?.invite_token])

  useEffect(() => {
    if (!room || !userId) return

    let active = true
    const supabase = createClient()
    const presenceChannel = supabase.channel(room.id, {
      config: { private: true, presence: { key: userId } },
    })

    presenceChannel
      .on('presence', { event: 'sync' }, () => {
        if (!active) return
        setOnlineIds(new Set(Object.keys(presenceChannel.presenceState())))
      })
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          const name = members.find((member) => member.user_id === userId)?.display_name ?? displayName
          await presenceChannel.track({ display_name: name })
          setNotice('')
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          setNotice('Live presence is reconnecting. Room actions are still available.')
        }
      })

    const roomEvents = supabase
      .channel(`setlist-room-events:${room.id}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'room_members', filter: `room_id=eq.${room.id}` },
        (payload) => {
          const rawMember = payload.new as RoomMember & { left_at?: string | null }
          const role = normalizeRoomRole(rawMember.role)
          if (!role || rawMember.left_at) return
          const member = { ...rawMember, role }
          setMembers((current) => current.some((item) => item.user_id === member.user_id)
            ? current
            : [...current, member].sort((a, b) => a.joined_at.localeCompare(b.joined_at)))
        },
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'rooms', filter: `id=eq.${room.id}` },
        (payload) => {
          const updated = payload.new as Partial<RoomRecord>
          if (updated.status === 'active' || updated.status === 'closed') {
            setRoom((current) => current ? { ...current, status: updated.status as RoomStatus, closed_at: updated.closed_at ?? current.closed_at } : current)
          }
        },
      )
      .subscribe()

    return () => {
      active = false
      void supabase.removeChannel(presenceChannel)
      void supabase.removeChannel(roomEvents)
    }
  }, [room?.id, userId])

  const onlineMembers = useMemo(
    () => members.filter((member) => onlineIds.has(member.user_id)),
    [members, onlineIds],
  )

  async function copyInvite() {
    if (!room) return
    setError('')
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/room/${room.invite_token}`)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      setError('Clipboard access is unavailable. Copy the invite link from your browser address bar.')
    }
  }

  async function endRoom() {
    if (!room || isClosing) return
    setError('')
    setIsClosing(true)
    try {
      await closeRoom(room.id)
      setRoom((current) => current ? { ...current, status: 'closed', closed_at: new Date().toISOString() } : current)
    } catch (closeError) {
      setError(closeError instanceof Error ? closeError.message : 'The room could not be closed.')
    } finally {
      setIsClosing(false)
    }
  }

  async function exitRoom() {
    if (!room || isLeaving) return
    setError('')
    setIsLeaving(true)
    try {
      await leaveRoom(room.id)
      router.push('/')
      router.refresh()
    } catch (leaveError) {
      setError(leaveError instanceof Error ? leaveError.message : 'The room could not be left.')
      setIsLeaving(false)
    }
  }

  const tokenIsValid = isValidInviteToken(inviteToken)
  const joined = Boolean(room && role && userId)

  return (
    <main className="relative flex min-h-svh flex-col overflow-hidden bg-[#090a08] text-[#f5f5ef] selection:bg-[#d4ff4f] selection:text-[#10110d]">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden"><div className="absolute -top-48 left-1/2 h-[34rem] w-[42rem] -translate-x-1/2 rounded-full bg-[#b8ed43]/[0.075] blur-[130px]" /><div className="absolute inset-0 opacity-[0.14] [background-image:linear-gradient(rgba(255,255,255,.035)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,.035)_1px,transparent_1px)] [background-size:72px_72px] [mask-image:linear-gradient(to_bottom,black,transparent_78%)]" /></div>
      <header className="relative z-10 flex items-center justify-between px-5 py-5 sm:px-10 sm:py-6 lg:px-16">
        <Link href="/" aria-label="SETLIST home" className="inline-flex items-center gap-2.5">
          <span className="grid size-9 place-items-center rounded-xl bg-[#d4ff4f] text-[#10110d]"><Waves size={19} strokeWidth={2.6} /></span>
          <span className="text-[19px] font-semibold tracking-[-0.06em]">SETLIST<span className="text-[#d4ff4f]">.</span></span>
        </Link>
        <Link href="/" className="inline-flex items-center gap-2 text-xs font-medium text-white/65 transition hover:text-white/75"><ArrowLeft size={14} /> <span className="hidden sm:inline">Back to rooms</span></Link>
      </header>

      <section className="relative z-10 mx-auto flex w-full max-w-[1040px] flex-1 flex-col justify-center px-5 pb-12 pt-5 sm:px-10 sm:pb-16 lg:px-16">
        {!joined ? (
          <div className="mx-auto w-full max-w-[480px] rounded-[26px] border border-white/[0.09] bg-[#11120f]/95 p-6 shadow-2xl sm:p-9">
            <div className="mb-6 grid size-12 place-items-center rounded-2xl border border-[#d4ff4f]/20 bg-[#d4ff4f]/[0.08] text-[#d4ff4f]"><Music2 size={22} /></div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#d4ff4f]">You&apos;re invited</p>
            <h1 className="mt-2 text-3xl font-semibold tracking-[-0.06em]">Step into the room.</h1>
            <p className="mt-3 text-sm leading-6 text-white/65">Pick a name your friends will recognize. You can join without a Spotify account.</p>
            <form onSubmit={handleJoin} className="mt-7">
              <label htmlFor="guest-name" className="mb-2 block text-xs font-medium text-white/70">Your name</label>
              <input
                id="guest-name"
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
                onKeyDown={guardComposition}
                autoComplete="nickname"
                maxLength={40}
                required
                placeholder="What should we call you?"
                className="h-12 w-full rounded-xl border border-white/[0.1] bg-white/[0.035] px-4 text-sm text-white outline-none transition placeholder:text-white/65 focus:border-[#d4ff4f]/50 focus:ring-2 focus:ring-[#d4ff4f]/20"
              />
              <Button type="submit" disabled={isJoining || !tokenIsValid} className="mt-4 h-12 w-full rounded-xl bg-[#d4ff4f] font-bold text-[#15170f] hover:bg-[#e1ff83]">
                {isJoining ? <><LoaderCircle className="animate-spin" data-icon="inline-start" /> Joining…</> : <>Join this room <ArrowRight data-icon="inline-end" /> </>}
              </Button>
              <p role="status" aria-live="polite" className={`mt-3 min-h-5 text-xs ${error || !tokenIsValid ? 'text-[#ff9d88]' : 'text-white/65'}`}>
                {error || (!tokenIsValid ? 'This invite link is not valid.' : 'Your name is visible to people in this room.')}
              </p>
            </form>
          </div>
        ) : (
          <div className="grid items-start gap-6 lg:grid-cols-[1fr_0.76fr] lg:gap-8">
            <section className="rounded-[26px] border border-white/[0.09] bg-[#11120f]/95 p-6 shadow-2xl sm:p-8">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <span className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[0.13em] ${room?.status === 'active' ? 'border-[#d4ff4f]/20 bg-[#d4ff4f]/[0.07] text-[#d4ff4f]' : 'border-white/[0.1] bg-white/[0.035] text-white/65'}`}>
                  <span className={`size-1.5 rounded-full ${room?.status === 'active' ? 'bg-[#d4ff4f] shadow-[0_0_8px_#d4ff4f]' : 'bg-white/35'}`} /> {room?.status === 'active' ? 'Room open' : 'Room closed'}
                </span>
                <span className="text-xs text-white/65">{role === 'owner' ? 'Host view' : 'Guest view'}</span>
              </div>
              <p className="mt-7 text-[10px] font-semibold uppercase tracking-[0.16em] text-white/65">Listening room</p>
              <h1 className="mt-2 text-balance text-[clamp(2.5rem,7vw,4.3rem)] font-semibold leading-[0.96] tracking-[-0.075em]">{room?.name}</h1>
              <p className="mt-4 text-sm leading-6 text-white/65">You&apos;re in. Invite your people and see who&apos;s here.</p>
              {room?.status === 'active' && (
                <div className="mt-7 rounded-[20px] border border-white/[0.08] bg-[#0b0c09] p-4 sm:p-5">
                  <div className="mb-4 flex items-center justify-between gap-3">
                    <div><p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-white/65">Party invite</p><p className="mt-1 text-xs text-white/50">No account needed to join.</p></div>
                    <Button type="button" onClick={copyInvite} className="h-10 shrink-0 rounded-xl bg-[#d4ff4f] px-3.5 text-xs font-bold text-[#15170f] hover:bg-[#e1ff83]">
                      {copied ? <Check data-icon="inline-start" /> : <Copy data-icon="inline-start" />}{copied ? 'Copied' : 'Copy link'}
                    </Button>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_150px] sm:items-center">
                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-white/65">Party code</p>
                      <code className="mt-2 block rounded-xl border border-[#d4ff4f]/20 bg-[#d4ff4f]/[0.06] px-4 py-4 text-center text-2xl font-bold tracking-[0.22em] text-[#d4ff4f]">{room.code || 'Generating…'}</code>
                      <code className="mt-3 block truncate rounded-lg border border-white/[0.06] bg-white/[0.025] px-3 py-2.5 text-[11px] text-white/65">{typeof window !== 'undefined' ? `${window.location.origin}/room/${room?.invite_token}` : ''}</code>
                    </div>
                    {qrDataUrl && (
                      <img src={qrDataUrl} alt="QR code to join this party" className="mx-auto size-[150px] rounded-xl border border-white/10 bg-[#f5f5ef] p-2" />
                    )}
                  </div>
                </div>
              )}
              {room?.status === 'active' && role && <RoomSpotify roomId={room.id} inviteToken={inviteToken} role={role} />}
              <div role="status" aria-live="polite" className={`mt-4 min-h-5 text-xs ${error ? 'text-[#ff9d88]' : 'text-white/65'}`}>{error || notice}</div>
              <div className="mt-4 flex flex-col gap-3 sm:flex-row">
                {role === 'owner' && room?.status === 'active' ? (
                  <Button type="button" variant="outline" disabled={isClosing} onClick={endRoom} className="h-11 rounded-xl border-white/10 bg-white/[0.025] px-4 text-xs font-semibold text-white/65 hover:border-[#ff9d88]/35 hover:bg-[#ff9d88]/[0.06] hover:text-[#ffb7a8]">
                    {isClosing ? 'Closing…' : 'Close room'}
                  </Button>
                ) : role === 'participant' ? (
                  <Button type="button" variant="outline" disabled={isLeaving} onClick={exitRoom} className="h-11 rounded-xl border-white/10 bg-white/[0.025] px-4 text-xs font-semibold text-white/65 hover:border-white/20 hover:text-white">
                    {isLeaving ? 'Leaving…' : <><DoorOpen data-icon="inline-start" /> Leave room</>}
                  </Button>
                ) : null}
                <Link href="/" className="inline-flex h-11 items-center justify-center gap-2 rounded-xl px-4 text-xs font-semibold text-white/65 transition hover:text-white/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d4ff4f]">Back to SETLIST</Link>
              </div>
            </section>

            <aside className="rounded-[26px] border border-white/[0.08] bg-white/[0.025] p-6 sm:p-7" aria-labelledby="participants-heading">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-white/65">Right now</p>
                  <h2 id="participants-heading" className="mt-1 text-xl font-semibold tracking-[-0.05em]">In the room</h2>
                </div>
                <span className="inline-flex items-center gap-2 rounded-full border border-white/[0.08] px-3 py-1.5 text-[11px] text-white/55"><Users size={13} /> {onlineMembers.length} online</span>
              </div>
              <ul className="mt-5 flex flex-col gap-2">
                {onlineMembers.map((member) => (
                  <li key={member.user_id} className="flex items-center gap-3 rounded-xl border border-white/[0.06] bg-[#0d0e0b] px-3.5 py-3">
                    <span className="grid size-9 shrink-0 place-items-center rounded-full bg-[#d4ff4f]/[0.1] text-sm font-semibold text-[#d4ff4f]">{member.display_name.slice(0, 1).toUpperCase()}</span>
                    <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium text-white/80">{member.display_name}{member.user_id === userId ? ' (you)' : ''}</span><span className="mt-0.5 block text-[10px] text-white/65">{member.role === 'owner' ? 'Host' : 'Guest'}</span></span>
                    <span aria-label="Online now" className="size-2 rounded-full bg-[#d4ff4f] shadow-[0_0_8px_#d4ff4f]" />
                  </li>
                ))}
                {onlineMembers.length === 0 && (
                  <li className="rounded-xl border border-dashed border-white/[0.1] px-4 py-7 text-center text-xs text-white/65">Connecting to your room…</li>
                )}
              </ul>
              <p className="mt-4 text-[11px] leading-5 text-white/65">Only invited room members can see the participant list.</p>
            </aside>
          </div>
        )}
      </section>
      <footer className="relative z-10 flex items-center justify-between border-t border-white/[0.06] px-5 py-5 text-[9px] font-medium tracking-[0.1em] text-white/65 sm:px-10 lg:px-16"><span>GOOD MUSIC, BETTER COMPANY.</span><span>SET THE VIBE <span className="text-[#d4ff4f]">© 2026</span></span></footer>
    </main>
  )
}
