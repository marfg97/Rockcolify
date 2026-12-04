import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { SetlistLoginForm } from '@/components/setlist-login-form'
import { createClient } from '@/lib/superbase/server'

export const metadata: Metadata = {
  title: 'Host sign in — SETLIST',
  description: 'Sign in to create and manage SETLIST listening rooms.',
}

type LoginPageProps = {
  searchParams: Promise<{
    error?: string | string[]
    next?: string | string[]
  }>
}

function firstValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value
}

function getSafeNextPath(value: string | undefined) {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.includes('\\')) {
    return '/'
  }

  try {
    const destination = new URL(value, 'https://setlist.invalid')
    if (destination.origin !== 'https://setlist.invalid' || destination.pathname === '/login') {
      return '/'
    }
    return `${destination.pathname}${destination.search}${destination.hash}`
  } catch {
    return '/'
  }
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const params = await searchParams
  const nextPath = getSafeNextPath(firstValue(params.next))
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (user && !user.is_anonymous) redirect(nextPath)

  return (
    <SetlistLoginForm
      nextPath={nextPath}
      callbackError={firstValue(params.error) === 'callback'}
    />
  )
}