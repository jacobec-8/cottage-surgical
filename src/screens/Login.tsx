'use client'

import Link from 'next/link'
import { useState } from 'react'
import { Checked, FieldMarks, fieldErrorsOf, focusFirstProblem } from '../components/SaveForm'
import { signInProblems } from '../lib/formChecks/peopleChecks'
import type { FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import { Shield, ClipboardList, Truck, CreditCard, Package, Eye, EyeOff, LogIn, KeyRound } from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import { supabase } from '../lib/supabase'
import { signupStatusMessage } from '../lib/ownerSignup'

const FEATURES = [
  { icon: ClipboardList, title: 'Customer Management', desc: 'Full intake with payment method on file' },
  { icon: Truck, title: 'Delivery Scheduling', desc: 'Driver assignment & proof of delivery' },
  { icon: CreditCard, title: 'Recurring Billing', desc: 'Automated monthly charges & refunds' },
  { icon: Package, title: 'Inventory Tracking', desc: 'Equipment stock & serial numbers' },
]

type LoginProps = {
  /** Offer single sign-on (the server has it configured). */
  singleSignOn?: boolean
  /** Why a single sign-on attempt did not finish, if one just failed. */
  notice?: string
}

export default function Login({ singleSignOn = false, notice = '' }: LoginProps) {
  const { signIn } = useAuth()
  const router = useRouter()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [error, setError] = useState(notice)
  const [busy, setBusy] = useState(false)
  const [marks, setMarks] = useState<Record<string, string>>({})

  const doSignIn = async (loginUsername: string, pw: string) => {
    setBusy(true)
    setError('')
    const { error } = await signIn(loginUsername, pw)
    if (error) {
      setError((await waitingSignupMessage(loginUsername)) ?? error)
      setBusy(false)
    } else {
      setBusy(false)
      router.push('/admin')
      router.refresh()
    }
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    // The form has the browser's tooltips off; its own checks say what's missing, on the field.
    const found = signInProblems(username, password)
    setMarks(fieldErrorsOf(found))
    if (found.length) {
      setError(found.map((p) => p.message).join(' '))
      focusFirstProblem(e.currentTarget as HTMLFormElement, found)
      return
    }
    doSignIn(username, password)
  }

  return (
    <div className="min-h-screen grid lg:grid-cols-2">
      {/* Left brand panel */}
      <div className="hidden lg:flex flex-col justify-between p-12 text-white bg-gradient-to-br from-[#0a1f44] via-[#102a5c] to-[#1d4ed8]">
        <div>
          <div className="flex items-center gap-3 mb-14">
            <div className="w-10 h-10 rounded-xl bg-white/10 grid place-items-center">
              <Shield size={22} />
            </div>
            <span className="text-lg font-semibold">Staff Portal</span>
          </div>
          <h1 className="text-4xl font-bold leading-tight mb-4">
            DME Rental
            <br />
            Management System
          </h1>
          <p className="text-blue-100/80 mb-10 max-w-md">
            Complete workflow for equipment rentals — from customer intake through delivery, billing, and closeout.
          </p>
          <div className="space-y-5 max-w-md">
            {FEATURES.map((f) => {
              const Icon = f.icon
              return (
                <div key={f.title} className="flex items-start gap-3">
                  <div className="w-9 h-9 rounded-lg bg-white/10 grid place-items-center shrink-0">
                    <Icon size={18} />
                  </div>
                  <div>
                    <div className="font-medium">{f.title}</div>
                    <div className="text-sm text-blue-100/70">{f.desc}</div>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </div>

      {/* Right sign-in panel */}
      <div className="flex items-center justify-center p-6 bg-slate-50">
        <div className="w-full max-w-md">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-8">
            <h2 className="text-xl font-bold">Sign In</h2>
            <p className="text-sm text-slate-500 mb-6">Enter your credentials to continue</p>
            {/* POST: a submit before hydration must never put credentials in the URL. */}
            <form method="post" noValidate onSubmit={submit}><FieldMarks errors={marks}>
              <label htmlFor="username" className="block text-xs font-medium tracking-wide text-slate-500 mb-1">USERNAME OR EMAIL</label>
              <Checked name="username" message={false}><input
                id="username"
                                value={username}
                onChange={(e) => setUsername(e.target.value)}
                type="text"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                placeholder="Enter username or email"
                className="w-full border border-slate-300 rounded-lg px-3 py-2.5 mb-4 focus:outline-none focus:ring-2 focus:ring-blue-500"
              /></Checked>
              <label htmlFor="password" className="block text-xs font-medium tracking-wide text-slate-500 mb-1">PASSWORD</label>
              <div className="relative mb-5">
                <Checked name="password" message={false}><input
                  id="password"
                                    value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  type={show ? 'text' : 'password'}
                  autoComplete="current-password"
                  placeholder="Enter password"
                  className="w-full border border-slate-300 rounded-lg px-3 py-2.5 pr-10 focus:outline-none focus:ring-2 focus:ring-blue-500"
                /></Checked>
                <button
                  type="button"
                  onClick={() => setShow((s) => !s)}
                  aria-label={show ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  {show ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
              {error && <div role="alert" className="text-sm text-red-600 mb-3">{error}</div>}
              <button
                type="submit"
                disabled={busy}
                className="w-full bg-blue-600 hover:bg-blue-700 text-white rounded-lg py-2.5 text-sm font-medium flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <LogIn size={16} /> {busy ? 'Signing in…' : 'Sign In'}
              </button>
            </FieldMarks></form>
            {singleSignOn && (
              <>
                <div className="flex items-center gap-3 my-4 text-xs text-slate-400" aria-hidden="true">
                  <span className="h-px flex-1 bg-slate-200" />or<span className="h-px flex-1 bg-slate-200" />
                </div>
                {/* A plain GET to the server route: no prefetch, works before hydration. */}
                <form method="get" action="/auth/house/start" noValidate>
                  <button
                    type="submit"
                    className="w-full bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 rounded-lg py-2.5 text-sm font-medium flex items-center justify-center gap-2"
                  >
                    <KeyRound size={16} /> Single sign-on
                  </button>
                </form>
              </>
            )}
          </div>
          <p className="text-center text-sm text-slate-500 mt-4">New business? <Link href="/owner-signup" className="font-medium text-blue-700 hover:underline">Sign up</Link></p>
          <p className="text-center text-xs text-slate-400 mt-2">Staff sign-in</p>
        </div>
      </div>
    </div>
  )
}

/** A sign-in that fails for someone whose sign-up is still waiting (or was declined) says so (143). */
async function waitingSignupMessage(username: string): Promise<string | null> {
  const name = username.trim().toLowerCase()
  if (!name) return null
  const { data, error } = await supabase.rpc('owner_signup_status', { p_username: name })
  if (error) return null // the plain sign-in error still shows
  return signupStatusMessage(typeof data === 'string' ? data : null)
}
