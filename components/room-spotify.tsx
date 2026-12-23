'use client'

import { useEffect, useState } from 'react'
import { Disc3, Headphones, LoaderCircle, Music2, Pause, Play, Plus, Search, SkipBack, SkipForward } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { createClient } from '@/lib/superbase/client'

type RoomSpotifyProps = {
  roomId: string
  inviteToken: string
  role: 'owner' | 'participant'
}

type SpotifyTrack = {
  id: string
  uri: string
  name: string
  durationMs: number
  album: string
  imageUrl: string | null
  artists: string[]
}

type SpotifyDevice = { id: string; name: string; type: string; is_active: boolean }
type QueuedTrack = { id: string; name: string; artists: string[]; imageUrl: string | null }
type RoomQueueItem = {
  id: string
  spotify_track_id: string
  spotify_uri: string
  track_name: string
  artist_names: string[]
  album_name: string | null
  image_url: string | null
}
type PlaybackState = { is_playing?: boolean; item?: { name?: string; artists?: Array<{ name: string }> } } | null

const spotifyScopes = 'user-read-playback-state user-modify-playback-state user-read-currently-playing'

async function readError(response: Response, fallback: string) {
  const result = await response.json().catch(() => null) as { error?: string } | null
  return result?.error || fallback
}

export function RoomSpotify({ roomId, inviteToken, role }: RoomSpotifyProps) {
  const [connected, setConnected] = useState(false)
  const [isChecking, setIsChecking] = useState(true)
  const [isConnecting, setIsConnecting] = useState(false)
  const [query, setQuery] = useState('')
  const [tracks, setTracks] = useState<SpotifyTrack[]>([])
  const [devices, setDevices] = useState<SpotifyDevice[]>([])
  const [queue, setQueue] = useState<QueuedTrack[]>([])
  const [roomQueue, setRoomQueue] = useState<RoomQueueItem[]>([])
  const [playback, setPlayback] = useState<PlaybackState>(null)
  const [selectedDevice, setSelectedDevice] = useState('')
  const [busyTrack, setBusyTrack] = useState('')
  const [busyAction, setBusyAction] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  async function loadPlayback() {
    const [stateResponse, queueResponse, roomQueueResponse] = await Promise.all([
      fetch(`/api/rooms/${roomId}/spotify?action=state`, { cache: 'no-store' }),
      fetch(`/api/rooms/${roomId}/spotify?action=queue`, { cache: 'no-store' }),
      fetch(`/api/rooms/${roomId}/queue`, { cache: 'no-store' }),
    ])
    if (!stateResponse.ok) throw new Error(await readError(stateResponse, 'Spotify status could not be loaded.'))
    if (!queueResponse.ok) throw new Error(await readError(queueResponse, 'Spotify queue could not be loaded.'))
    if (!roomQueueResponse.ok) throw new Error(await readError(roomQueueResponse, 'Room queue could not be loaded.'))
    const [result, queueResult, roomQueueResult] = await Promise.all([
      stateResponse.json() as Promise<{ playback: PlaybackState; devices: SpotifyDevice[] }>,
      queueResponse.json() as Promise<{ queue: QueuedTrack[] }>,
      roomQueueResponse.json() as Promise<{ queue: RoomQueueItem[] }>,
    ])
    setPlayback(result.playback)
    setDevices(result.devices)
    setQueue(queueResult.queue)
    setRoomQueue(roomQueueResult.queue)
    setSelectedDevice((current) => current || result.devices.find((device) => device.is_active)?.id || '')
  }

  useEffect(() => {
    let active = true
    async function checkConnection() {
      try {
        const response = await fetch(`/api/rooms/${roomId}/spotify`, { cache: 'no-store' })
        const result = await response.json().catch(() => null) as { connected?: boolean; error?: string } | null
        if (!response.ok) throw new Error(result?.error || 'Spotify connection status could not be checked.')
        if (!active) return
        setConnected(Boolean(result?.connected))
        if (result?.connected) await loadPlayback()
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Spotify connection status could not be checked.')
      } finally {
        if (active) setIsChecking(false)
      }
    }
    void checkConnection()
    return () => { active = false }
  }, [roomId, role])

  useEffect(() => {
    if (!connected) return
    const timer = window.setInterval(() => {
      void loadPlayback().catch((loadError) => {
        setError(loadError instanceof Error ? loadError.message : 'Spotify queue could not be refreshed.')
      })
    }, 15_000)
    return () => window.clearInterval(timer)
  }, [connected, roomId])

  useEffect(() => {
    if (!connected || !query.trim()) {
      setTracks([])
      return
    }

    let active = true
    const timer = window.setTimeout(async () => {
      setError('')
      try {
        const response = await fetch(`/api/rooms/${roomId}/spotify?action=search&q=${encodeURIComponent(query.trim())}`, { cache: 'no-store' })
        if (!response.ok) throw new Error(await readError(response, 'Search could not be completed.'))
        const result = await response.json() as { tracks: SpotifyTrack[] }
        if (active) setTracks(result.tracks)
      } catch (searchError) {
        if (active) setError(searchError instanceof Error ? searchError.message : 'Search could not be completed.')
      }
    }, 300)

    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [connected, query, roomId])

  async function connectSpotify() {
    if (isConnecting) return
    setIsConnecting(true)
    setError('')
    try {
      const redirectTo = new URL('/auth/callback', window.location.origin)
      redirectTo.searchParams.set('next', `/room/${inviteToken}?spotify=connected`)
      const { data, error: linkError } = await createClient().auth.signInWithOAuth({
        provider: 'spotify',
        options: { scopes: spotifyScopes, redirectTo: redirectTo.toString() },
      })
      if (linkError) throw linkError
      if (data.url) window.location.assign(data.url)
    } catch (connectError) {
      const message = connectError instanceof Error ? connectError.message : ''
      if (message.toLowerCase().includes('404') || message.toLowerCase().includes('provider')) {
        setError('Spotify is not available for identity linking. Enable Spotify in Supabase Auth and allow manual identity linking, then retry.')
      } else {
        setError(message || 'Spotify could not be connected.')
      }
      setIsConnecting(false)
    }
  }

  async function addTrack(track: SpotifyTrack) {
    setBusyTrack(track.id)
    setError('')
    setNotice('')
    try {
      const roomQueueResponse = await fetch(`/api/rooms/${roomId}/queue`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: track.id,
          uri: track.uri,
          name: track.name,
          artists: track.artists,
          album: track.album,
          imageUrl: track.imageUrl,
        }),
      })
      if (!roomQueueResponse.ok) throw new Error(await readError(roomQueueResponse, 'This song could not be added to the room queue.'))

      const response = await fetch(`/api/rooms/${roomId}/spotify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'queue', uri: track.uri, deviceId: selectedDevice || undefined }),
      })
      if (!response.ok) {
        setNotice(`Added “${track.name}” to the room queue. Spotify will play it when the host’s device is available.`)
      } else {
        setNotice(`Added “${track.name}” to the room and Spotify queues.`)
      }
      await loadPlayback()
    } catch (queueError) {
      setError(queueError instanceof Error ? queueError.message : 'This song could not be added to the queue.')
    } finally {
      setBusyTrack('')
    }
  }

  async function playbackAction(action: 'play' | 'pause' | 'next' | 'previous' | 'transfer') {
    setBusyAction(action)
    setError('')
    setNotice('')
    try {
      const response = await fetch(`/api/rooms/${roomId}/spotify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, deviceId: selectedDevice || undefined }),
      })
      if (!response.ok) throw new Error(await readError(response, 'Playback could not be controlled.'))
      if (action === 'transfer') setNotice('Spotify is now playing on the selected device.')
      await loadPlayback()
    } catch (playbackError) {
      setError(playbackError instanceof Error ? playbackError.message : 'Playback could not be controlled.')
    } finally {
      setBusyAction('')
    }
  }

  return (
    <section className="mt-7 rounded-[20px] border border-[#d4ff4f]/15 bg-[#d4ff4f]/[0.035] p-4 sm:p-5" aria-labelledby="spotify-room-heading">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="inline-flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.15em] text-[#d4ff4f]"><Music2 size={14} /> Spotify room</p>
          <h2 id="spotify-room-heading" className="mt-1 text-lg font-semibold tracking-[-0.04em]">Search the soundtrack</h2>
        </div>
        {connected && <span className="rounded-full border border-[#d4ff4f]/20 bg-[#d4ff4f]/[0.07] px-2.5 py-1 text-[9px] font-semibold uppercase tracking-[0.12em] text-[#d4ff4f]">Connected</span>}
      </div>

      {isChecking ? (
        <p className="mt-4 flex items-center gap-2 text-xs text-white/55"><LoaderCircle size={14} className="animate-spin" /> Checking host connection…</p>
      ) : !connected ? (
        <div className="mt-4 rounded-xl border border-white/[0.07] bg-[#0b0c09] p-4">
          <p className="text-xs leading-5 text-white/65">{role === 'owner' ? 'Connect Spotify to search for songs and play them from this room.' : 'The host needs to connect Spotify before songs can be searched and queued.'}</p>
            {role === 'owner' && <Button type="button" onClick={connectSpotify} disabled={isConnecting} className="mt-3 h-10 rounded-xl bg-[#d4ff4f] px-4 text-xs font-bold text-[#15170f] hover:bg-[#e1ff83]">
            {isConnecting ? <><LoaderCircle className="animate-spin" data-icon="inline-start" /> Connecting…</> : <><Music2 data-icon="inline-start" /> Connect host Spotify</>}
          </Button>}
        </div>
      ) : (
        <>
          <div className="mt-4 rounded-xl border border-white/[0.07] bg-[#0b0c09] p-3.5">
              <div className="flex items-center gap-3">
                <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-[#d4ff4f]/[0.09] text-[#d4ff4f]"><Headphones size={17} /></span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-medium text-white/80">{playback?.item?.name ?? 'Nothing playing right now'}</p>
                  <p className="mt-0.5 truncate text-[10px] text-white/50">{playback?.item?.artists?.map((artist) => artist.name).join(', ') || 'Choose a Spotify device'}</p>
                </div>
                {role === 'owner' && <>
                  <Button type="button" variant="outline" aria-label={playback?.is_playing ? 'Pause playback' : 'Resume playback'} onClick={() => void playbackAction(playback?.is_playing ? 'pause' : 'play')} disabled={Boolean(busyAction)} className="size-9 rounded-full border-white/10 bg-white/[0.04] p-0 text-white hover:bg-white/10">
                    {busyAction === 'play' || busyAction === 'pause' ? <LoaderCircle size={15} className="animate-spin" /> : playback?.is_playing ? <Pause size={15} /> : <Play size={15} />}
                  </Button>
                  <Button type="button" variant="outline" aria-label="Skip to previous track" onClick={() => void playbackAction('previous')} disabled={Boolean(busyAction)} className="size-9 rounded-full border-white/10 bg-white/[0.04] p-0 text-white hover:bg-white/10"><SkipBack size={15} /></Button>
                  <Button type="button" variant="outline" aria-label="Skip to next track" onClick={() => void playbackAction('next')} disabled={Boolean(busyAction)} className="size-9 rounded-full border-white/10 bg-white/[0.04] p-0 text-white hover:bg-white/10"><SkipForward size={15} /></Button>
                </>}
              </div>
              {role === 'owner' && devices.length > 0 && <div className="mt-3 flex flex-wrap items-center gap-2">
                <label htmlFor={`spotify-device-${roomId}`} className="text-[10px] text-white/50">Playback device</label>
                <select id={`spotify-device-${roomId}`} value={selectedDevice} onChange={(event) => setSelectedDevice(event.target.value)} className="min-w-0 flex-1 rounded-lg border border-white/10 bg-[#151610] px-2.5 py-2 text-xs text-white outline-none focus:border-[#d4ff4f]/50">
                  {devices.map((device) => <option key={device.id} value={device.id}>{device.name}{device.is_active ? ' · active' : ''}</option>)}
                </select>
                {!devices.find((device) => device.id === selectedDevice)?.is_active && <Button type="button" onClick={() => void playbackAction('transfer')} disabled={Boolean(busyAction)} className="h-9 shrink-0 rounded-lg bg-white/[0.08] px-3 text-[10px] font-semibold text-white hover:bg-white/[0.13]">Use device</Button>}
              </div>}
          </div>

          <label htmlFor={`spotify-search-${roomId}`} className="sr-only">Search Spotify songs</label>
          <div className="relative mt-4">
            <Search size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-white/50" />
            <input id={`spotify-search-${roomId}`} value={query} onChange={(event) => setQuery(event.target.value)} maxLength={100} placeholder="Song, artist, or album" className="h-11 w-full rounded-xl border border-white/[0.09] bg-[#0b0c09] pl-10 pr-4 text-sm text-white outline-none transition placeholder:text-white/40 focus:border-[#d4ff4f]/45 focus:ring-2 focus:ring-[#d4ff4f]/10" />
          </div>
          {query.trim() && <ul className="mt-2 flex max-h-[320px] flex-col gap-1 overflow-y-auto">
            {tracks.map((track) => <li key={track.id} className="flex items-center gap-3 rounded-xl px-2 py-2 transition hover:bg-white/[0.04]">
              {track.imageUrl ? <img src={track.imageUrl} alt="" className="size-10 rounded-md object-cover" /> : <span className="grid size-10 place-items-center rounded-md bg-white/[0.06] text-white/40"><Disc3 size={18} /></span>}
              <span className="min-w-0 flex-1"><span className="block truncate text-xs font-medium text-white/85">{track.name}</span><span className="mt-1 block truncate text-[10px] text-white/50">{track.artists.join(', ')} · {track.album}</span></span>
              <Button type="button" onClick={() => void addTrack(track)} disabled={Boolean(busyTrack)} aria-label={`Add ${track.name} to queue`} className="size-9 shrink-0 rounded-lg bg-[#d4ff4f] p-0 text-[#15170f] hover:bg-[#e1ff83]">{busyTrack === track.id ? <LoaderCircle size={15} className="animate-spin" /> : <Plus size={16} />}</Button>
            </li>)}
            {!tracks.length && !error && <li className="px-2 py-4 text-center text-xs text-white/45">No matches yet. Try another search.</li>}
          </ul>}
          {queue.length > 0 && <div className="mt-4 border-t border-white/[0.07] pt-3">
            <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.13em] text-white/50">Up next · {queue.length}</p>
            <ul className="flex max-h-40 flex-col gap-1 overflow-y-auto">
              {queue.slice(0, 8).map((track, index) => <li key={`${track.id}-${index}`} className="flex items-center gap-2.5 rounded-lg px-1.5 py-1.5">
                {track.imageUrl ? <img src={track.imageUrl} alt="" className="size-7 rounded object-cover" /> : <span className="grid size-7 place-items-center rounded bg-white/[0.06] text-white/40"><Disc3 size={13} /></span>}
                <span className="min-w-0"><span className="block truncate text-[11px] text-white/75">{track.name}</span><span className="mt-0.5 block truncate text-[9px] text-white/45">{track.artists.join(', ')}</span></span>
              </li>)}
            </ul>
          </div>}
          {roomQueue.length > 0 && <div className="mt-4 border-t border-white/[0.07] pt-3">
            <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.13em] text-white/50">Room queue · {roomQueue.length}</p>
            <ul className="flex max-h-40 flex-col gap-1 overflow-y-auto">
              {roomQueue.slice(0, 12).map((track) => <li key={track.id} className="flex items-center gap-2.5 rounded-lg px-1.5 py-1.5">
                {track.image_url ? <img src={track.image_url} alt="" className="size-7 rounded object-cover" /> : <span className="grid size-7 place-items-center rounded bg-white/[0.06] text-white/40"><Disc3 size={13} /></span>}
                <span className="min-w-0"><span className="block truncate text-[11px] text-white/75">{track.track_name}</span><span className="mt-0.5 block truncate text-[9px] text-white/45">{track.artist_names.join(', ')}</span></span>
              </li>)}
            </ul>
          </div>}
        </>
      )}
      <p role="status" aria-live="polite" className={`mt-3 min-h-4 text-[11px] ${error ? 'text-[#ff9d88]' : 'text-white/50'}`}>{error || notice || (connected ? 'Everyone in the room can add songs. Playback controls are host-only.' : '')}</p>
    </section>
  )
}