'use client'

import { useState, type FormEvent, type KeyboardEvent } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowRight, Check, Disc3, LogOut, Music2, Users, Waves } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { createClient } from '@/lib/superbase/client'
import { createRoom, isValidInviteToken, type RoomRole, type RoomStatus } from '@/lib/setlist/rooms'

type HomeRoom = {
  id: string
  name: string
  invite_token: string
  status: RoomStatus
  created_at: string
  role: RoomRole
}

type SetlistHomeProps = {
  isSignedIn: boolean
  displayName: string
  rooms: HomeRoom[]
  roomLoadFailed?: boolean
}

const shellClass = 'relative min-h-svh overflow-hidden bg-[#090a08] text-[#f5f5ef] selection:bg-[#d4ff4f] selection:text-[#10110d]'

function AmbientBackground() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      <div className="absolute -top-48 left-1/2 h-[34rem] w-[42rem] -translate-x-1/2 rounded-full bg-[#b8ed43]/[0.075] blur-[130px]" />
      <div className="absolute inset-0 opacity-[0.17] [background-image:linear-gradient(rgba(255,255,255,.035)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,.035)_1px,transparent_1px)] [background-size:72px_72px] [mask-image:linear-gradient(to_bottom,black,transparent_78%)]" />
    </div>
  )
}

function BrandHeader({ isSignedIn, displayName, onSignOut }: { isSignedIn: boolean; displayName: string; onSignOut?: () => void }) {
  return (
    <header className="relative z-10 flex items-center justify-between px-5 py-5 sm:px-10 sm:py-6 lg:px-16">
      <Link href="/" aria-label="SETLIST home" className="group inline-flex items-center gap-2.5">
        <span className="grid size-9 place-items-center rounded-xl bg-[#d4ff4f] text-[#10110d] transition-transform group-hover:rotate-[-8deg]"><Waves size={19} strokeWidth={2.6} /></span>
        <span className="text-[19px] font-semibold tracking-[-0.06em]">SETLIST<span className="text-[#d4ff4f]">.</span></span>
      </Link>
      {isSignedIn ? (
        <div className="flex items-center gap-3">
          <span className="hidden max-w-40 truncate text-xs text-white/65 sm:block">{displayName}</span>
          <button type="button" onClick={onSignOut} className="inline-flex items-center gap-2 rounded-full border border-white/[0.09] bg-white/[0.025] px-3 py-2 text-xs font-medium text-white/55 transition hover:border-white/20 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d4ff4f]">
            <LogOut size={14} /> <span className="hidden sm:inline">Sign out</span>
          </button>
        </div>
      ) : (
        <Link href="/login?next=%2F" className="rounded-full border border-white/[0.09] px-4 py-2 text-xs font-semibold text-white/70 transition hover:border-[#d4ff4f]/40 hover:text-[#d4ff4f]">Create party</Link>
      )}
    </header>
  )
}

function extractInviteToken(value: string) {
  const trimmed = value.trim()
  let candidate = trimmed

  if (trimmed.includes('://')) {
    try {
      const url = new URL(trimmed)
      candidate = url.pathname.split('/').filter(Boolean).at(-1) ?? ''
    } catch {
      return ''
    }
  }

  return isValidInviteToken(candidate) ? candidate : ''
}

