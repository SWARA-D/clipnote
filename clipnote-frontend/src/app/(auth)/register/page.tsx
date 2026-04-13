// src/app/(auth)/register/page.tsx
'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { Film, Eye, EyeOff, Loader2, CheckCircle2 } from 'lucide-react'
import { useAuth } from '@/hooks/use-auth'
import toast from 'react-hot-toast'

export default function RegisterPage() {
  const router = useRouter()
  const { register } = useAuth()

  const [name, setName]         = useState('')
  const [email, setEmail]       = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm]   = useState('')
  const [showPw, setShowPw]     = useState(false)
  const [loading, setLoading]   = useState(false)
  const [error, setError]       = useState('')

  const pwMatch    = password === confirm && confirm.length > 0
  const pwStrong   = password.length >= 8
  const canSubmit  = name.trim() && email && pwStrong && pwMatch

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!canSubmit) return
    setLoading(true)
    setError('')
    try {
      await register(email, password, name.trim())
      toast.success('Account created!')
      router.push('/dashboard')
    } catch (err: any) {
      setError(err?.message ?? 'Registration failed.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-[var(--bg-base)]">
      <div className="w-full max-w-sm space-y-8">
        {/* Logo */}
        <div className="text-center space-y-2">
          <div className="inline-flex items-center gap-2.5 mb-4">
            <div className="w-9 h-9 rounded-xl bg-amber-500 flex items-center justify-center">
              <Film size={18} className="text-chrome-950" strokeWidth={2.5} />
            </div>
            <span className="text-xl font-bold text-[var(--text-primary)] tracking-tight">ClipNote</span>
          </div>
          <h1 className="text-2xl font-bold text-[var(--text-primary)]">Create account</h1>
          <p className="text-[var(--text-secondary)] text-sm">Start annotating your videos</p>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/20 text-red-400 text-sm">
              {error}
            </div>
          )}

          <div>
            <label className="label-mono mb-1.5 block">Name</label>
            <input
              type="text" value={name}
              onChange={e => setName(e.target.value)}
              placeholder="Jane Smith" className="input-base"
              autoComplete="name" required
            />
          </div>

          <div>
            <label className="label-mono mb-1.5 block">Email</label>
            <input
              type="email" value={email}
              onChange={e => setEmail(e.target.value)}
              placeholder="you@example.com" className="input-base"
              autoComplete="email" required
            />
          </div>

          <div>
            <label className="label-mono mb-1.5 block">Password</label>
            <div className="relative">
              <input
                type={showPw ? 'text' : 'password'}
                value={password}
                onChange={e => setPassword(e.target.value)}
                placeholder="Min. 8 characters" className="input-base pr-10"
                autoComplete="new-password" required
              />
              <button
                type="button" onClick={() => setShowPw(!showPw)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-secondary)] transition-colors"
              >
                {showPw ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>
            {password && !pwStrong && (
              <p className="text-red-400 text-xs mt-1">At least 8 characters required</p>
            )}
          </div>

          <div>
            <label className="label-mono mb-1.5 block">Confirm Password</label>
            <div className="relative">
              <input
                type={showPw ? 'text' : 'password'}
                value={confirm}
                onChange={e => setConfirm(e.target.value)}
                placeholder="Repeat password" className="input-base pr-10"
                autoComplete="new-password" required
              />
              {confirm && (
                <CheckCircle2
                  size={14}
                  className={`absolute right-3 top-1/2 -translate-y-1/2 transition-colors ${pwMatch ? 'text-green-400' : 'text-red-400'}`}
                />
              )}
            </div>
          </div>

          <button
            type="submit" disabled={loading || !canSubmit}
            className="btn-primary w-full flex items-center justify-center gap-2 py-2.5"
          >
            {loading && <Loader2 size={14} className="animate-spin" />}
            {loading ? 'Creating account…' : 'Create Account'}
          </button>
        </form>

        <p className="text-center text-sm text-[var(--text-secondary)]">
          Already have an account?{' '}
          <Link href="/login" className="text-amber-400 hover:text-amber-300 font-medium transition-colors">
            Sign in
          </Link>
        </p>
      </div>
    </div>
  )
}
