'use client'

import { useState, type FormEvent, type KeyboardEvent } from 'react'
import Link from 'next/link'
import { ArrowLeft, ArrowRight, Check, Mail, Waves } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { createClient } from '@/lib/superbase/client'

type SetlistLoginFormProps = {
  nextPath: string
  callbackError: boolean
}

function getEmailRedirectTo(nextPath: string) {
  const proxyUrl = process.env.NEXT_PUBLIC_DEV_SUPABASE_REDIRECT_URL
  const redirectUrl = new URL(proxyUrl ?? '/auth/callback', window.location.origin)
  const callbackPath = `/auth/callback?next=${encodeURIComponent(nextPath)}`

  if (proxyUrl) {
    redirectUrl.searchParams.set('next', callbackPath)
  } else {
    redirectUrl.searchParams.set('next', nextPath)
  }

  return redirectUrl.toString()
}

export function SetlistLoginForm({ nextPath, callbackError }: SetlistLoginFormProps) {
  const [email, setEmail] = useState('')
  const [isSending, setIsSending] = useState(false)
  const [sent, setSent] = useState(false)
  const [error, setError] = useState(callbackError ? 'That sign-in link could not be verified. Request a fresh one below.' : '')

  function guardComposition(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter' && (event.nativeEvent.isComposing || event.keyCode === 229)) {
      event.preventDefault()
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (isSending) return
    setError('')
    setIsSending(true)

    const { error: signInError } = await createClient().auth.signInWithOtp({
      email: email.trim(),
      options: { emailRedirectTo: getEmailRedirectTo(nextPath) },
    })

    setIsSending(false)
    if (signInError) {
      setError('We could not send a sign-in link. Check the address and try again.')
      return
    }

    setSent(true)
  }

  return (
    <main className="relative flex min-h-svh items-center justify-center overflow-hidden bg-[#090a08] px-5 py-10 text-[#f5f5ef] selection:bg-[#d4ff4f] selection:text-[#10110d]">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden"><div className="absolute -top-48 left-1/2 h-[34rem] w-[42rem] -translate-x-1/2 rounded-full bg-[#b8ed43]/[0.075] blur-[130px]" /><div className="absolute inset-0 opacity-[0.16] [background-image:linear-gradient(rgba(255,255,255,.035)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,.035)_1px,transparent_1px)] [background-size:72px_72px] [mask-image:linear-gradient(to_bottom,black,transparent_78%)]" /></div>
      <section aria-labelledby="login-heading" className="relative z-10 w-full max-w-[440px] rounded-[26px] border border-white/[0.09] bg-[#11120f]/95 p-6 shadow-2xl sm:p-9">
        <Link href="/" aria-label="SETLIST home" className="mb-8 inline-flex items-center gap-2.5">
          <span className="grid size-9 place-items-center rounded-xl bg-[#d4ff4f] text-[#10110d]"><Waves size={18} strokeWidth={2.6} /></span>
          <span className="text-lg font-semibold tracking-[-0.06em]">SETLIST<span className="text-[#d4ff4f]">.</span></span>
        </Link>
        {sent ? (
          <div className="animate-in fade-in slide-in-from-bottom-2 duration-300">
            <div className="mb-6 grid size-12 place-items-center rounded-2xl border border-[#d4ff4f]/20 bg-[#d4ff4f]/[0.08] text-[#d4ff4f]"><Check size={22} /></div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.17em] text-[#d4ff4f]">Check your inbox</p>
            <h1 id="login-heading" className="mt-2 text-3xl font-semibold tracking-[-0.06em]">Your link is on its way.</h1>
            <p className="mt-3 text-sm leading-6 text-white/65">If the address can receive sign-in links, you&apos;ll find one there. Open it on this device to continue.</p>
            <p className="mt-5 break-all rounded-xl border border-white/[0.08] bg-white/[0.025] px-4 py-3 text-sm text-white/70">{email}</p>
            <button type="button" onClick={() => setSent(false)} className="mt-6 text-xs font-semibold text-white/65 transition hover:text-[#d4ff4f]">Use another email</button>
          </div>
        ) : (
          <>
            <p className="text-[10px] font-semibold uppercase tracking-[0.17em] text-[#d4ff4f]">Host access</p>
            <h1 id="login-heading" className="mt-2 text-3xl font-semibold tracking-[-0.06em]">Make it your room.</h1>
            <p className="mt-3 text-sm leading-6 text-white/65">Sign in with your email to create and manage listening rooms. Guests can join from an invite link.</p>
            <form onSubmit={handleSubmit} className="mt-7">
              <label htmlFor="host-email" className="mb-2 block text-xs font-medium text-white/70">Email address</label>
              <div className="relative">
                <Mail aria-hidden="true" size={16} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-white/65" />
                <input
                  id="host-email"
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  onKeyDown={guardComposition}
                  autoComplete="email"
                  autoCapitalize="none"
                  maxLength={254}
                  required
                  placeholder="you@example.com"
                  className="h-12 w-full rounded-xl border border-white/[0.1] bg-white/[0.035] pl-11 pr-4 text-sm text-white outline-none transition placeholder:text-white/65 focus:border-[#d4ff4f]/50 focus:ring-2 focus:ring-[#d4ff4f]/20"
                />
              </div>
              <Button type="submit" disabled={isSending} className="mt-4 h-12 w-full rounded-xl bg-[#d4ff4f] font-bold text-[#15170f] hover:bg-[#e1ff83]">
                {isSending ? 'Sending link…' : 'Email me a sign-in link'} <ArrowRight data-icon="inline-end" />
              </Button>
              <p role="status" aria-live="polite" className={`mt-3 min-h-5 text-xs ${error ? 'text-[#ff9d88]' : 'text-white/65'}`}>
                {error || 'No password to remember. Your sign-in link expires automatically.'}
              </p>
            </form>
          </>
        )}
        <Link href="/" className="mt-7 inline-flex items-center gap-2 text-xs font-medium text-white/65 transition hover:text-white/75"><ArrowLeft size={14} /> Back to SETLIST</Link>
      </section>
    </main>
  )
}