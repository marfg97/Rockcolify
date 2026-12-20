import { createClient as createSupabaseClient, type SupabaseClient } from '@supabase/supabase-js'

export type SpotifyHost = {
  id: string
  user_id: string | null
  spotify_user_id: string
  access_token: string
  refresh_token: string | null
  token_expires_at: string
}

export function createAdminClient() {
  const url = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error('Server credentials are missing.')

  return createSupabaseClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
}

export async function getSpotifyAccessToken(admin: SupabaseClient, host: SpotifyHost) {
  const expiresAt = new Date(host.token_expires_at).getTime()
  if (host.access_token && Number.isFinite(expiresAt) && expiresAt > Date.now() + 60_000) {
    return host.access_token
  }

  if (!host.refresh_token) {
    throw new Error('Spotify connection expired. Reconnect Spotify from the room.')
  }

  const clientId = process.env.SPOTIFY_CLIENT_ID
  const clientSecret = process.env.SPOTIFY_CLIENT_SECRET
  if (!clientId || !clientSecret) {
    throw new Error('Spotify token refresh is not configured on the server.')
  }

  const response = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: host.refresh_token }),
    cache: 'no-store',
  })
  const result = await response.json().catch(() => null) as {
    access_token?: string
    refresh_token?: string
    expires_in?: number
  } | null

  if (!response.ok || !result?.access_token) {
    throw new Error('Spotify connection expired. Reconnect Spotify from the room.')
  }

  const refreshedAt = new Date()
  const { error } = await admin.from('hosts').update({
    access_token: result.access_token,
    refresh_token: result.refresh_token ?? host.refresh_token,
    token_expires_at: new Date(refreshedAt.getTime() + (result.expires_in ?? 3600) * 1000).toISOString(),
    updated_at: refreshedAt.toISOString(),
  }).eq('id', host.id)

  if (error) throw new Error('Spotify token could not be refreshed. Reconnect Spotify from the room.')
  return result.access_token
}

export async function spotifyRequest<T>(accessToken: string, path: string, init?: RequestInit): Promise<T | null> {
  const response = await fetch(`https://api.spotify.com/v1${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${accessToken}`, ...init?.headers },
    cache: 'no-store',
  })

  if (response.status === 204) return null
  const payload = await response.json().catch(() => null) as { error?: { message?: string } } | null
  if (!response.ok) {
    if (response.status === 404) throw new Error('No active Spotify device. Open Spotify on the host’s device first.')
    if (response.status === 403) throw new Error('Spotify Premium and an active playback device are required for this action.')
    throw new Error(payload?.error?.message || 'Spotify could not complete that request.')
  }
  return payload as T
}