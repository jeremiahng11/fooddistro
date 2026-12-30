import { Check, Copy, KeyRound, LogOut } from 'lucide-react'
import { useState } from 'react'
import { api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { useConfig } from '../lib/config'
import { Logo } from './bits'
import { Button, Field, Input, Modal, toast } from './ui'

/** Shown to the admin once, right after a login gets a one-time password. */
export function LoginDetailsModal({ login, company, onClose }) {
  const cfg = useConfig()
  const [copied, setCopied] = useState(false)
  if (!login) return null
  const oneTime = login.one_time !== false
  const text = `${cfg.brand_name} Partner Portal${company ? ` · ${company}` : ''}\nSign in: ${login.portal_url}\nEmail: ${login.email}\n${oneTime ? 'One-time password' : 'Password'}: ${login.password}` + (oneTime ? "\nYou'll be asked to choose your own password when you sign in." : '')
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setCopied(true); toast('Login details copied') } catch { toast('Select the text and copy it', 'error') }
  }
  return (
    <Modal open onClose={onClose} title="Partner login ready" footer={<><Button onClick={onClose}>Done</Button><Button variant="primary" icon={copied ? Check : Copy} onClick={copy}>{copied ? 'Copied' : 'Copy login details'}</Button></>}>
      <p className="text-sm text-mut mb-4">Send these to the reseller. {oneTime ? 'They must choose their own password when they sign in. ' : ''}The password isn't shown again; use <b>Password</b> on their login if it gets lost.</p>
      <div className="rounded-xl bg-[#F4F7F4] border border-line p-4 space-y-2.5 text-sm">
        <div><div className="text-xs text-mut">Sign in at</div><b className="break-all">{login.portal_url}</b></div>
        <div><div className="text-xs text-mut">Email</div><b>{login.email}</b></div>
        <div><div className="text-xs text-mut">{oneTime ? 'One-time password' : 'Password'}</div><b className="font-mono text-lg tracking-wide select-all">{login.password}</b></div>
      </div>
    </Modal>
  )
}

/** Blocks the portal until someone who signed in with an admin-given password chooses their own. */
export function ForcePasswordChange() {
  const { user, accept, logout } = useAuth()
  const cfg = useConfig()
  const [pw, setPw] = useState({ a: '', b: '' })
  const [busy, setBusy] = useState(false)
  const submit = async (e) => {
    e.preventDefault()
    if (pw.a.length < 8) return toast('Use at least 8 characters', 'error')
    if (pw.a !== pw.b) return toast("The two passwords don't match", 'error')
    setBusy(true)
    try { accept(await api('/auth/change-password', { method: 'POST', body: { new_password: pw.a } })); toast('Password saved. Welcome!') } catch (x) { toast(x.message, 'error') } finally { setBusy(false) }
  }
  return (
    <div className="min-h-screen grid place-items-center bg-canvas p-4">
      <form onSubmit={submit} className="w-full max-w-md bg-white rounded-3xl border border-line p-7 shadow-sm">
        <Logo name={cfg.brand_name} sub="PARTNER PORTAL" />
        <div className="size-11 rounded-2xl bg-brand-50 grid place-items-center mt-7"><KeyRound className="size-5 text-brand-700" /></div>
        <h1 className="text-2xl font-bold mt-3">Choose your password</h1>
        <p className="text-sm text-mut mt-1 mb-5">Hi {user.first_name || user.email}, you signed in with a one-time password. Set your own to continue.</p>
        <div className="space-y-3">
          <Field label="New password" hint="At least 8 characters, not too common"><Input type="password" autoComplete="new-password" value={pw.a} onChange={(e) => setPw({ ...pw, a: e.target.value })} autoFocus /></Field>
          <Field label="Type it again"><Input type="password" autoComplete="new-password" value={pw.b} onChange={(e) => setPw({ ...pw, b: e.target.value })} /></Field>
        </div>
        <Button type="submit" variant="primary" size="lg" className="w-full mt-5" busy={busy}>Save and continue</Button>
        <button type="button" onClick={logout} className="w-full mt-3 text-sm text-mut flex items-center justify-center gap-1.5"><LogOut className="size-4" />Sign out</button>
      </form>
    </div>
  )
}
