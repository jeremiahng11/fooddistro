import { Lock, Mail } from 'lucide-react'
import { useState } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { useConfig } from '../lib/config'
import { Logo } from './bits'
import { Badge, Button, ErrorNote, Field, Input } from './ui'

export default function PortalLogin({ portal, role, home, title, tagline, points, footer }) {
  const auth = useAuth()
  const cfg = useConfig()
  const nav = useNavigate()
  const loc = useLocation()
  const [f, setF] = useState({ email: '', password: '' })
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)
  if (auth.user?.role === role) return <Navigate to={loc.state?.from || home} replace />
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setErr(null)
    try { await auth.login(portal, f.email, f.password); nav(loc.state?.from || home, { replace: true }) } catch (x) { setErr(x) } finally { setBusy(false) }
  }
  return (
    <div className="min-h-screen flex">
      <div className="hidden lg:flex w-[46%] max-w-[640px] flex-col p-14 text-white relative overflow-hidden" style={{ background: 'linear-gradient(150deg,#0E2A1B,#14532D 60%,#1F7A45)' }}>
        <Logo size={42} name={cfg.brand_name} dark />
        <div className="mt-auto mb-auto pt-16">
          <Badge color="none" className="bg-orange-500 text-white">{title.toUpperCase()}</Badge>
          <h1 className="text-[38px] font-bold leading-tight tracking-tight mt-4">{tagline}</h1>
          <div className="mt-8 space-y-5">
            {points.map(([Icon, t, d]) => (
              <div key={t} className="flex gap-3.5"><span className="size-10 rounded-xl bg-white/10 grid place-items-center shrink-0"><Icon className="size-5 text-orange-300" /></span>
                <div><div className="font-semibold">{t}</div><div className="text-sm text-[#BFDCC9]">{d}</div></div></div>
            ))}
          </div>
        </div>
      </div>
      <div className="flex-1 bg-white grid place-items-center p-6">
        <form onSubmit={submit} className="w-full max-w-sm">
          <div className="lg:hidden mb-8"><Logo size={36} name={cfg.brand_name} sub={title.toUpperCase()} /></div>
          <h2 className="text-[28px] font-bold tracking-tight">Welcome back</h2>
          <p className="text-mut mt-1">Sign in to the {title}</p>
          <div className="space-y-4 mt-7">
            <Field label="Email"><div className="relative"><Mail className="size-4 text-mut absolute left-3 top-1/2 -translate-y-1/2" /><Input type="email" className="pl-9" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} required autoComplete="email" /></div></Field>
            <Field label="Password"><div className="relative"><Lock className="size-4 text-mut absolute left-3 top-1/2 -translate-y-1/2" /><Input type="password" className="pl-9" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} required autoComplete="current-password" /></div></Field>
            <ErrorNote error={err} />
            <Button variant="primary" size="lg" className="w-full" busy={busy}>Sign in</Button>
          </div>
          <div className="text-sm text-mut text-center mt-6">{footer}</div>
          <div className="text-center mt-3"><Link to="/" className="text-sm text-brand-700 font-semibold">← Back to webstore</Link></div>
        </form>
      </div>
    </div>
  )
}