function JoinRoomForm() {
  const router = useRouter()
  const [inviteInput, setInviteInput] = useState('')
  const [error, setError] = useState('')
  const [isJoining, setIsJoining] = useState(false)

  function guardComposition(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter' && (event.nativeEvent.isComposing || event.keyCode === 229)) {
      event.preventDefault()
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const trimmed = inviteInput.trim()
    const token = extractInviteToken(trimmed)

    if (token) {
      setError('')
      setIsJoining(true)
      router.push(`/room/${token}`)
      return
    }

    const code = trimmed.toUpperCase().replace(/[^A-Z0-9]/g, '')
    if (!/^[A-Z0-9]{6,10}$/.test(code)) {
      setError('Enter a valid party code or invite link.')
      return
    }

    setError('')
    setIsJoining(true)

    try {
      const response = await fetch('/api/rooms/resolve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code }),
      })
      const result = await response.json().catch(() => null) as { inviteToken?: string; error?: string } | null

      if (!response.ok || !result?.inviteToken) {
        throw new Error(result?.error || 'That party code could not be found.')
      }

      router.push(`/room/${result.inviteToken}`)
    } catch (joinError) {
      setError(joinError instanceof Error ? joinError.message : 'That party code could not be found.')
      setIsJoining(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="rounded-[22px] border border-white/[0.09] bg-[#11120f] p-5 sm:p-6">
      <label htmlFor="room-invite" className="mb-2 block text-[10px] font-semibold uppercase tracking-[0.16em] text-white/65">Join a party</label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          id="room-invite"
          value={inviteInput}
          onChange={(event) => setInviteInput(event.target.value)}
          onKeyDown={guardComposition}
          autoComplete="url"
          inputMode="url"
          maxLength={300}
          placeholder="Enter party code or invite link"
          aria-invalid={Boolean(error)}
          aria-describedby={error ? 'invite-error' : undefined}
          className="h-12 min-w-0 flex-1 rounded-xl border border-white/[0.09] bg-white/[0.035] px-4 text-sm text-white outline-none transition placeholder:text-white/65 focus:border-[#d4ff4f]/50 focus:ring-2 focus:ring-[#d4ff4f]/20"
        />
        <Button type="submit" disabled={isJoining} className="h-12 rounded-xl bg-[#d4ff4f] px-5 font-bold text-[#15170f] hover:bg-[#e1ff83]">
          Join room <ArrowRight data-icon="inline-end" />
        </Button>
      </div>
      <p id="invite-error" role="status" aria-live="polite" className={`mt-2 min-h-5 text-xs ${error ? 'text-[#ff9d88]' : 'text-white/65'}`}>
        {error || 'Guests can join with a party code or QR. No account needed.'}
      </p>
    </form>
  )
}

function CreateRoomForm({ displayName }: { displayName: string }) {
  const router = useRouter()
  const [roomName, setRoomName] = useState('')
  const [error, setError] = useState('')
  const [isCreating, setIsCreating] = useState(false)

  function guardComposition(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter' && (event.nativeEvent.isComposing || event.keyCode === 229)) {
      event.preventDefault()
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (isCreating) return
    setError('')
    setIsCreating(true)

    try {
      const room = await createRoom(roomName, displayName)
      router.push(`/host/${room.roomId}`)
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : 'The room could not be created.')
      setIsCreating(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="rounded-[22px] border border-[#d4ff4f]/15 bg-[#d4ff4f]/[0.045] p-5 sm:p-6">
      <div className="mb-5 flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[#d4ff4f] text-[#11120f]"><Disc3 size={20} /></span>
        <div>
          <h2 className="text-base font-semibold tracking-[-0.03em]">Start a party</h2>
          <p className="mt-1 text-xs leading-5 text-white/65">Name the moment. Your invite link comes next.</p>
        </div>
      </div>
      <label htmlFor="room-name" className="mb-2 block text-xs font-medium text-white/65">Room name</label>
      <input
        id="room-name"
        value={roomName}
        onChange={(event) => setRoomName(event.target.value)}
        onKeyDown={guardComposition}
        maxLength={60}
        required
        placeholder="Friday night, kitchen disco…"
        className="h-12 w-full rounded-xl border border-white/[0.09] bg-[#0b0c09] px-4 text-sm text-white outline-none transition placeholder:text-white/65 focus:border-[#d4ff4f]/50 focus:ring-2 focus:ring-[#d4ff4f]/20"
      />
      <Button type="submit" disabled={isCreating} className="mt-4 h-12 w-full rounded-xl bg-[#d4ff4f] font-bold text-[#15170f] hover:bg-[#e1ff83]">
        {isCreating ? 'Creating party…' : 'Create party'} <ArrowRight data-icon="inline-end" />
      </Button>
      <p role="status" aria-live="polite" className={`mt-3 min-h-5 text-xs ${error ? 'text-[#ff9d88]' : 'text-white/65'}`}>
        {error || `Hosting as ${displayName}`}
      </p>
    </form>
  )
}

function RoomList({ rooms, roomLoadFailed }: { rooms: HomeRoom[]; roomLoadFailed: boolean }) {
  return (
    <section aria-labelledby="rooms-heading" className="rounded-[22px] border border-white/[0.08] bg-white/[0.025] p-5 sm:p-6">
      <div className="mb-5 flex items-center justify-between gap-3">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-white/65">Your space</p>
          <h2 id="rooms-heading" className="mt-1 text-xl font-semibold tracking-[-0.05em]">Your rooms</h2>
        </div>
        <span className="inline-flex items-center gap-2 rounded-full border border-white/[0.08] px-3 py-1.5 text-[11px] text-white/65"><Users size={13} /> {rooms.length}</span>
      </div>
      {roomLoadFailed ? (
        <p role="status" className="rounded-xl border border-[#ff9d88]/15 bg-[#ff9d88]/[0.05] p-4 text-sm text-[#ffb7a8]">Your rooms could not be loaded. Refresh to try again.</p>
      ) : rooms.length === 0 ? (
        <div className="rounded-xl border border-dashed border-white/[0.1] px-5 py-8 text-center">
          <Music2 className="mx-auto text-[#d4ff4f]/70" size={20} />
          <p className="mt-3 text-sm font-medium text-white/70">No rooms yet</p>
          <p className="mt-1 text-xs text-white/65">Create your first room and send the invite around.</p>
        </div>
      ) : (
        <ul className="flex flex-col gap-2">
          {rooms.map((room) => {
            const destination = room.role === 'owner' ? `/host/${room.id}` : `/room/${room.invite_token}`
            return (
              <li key={room.id}>
                <Link href={destination} className="group flex items-center justify-between gap-4 rounded-xl border border-white/[0.06] bg-[#0d0e0b] px-4 py-3.5 transition hover:border-[#d4ff4f]/25 hover:bg-[#d4ff4f]/[0.035] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d4ff4f]">
                  <span className="flex min-w-0 items-center gap-3">
                    <span className={`grid size-9 shrink-0 place-items-center rounded-lg ${room.status === 'active' ? 'bg-[#d4ff4f]/[0.09] text-[#d4ff4f]' : 'bg-white/[0.06] text-white/65'}`}><Music2 size={16} /></span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium text-white/85">{room.name}</span>
                      <span className="mt-1 block text-[10px] uppercase tracking-[0.12em] text-white/65">{room.role === 'owner' ? 'Your room' : 'Joined'} · {room.status}</span>
                    </span>
                  </span>
                  <ArrowRight className="shrink-0 text-white/65 transition group-hover:translate-x-0.5 group-hover:text-[#d4ff4f]" size={16} />
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

export function SetlistHome({ isSignedIn, displayName, rooms, roomLoadFailed = false }: SetlistHomeProps) {
  const router = useRouter()
  const [isSigningOut, setIsSigningOut] = useState(false)

  async function signOut() {
    setIsSigningOut(true)
    await createClient().auth.signOut()
    router.refresh()
  }

  return (
    <main className={shellClass}>
      <AmbientBackground />
      <BrandHeader isSignedIn={isSignedIn} displayName={displayName} onSignOut={isSigningOut ? undefined : signOut} />
      {isSignedIn ? (
        <section className="relative z-10 mx-auto grid w-full max-w-[1180px] gap-8 px-5 pb-16 pt-8 sm:px-10 sm:pt-14 lg:grid-cols-[0.92fr_1.08fr] lg:gap-12 lg:px-16">
          <div className="max-w-xl">
            <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-[#d4ff4f]/20 bg-[#d4ff4f]/[0.07] px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#d4ff4f]"><span className="size-1.5 rounded-full bg-[#d4ff4f] shadow-[0_0_10px_#d4ff4f]" /> YOUR MUSIC. YOUR PEOPLE.</div>
            <h1 className="text-balance text-[clamp(3.25rem,7vw,5.5rem)] font-semibold leading-[0.92] tracking-[-0.08em]">Make the room<br />feel like <span className="text-[#d4ff4f]">yours.</span></h1>
            <p className="mt-6 max-w-md text-sm leading-7 text-white/65 sm:text-base">Start a shared listening room, pass around one private invite, and keep the soundtrack together.</p>
            <div className="mt-8 max-w-md"><CreateRoomForm displayName={displayName} /></div>
          </div>
          <div className="lg:pt-2"><RoomList rooms={rooms} roomLoadFailed={roomLoadFailed} /></div>
        </section>
      ) : (
        <section className="relative z-10 mx-auto grid w-full max-w-[1180px] flex-1 items-center gap-10 px-5 pb-14 pt-8 sm:px-10 sm:pb-20 lg:grid-cols-[1.04fr_0.96fr] lg:gap-16 lg:px-16">
          <div className="mx-auto w-full max-w-[560px] lg:mx-0">
            <div className="mb-7 inline-flex items-center gap-2 rounded-full border border-white/[0.09] bg-white/[0.035] px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-white/55"><span className="size-1.5 rounded-full bg-[#d4ff4f] shadow-[0_0_10px_#d4ff4f]" /> THE AUX IS OPEN</div>
            <h1 className="text-balance text-[clamp(3.5rem,9vw,6.2rem)] font-semibold leading-[0.9] tracking-[-0.08em]">One room.<br />Everyone&apos;s <span className="text-[#d4ff4f]">soundtrack.</span></h1>
            <p className="mt-7 max-w-[440px] text-[15px] leading-7 text-white/65 sm:text-base">Make a listening room for your people. Share the invite, see who&apos;s there, and let the group set the mood.</p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
              <Link href="/login?next=%2F" className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-[#d4ff4f] px-5 text-sm font-bold text-[#15170f] transition hover:-translate-y-0.5 hover:bg-[#e1ff83] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#090a08]">Create a party <ArrowRight size={17} /></Link>
              <span className="text-xs text-white/65">Spotify sign-in for hosts. Guests join with a code.</span>
            </div>
            <div className="mt-8 flex items-center gap-3 text-xs text-white/65"><span className="flex -space-x-2"><span className="grid size-7 place-items-center rounded-full border-2 border-[#090a08] bg-[#343829]"><Music2 size={12} /></span><span className="grid size-7 place-items-center rounded-full border-2 border-[#090a08] bg-[#282f25]"><Users size={12} /></span><span className="grid size-7 place-items-center rounded-full border-2 border-[#090a08] bg-[#39352a]"><Check size={12} /></span></span><span>Built for the group chat with good taste.</span></div>
          </div>
          <div className="mx-auto w-full max-w-[460px] lg:pt-10">
            <div aria-hidden="true" className="relative mb-7 hidden aspect-square items-center justify-center lg:flex">
              <div className="absolute inset-[7%] rounded-full border border-white/[0.06]" />
              <div className="absolute inset-[17%] rounded-full border border-white/[0.08]" />
              <div className="absolute inset-[28%] rounded-full border border-[#d4ff4f]/[0.12]" />
              <div className="absolute inset-[10%] animate-[spin_34s_linear_infinite] rounded-full border border-dashed border-white/[0.10]" />
              <div className="absolute inset-[27%] animate-[spin_26s_linear_infinite_reverse] rounded-full border border-dashed border-[#d4ff4f]/20" />
              <div className="absolute inset-[30%] rounded-full bg-[#caff45]/[0.07] blur-[42px]" />
              <div className="relative grid size-[210px] place-items-center rounded-full border border-[#d4ff4f]/20 bg-[radial-gradient(circle_at_38%_32%,#303823_0%,#191c15_42%,#0e100c_76%)] shadow-[0_0_100px_rgba(202,255,69,0.11),inset_0_1px_0_rgba(255,255,255,0.08)]">
                <div className="absolute inset-3 rounded-full border border-white/[0.055]" />
                <Disc3 size={94} strokeWidth={0.75} className="text-[#d4ff4f]" />
                <div className="absolute bottom-[40px] right-[30px] grid size-10 place-items-center rounded-full border border-[#090a08] bg-[#d4ff4f] text-[#10110d]"><Music2 size={16} /></div>
              </div>
              <div className="absolute left-[2%] top-[24%] flex items-center gap-2 rounded-full border border-white/[0.09] bg-[#13140f]/90 px-3 py-2 text-[11px] font-medium text-white/65 shadow-xl backdrop-blur"><span className="size-1.5 rounded-full bg-[#d4ff4f]" /> Everyone gets a turn</div>
              <div className="absolute bottom-[16%] right-[0%] flex items-center gap-2 rounded-full border border-white/[0.09] bg-[#13140f]/90 px-3 py-2 text-[11px] font-medium text-white/65 shadow-xl backdrop-blur"><Users size={13} className="text-[#d4ff4f]" /> Your people are here</div>
            </div>
            <JoinRoomForm />
          </div>
        </section>
      )}
      <footer className="relative z-10 flex items-center justify-between border-t border-white/[0.06] px-5 py-5 text-[9px] font-medium tracking-[0.1em] text-white/65 sm:px-10 lg:px-16"><span>GOOD MUSIC, BETTER COMPANY.</span><span>SET THE VIBE <span className="text-[#d4ff4f]">© 2026</span></span></footer>
    </main>
  )
}