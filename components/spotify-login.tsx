'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowRight, Check, Disc3, LoaderCircle, Music2, Waves } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { createClient } from '@/lib/superbase/client'

type LoginState = 'unauthenticated' | 'premium' | 'non-premium' | 'verification-error'

type SpotifyLoginProps = {
  state: LoginState
  nextPath: string
  callbackError?: boolean
  sessionError?: boolean
  verificationError?: 'session' | 'expired' | 'unavailable'
  displayName?: string
  profileImage?: string | null
}

const spotifyScopes = [
  'user-read-email',
  'user-read-private',
  'user-read-playback-state',
  'user-modify-playback-state',
  'user-read-currently-playing',
].join(' ')

export function SpotifyLogin({
  state,
  nextPath,
  callbackError = false,
  sessionError = false,
  verificationError,
  displayName,
  profileImage,
}: SpotifyLoginProps) {
  const router = useRouter()
  const [isLoading, setIsLoading] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const destination = nextPath || '/'

  useEffect(() => {
    if (state !== 'premium') return

    const timeout = window.setTimeout(() => router.replace(destination), 2600)
    return () => window.clearTimeout(timeout)
  }, [destination, router, state])

  async function handleSpotifyLogin() {
    if (isLoading) return

    setIsLoading(true)
    setErrorMessage(null)

    try {
      const supabase = createClient()

      if (state === 'non-premium') {
        const { error } = await supabase.auth.signOut()
        if (error) throw error
      }

      const redirectTo = new URL(
        process.env.NEXT_PUBLIC_DEV_SUPABASE_REDIRECT_URL ??
          `${window.location.origin}/auth/callback`,
        window.location.origin,
      )
      const loginReturn = new URL('/login', window.location.origin)
      loginReturn.searchParams.set('next', destination)
      redirectTo.searchParams.set('next', `${loginReturn.pathname}${loginReturn.search}`)

      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'spotify',
        options: {
          scopes: spotifyScopes,
          redirectTo: redirectTo.toString(),
        },
      })

      if (error) throw error
    } catch {
      setErrorMessage('Spotify sign-in could not be started. Please try again.')
      setIsLoading(false)
    }
  }

  return (
    <main className="relative isolate flex min-h-svh flex-col overflow-hidden bg-[#080a08] text-[#f5f6ef] selection:bg-[#c8fa51] selection:text-[#10130b]">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -top-52 left-[55%] size-[38rem] -translate-x-1/2 rounded-full bg-[#c8fa51]/[0.09] blur-[145px]" />
        <div className="absolute -bottom-72 -right-36 size-[34rem] rounded-full bg-[#3b7435]/[0.12] blur-[130px]" />
        <div className="absolute inset-0 opacity-[0.12] [background-image:linear-gradient(rgba(255,255,255,.035)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,.035)_1px,transparent_1px)] [background-size:72px_72px] [mask-image:linear-gradient(to_bottom,black,transparent_82%)]" />
      </div>

      <header className="relative z-10 flex items-center justify-between px-6 py-6 sm:px-10 lg:px-16">
        <Link href="/" aria-label="Rockcolify home" className="group inline-flex items-center gap-2.5">
          <span className="grid size-9 place-items-center rounded-xl bg-[#c8fa51] text-[#10130b] transition-transform group-hover:rotate-[-8deg]">
            <Waves aria-hidden="true" size={19} strokeWidth={2.6} />
          </span>
          <span className="text-[18px] font-semibold tracking-[-0.06em]">rockcolify<span className="text-[#c8fa51]">.</span></span>
        </Link>
        <div className="hidden items-center gap-2 rounded-full border border-white/[0.08] bg-white/[0.025] px-3.5 py-2 text-[10px] font-medium tracking-[0.12em] text-white/60 sm:flex">
          <span className="size-1.5 rounded-full bg-[#c8fa51] shadow-[0_0_10px_#c8fa51]" />
          YOUR MUSIC. YOUR PEOPLE.
        </div>
      </header>

      <section className="relative z-10 mx-auto grid w-full max-w-[1180px] flex-1 items-center gap-14 px-5 pb-14 pt-5 sm:px-10 sm:pb-20 lg:grid-cols-[1fr_0.9fr] lg:gap-20">
        <div className="mx-auto w-full max-w-[540px] lg:mx-0">
          {state === 'premium' ? (
            <>
              <div className="mb-7 inline-flex items-center gap-2 rounded-full border border-[#c8fa51]/20 bg-[#c8fa51]/[0.07] px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[0.13em] text-[#c8fa51]">
                <Check aria-hidden="true" size={14} /> Spotify Premium connected
              </div>
              <h1 className="text-balance text-[clamp(3rem,8vw,5.6rem)] font-semibold leading-[0.94] tracking-[-0.075em]">
                You&apos;re in,<br /><span className="text-[#c8fa51]">{displayName}.</span>
              </h1>
              <div className="mt-7 flex items-center gap-3">
                {profileImage ? (
                  <Image
                    src={profileImage}
                    alt={`${displayName}'s Spotify profile`}
                    width={52}
                    height={52}
                    unoptimized
                    className="size-[52px] rounded-full border border-white/10 object-cover"
                  />
                ) : (
                  <span aria-hidden="true" className="grid size-[52px] place-items-center rounded-full border border-[#c8fa51]/25 bg-[#c8fa51]/10 text-[#c8fa51]">
                    <Music2 size={20} />
                  </span>
                )}
                <p className="text-sm leading-6 text-white/55">Your Spotify Premium account is connected.</p>
              </div>
              <p role="status" aria-live="polite" className="mt-5 text-sm text-white/65">Taking you to your party setup…</p>
              <Link
                href={destination}
                className="mt-6 inline-flex h-14 w-full max-w-[420px] items-center justify-center gap-2.5 rounded-2xl bg-[#c8fa51] px-6 text-sm font-bold text-[#14170d] transition duration-200 hover:-translate-y-0.5 hover:bg-[#d8ff78] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#080a08]"
              >
                Continue to Rockcolify <ArrowRight aria-hidden="true" size={17} />
              </Link>
            </>
          ) : state === 'non-premium' ? (
            <>
              <div className="mb-7 inline-flex items-center gap-2 rounded-full border border-amber-200/20 bg-amber-200/[0.07] px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[0.13em] text-amber-100">
                Spotify account connected
              </div>
              <h1 className="text-balance text-[clamp(3rem,8vw,5.6rem)] font-semibold leading-[0.94] tracking-[-0.075em]">
                Premium is<br /><span className="text-[#c8fa51]">part of the mix.</span>
              </h1>
              <p className="mt-6 max-w-[430px] text-[15px] leading-7 text-white/55">
                Spotify Premium is required to host a Rockcolify party. Switch to a Premium account to get the aux.
              </p>
              <SpotifyButton
                isLoading={isLoading}
                errorMessage={errorMessage}
                onClick={handleSpotifyLogin}
                label="Try another Spotify account"
              />
            </>
          ) : state === 'verification-error' ? (
            <>
              <div className="mb-7 inline-flex items-center gap-2 rounded-full border border-white/[0.09] bg-white/[0.035] px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[0.13em] text-white/60">
                Account needs a check
              </div>
              <h1 className="text-balance text-[clamp(3rem,8vw,5.6rem)] font-semibold leading-[0.94] tracking-[-0.075em]">
                Let&apos;s check<br /><span className="text-[#c8fa51]">your account.</span>
              </h1>
              <p className="mt-6 max-w-[430px] text-[15px] leading-7 text-white/55">
                {verificationError === 'expired'
                  ? 'Your Spotify connection has expired. Reconnect your account to check Premium access again.'
                  : verificationError === 'session'
                    ? 'Your sign-in session could not be refreshed. Sign in again to continue.'
                    : 'We couldn’t verify your Spotify Premium status. Please try again or reconnect your account.'}
              </p>
              <SpotifyButton
                isLoading={isLoading}
                errorMessage={errorMessage}
                onClick={handleSpotifyLogin}
                label="Reconnect Spotify"
              />
            </>
          ) : (
            <>
              <div className="mb-7 inline-flex items-center gap-2 rounded-full border border-white/[0.09] bg-white/[0.035] px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[0.13em] text-white/60">
                <span className="size-1.5 rounded-full bg-[#c8fa51] shadow-[0_0_10px_#c8fa51]" />
                Spotify Premium hosts
              </div>
              <h1 className="text-balance text-[clamp(3.2rem,8vw,5.9rem)] font-semibold leading-[0.93] tracking-[-0.08em]">
                Your party.<br />Your music.<br /><span className="text-[#c8fa51]">Your rules.</span>
              </h1>
              <p className="mt-7 max-w-[430px] text-[15px] leading-7 text-white/55 sm:text-base">
                Connect your Spotify account and let your friends take control of the party playlist.
              </p>
              <SpotifyButton
                isLoading={isLoading}
                errorMessage={errorMessage}
                onClick={handleSpotifyLogin}
                label="Continue with Spotify"
              />
              {callbackError && !errorMessage && (
                <p role="alert" className="mt-3 max-w-[420px] text-sm text-rose-200/90">
                  We couldn&apos;t finish connecting to Spotify. Please try again.
                </p>
              )}
              {sessionError && (
                <p role="alert" className="mt-3 max-w-[420px] text-sm text-rose-200/90">
                  Sign in to continue. If you were signed in earlier, your session may have expired.
                </p>
              )}
              <p className="mt-5 max-w-[390px] text-xs leading-5 text-white/55">
                By connecting, you can host a room. Your friends can join and add songs to the shared queue.
              </p>
            </>
          )}
        </div>

        <div aria-hidden="true" className="relative mx-auto hidden aspect-square w-full max-w-[450px] items-center justify-center lg:flex">
          <div className="absolute inset-[5%] rounded-full border border-white/[0.06]" />
          <div className="absolute inset-[16%] rounded-full border border-white/[0.08]" />
          <div className="absolute inset-[28%] rounded-full border border-[#c8fa51]/[0.14]" />
          <div className="absolute inset-[7%] animate-[spin_40s_linear_infinite] rounded-full border border-dashed border-white/[0.10]" />
          <div className="absolute inset-[25%] animate-[spin_29s_linear_infinite_reverse] rounded-full border border-dashed border-[#c8fa51]/20" />
          <div className="absolute inset-[31%] rounded-full bg-[#c8fa51]/[0.08] blur-[44px]" />
          <div className="relative grid size-[220px] place-items-center rounded-full border border-[#c8fa51]/20 bg-[radial-gradient(circle_at_38%_32%,#303823_0%,#191c15_42%,#0e100c_76%)] shadow-[0_0_100px_rgba(200,250,81,0.11),inset_0_1px_0_rgba(255,255,255,0.08)]">
            <div className="absolute inset-3 rounded-full border border-white/[0.055]" />
            <Disc3 aria-hidden="true" size={100} strokeWidth={0.75} className="text-[#c8fa51]" />
            <div className="absolute bottom-[43px] right-[31px] grid size-11 place-items-center rounded-full border border-[#080a08] bg-[#c8fa51] text-[#10130b] shadow-lg">
              <Music2 aria-hidden="true" size={18} />
            </div>
          </div>
          <div className="absolute left-[4%] top-[27%] flex items-center gap-2 rounded-full border border-white/[0.09] bg-[#13140f]/90 px-3 py-2 text-[11px] font-medium text-white/65 shadow-xl backdrop-blur">
            <span className="size-1.5 rounded-full bg-[#c8fa51]" /> ROOM READY
          </div>
          <div className="absolute bottom-[19%] right-[1%] flex items-center gap-2 rounded-full border border-white/[0.09] bg-[#13140f]/90 px-3 py-2 text-[11px] font-medium text-white/65 shadow-xl backdrop-blur">
            <Music2 aria-hidden="true" size={13} className="text-[#c8fa51]" /> EVERYONE&apos;S ON AUX
          </div>
        </div>
      </section>

      <footer className="relative z-10 flex items-center justify-between border-t border-white/[0.06] px-6 py-5 text-[10px] font-medium tracking-[0.1em] text-white/50 sm:px-10 lg:px-16">
        <span>GOOD MUSIC, BETTER COMPANY.</span>
        <Link href="/" className="transition hover:text-white/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c8fa51]">BACK TO ROCKCOLIFY</Link>
      </footer>
    </main>
  )
}

