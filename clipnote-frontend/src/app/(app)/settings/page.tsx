// src/app/(app)/settings/page.tsx
'use client'
import { useState, useEffect } from 'react'
import { User, Key, Trash2, LogOut, CheckCircle2 } from 'lucide-react'
import { useAuth } from '@/hooks/use-auth'
import { apiClient } from '@/lib/api'
import toast from 'react-hot-toast'

export default function SettingsPage() {
  const { user, logout } = useAuth()
  const [name, setName]         = useState(user?.name ?? '')
  const [email, setEmail]       = useState(user?.email ?? '')
  const [savingProfile, setSavingProfile] = useState(false)

  const [currentPw, setCurrentPw] = useState('')
  const [newPw, setNewPw]         = useState('')
  const [confirmPw, setConfirmPw] = useState('')
  const [savingPw, setSavingPw]   = useState(false)

  useEffect(() => {
    if (user) { setName(user.name ?? ''); setEmail(user.email) }
  }, [user])

  const handleSaveProfile = async () => {
    setSavingProfile(true)
    try {
      await apiClient.patch('/auth/me', { name: name.trim() })
      toast.success('Profile updated.')
    } catch {
      toast.error('Failed to update profile.')
    } finally {
      setSavingProfile(false)
    }
  }

  const handleChangePassword = async () => {
    if (newPw.length < 8) { toast.error('Password must be at least 8 characters.'); return }
    if (newPw !== confirmPw) { toast.error('Passwords do not match.'); return }
    setSavingPw(true)
    try {
      await apiClient.post('/auth/change-password', {
        current_password: currentPw,
        new_password: newPw,
      })
      toast.success('Password changed.')
      setCurrentPw(''); setNewPw(''); setConfirmPw('')
    } catch (err: any) {
      toast.error(err?.message ?? 'Failed to change password.')
    } finally {
      setSavingPw(false)
    }
  }

  const handleDeleteAccount = async () => {
    const confirmed = window.confirm(
      'This will permanently delete your account and all videos, clips, and annotations. There is no undo. Are you sure?'
    )
    if (!confirmed) return
    try {
      await apiClient.delete('/auth/me')
      logout()
    } catch {
      toast.error('Failed to delete account.')
    }
  }

  return (
    <div className="p-6 max-w-2xl mx-auto space-y-6">
      <div>
        <h2 className="text-xl font-bold text-[var(--text-primary)] tracking-tight">Settings</h2>
        <p className="text-[var(--text-secondary)] text-sm mt-0.5">Manage your account preferences.</p>
      </div>

      {/* Profile */}
      <section className="panel p-5 space-y-4">
        <div className="flex items-center gap-2">
          <User size={14} className="text-amber-400" />
          <h3 className="font-semibold text-[var(--text-primary)] text-sm">Profile</h3>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label-mono mb-1.5 block">Name</label>
            <input
              type="text" value={name}
              onChange={e => setName(e.target.value)}
              placeholder="Your name" className="input-base"
            />
          </div>
          <div>
            <label className="label-mono mb-1.5 block">Email</label>
            <input
              type="email" value={email} disabled
              className="input-base opacity-50 cursor-not-allowed"
              title="Email cannot be changed"
            />
          </div>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={handleSaveProfile}
            disabled={savingProfile || !name.trim()}
            className="btn-primary text-sm"
          >
            {savingProfile ? 'Saving…' : 'Save Changes'}
          </button>
          <span className="label-mono text-[var(--text-muted)]">{user?.email}</span>
        </div>
      </section>

      {/* Password */}
      <section className="panel p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Key size={14} className="text-amber-400" />
          <h3 className="font-semibold text-[var(--text-primary)] text-sm">Change Password</h3>
        </div>
        <div className="space-y-3">
          <div>
            <label className="label-mono mb-1.5 block">Current Password</label>
            <input
              type="password" value={currentPw}
              onChange={e => setCurrentPw(e.target.value)}
              placeholder="••••••••" className="input-base"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label-mono mb-1.5 block">New Password</label>
              <input
                type="password" value={newPw}
                onChange={e => setNewPw(e.target.value)}
                placeholder="Min. 8 characters" className="input-base"
              />
            </div>
            <div>
              <label className="label-mono mb-1.5 block">Confirm</label>
              <div className="relative">
                <input
                  type="password" value={confirmPw}
                  onChange={e => setConfirmPw(e.target.value)}
                  placeholder="Repeat password" className="input-base pr-8"
                />
                {confirmPw && newPw === confirmPw && (
                  <CheckCircle2 size={14} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-green-400" />
                )}
              </div>
            </div>
          </div>
        </div>
        <button
          onClick={handleChangePassword}
          disabled={savingPw || !currentPw || !newPw || !confirmPw}
          className="btn-primary text-sm"
        >
          {savingPw ? 'Updating…' : 'Update Password'}
        </button>
      </section>

      {/* Session */}
      <section className="panel p-5 space-y-3">
        <div className="flex items-center gap-2">
          <LogOut size={14} className="text-amber-400" />
          <h3 className="font-semibold text-[var(--text-primary)] text-sm">Session</h3>
        </div>
        <p className="text-[var(--text-secondary)] text-sm">
          Signed in as <span className="text-[var(--text-primary)] font-medium">{user?.email}</span>
        </p>
        <button
          onClick={logout}
          className="btn-ghost text-sm border border-[var(--border-default)] px-4 py-2 flex items-center gap-2"
        >
          <LogOut size={13} /> Sign Out
        </button>
      </section>

      {/* Danger zone */}
      <section className="panel p-5 border-red-500/20 space-y-3">
        <div className="flex items-center gap-2">
          <Trash2 size={14} className="text-red-400" />
          <h3 className="font-semibold text-red-400 text-sm">Danger Zone</h3>
        </div>
        <p className="text-[var(--text-secondary)] text-sm">
          Permanently delete your account and all associated videos, clips, and annotations.
          This action cannot be undone.
        </p>
        <button
          onClick={handleDeleteAccount}
          className="px-4 py-2 rounded-md text-sm font-semibold text-red-400 border border-red-500/30 hover:bg-red-500/10 transition-all"
        >
          Delete Account
        </button>
      </section>
    </div>
  )
}
