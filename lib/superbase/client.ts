import { createBrowserClient } from '@supabase/ssr'

export function createClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim()
  if (!supabaseUrl || !publishableKey) {
    throw new Error('Supabase client configuration is missing.')
  }

  return createBrowserClient(supabaseUrl, publishableKey, {
    cookieOptions: { secure: process.env.NODE_ENV === 'production' },
  })
}