type SpotifyButtonProps = {
  isLoading: boolean
  errorMessage: string | null
  label: string
  onClick: () => void
}

function SpotifyButton({ isLoading, errorMessage, label, onClick }: SpotifyButtonProps) {
  return (
    <div className="mt-9 w-full max-w-[420px]">
      <Button
        type="button"
        onClick={onClick}
        disabled={isLoading}
        aria-busy={isLoading}
        className="group h-14 w-full gap-3 rounded-2xl bg-[#c8fa51] px-6 text-sm font-bold text-[#14170d] shadow-[0_12px_40px_rgba(200,250,81,0.12)] transition duration-200 hover:-translate-y-0.5 hover:bg-[#d8ff78] focus-visible:ring-[#c8fa51] disabled:translate-y-0 disabled:cursor-wait"
      >
        {isLoading ? (
          <>
            <LoaderCircle aria-hidden="true" data-icon="inline-start" className="animate-spin" />
            Connecting to Spotify...
          </>
        ) : (
          <>
            <Music2 aria-hidden="true" data-icon="inline-start" />
            {label}
            <ArrowRight aria-hidden="true" data-icon="inline-end" className="transition-transform group-hover/button:translate-x-1" />
          </>
        )}
      </Button>
      {errorMessage && (
        <p role="alert" className="mt-3 text-sm text-rose-200/90">{errorMessage}</p>
      )}
    </div>
  )
}
