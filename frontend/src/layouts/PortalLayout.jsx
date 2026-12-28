import { LogOut, Menu, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Navigate, NavLink, Outlet, useLocation } from 'react-router-dom'
import { Logo } from '../components/bits'
import { ForcePasswordChange } from '../components/Passwords'
import { cx } from '../components/ui'
import { useAuth } from '../lib/auth'
import { useConfig } from '../lib/config'

/** Sidebar layout shared by the Partner Portal (light) and Admin Console (dark). */
export default function PortalLayout({ role, loginPath, groups, sub, dark, topRight, footer }) {
  const { user, logout } = useAuth()
  const cfg = useConfig()
  const [open, setOpen] = useState(false)
  const loc = useLocation()
  useEffect(() => setOpen(false), [loc.pathname])

  if (!user || user.role !== role) return <Navigate to={loginPath} replace state={{ from: loc.pathname }} />
  if (user.must_change_password) return <ForcePasswordChange />

  const side = (
    <aside className={cx('w-[244px] shrink-0 flex flex-col h-full', dark ? 'bg-brand-950 text-[#CFE3D6]' : 'bg-white text-[#4A574F] border-r border-line')}>
      <div className="px-5 pt-5 pb-3 flex items-center justify-between"><Logo size={34} name={cfg.brand_name} sub={sub} dark={dark} />
        <button className="lg:hidden" onClick={() => setOpen(false)} aria-label="Close menu"><X className="size-5" /></button></div>
      <nav className="flex-1 overflow-y-auto px-3 pb-4">
        {groups.map((g) => (
          <div key={g.label || 'main'}>
            {g.label && <div className={cx('text-[10.5px] uppercase tracking-[.1em] px-2.5 pt-3.5 pb-1', dark ? 'text-[#7FA08B]' : 'text-mut')}>{g.label}</div>}
            {g.items.map(({ to, icon: Icon, label, badge, end }) => (
              <NavLink key={to} to={to} end={end}
                className={({ isActive }) => cx('flex items-center gap-3 h-9 px-2.5 rounded-[9px] text-[13.5px] font-medium',
                  isActive ? (dark ? 'bg-[#1D4A31] text-white' : 'bg-brand-100 text-brand-900') : (dark ? 'hover:bg-white/5' : 'hover:bg-gray-50'))}>
                <Icon className="size-[18px] shrink-0" />{label}
                {badge ? <span className="ml-auto text-[11px] bg-orange-500 text-white rounded-full px-1.5 min-w-5 text-center">{badge}</span> : null}
              </NavLink>
            ))}
          </div>
        ))}
      </nav>
      {footer}
      <div className={cx('p-3 border-t', dark ? 'border-white/10' : 'border-line')}>
        <div className="flex items-center gap-2.5 px-2 py-1.5">
          <div className={cx('size-8 rounded-full grid place-items-center text-xs font-bold text-white shrink-0', dark ? 'bg-brand-700' : 'bg-orange-600')}>
            {(user.first_name?.[0] || user.email[0]).toUpperCase()}{(user.last_name?.[0] || '').toUpperCase()}
          </div>
          <div className="min-w-0 flex-1 leading-tight">
            <div className={cx('text-[13px] font-semibold truncate', dark && 'text-white')}>{user.name}</div>
            <div className="text-[11px] opacity-70 truncate">{role === 'admin' ? (user.is_superuser ? 'Super admin' : 'Admin') : user.reseller?.company_name}</div>
          </div>
          <button onClick={logout} title="Sign out" className="p-1.5 rounded-lg hover:bg-black/10"><LogOut className="size-4" /></button>
        </div>
      </div>
    </aside>
  )

  return (
    <div className="h-screen flex bg-canvas">
      <div className="hidden lg:flex">{side}</div>
      {open && <div className="lg:hidden fixed inset-0 z-40 flex"><div className="absolute inset-0 bg-black/40" onClick={() => setOpen(false)} /><div className="relative h-full anim-up">{side}</div></div>}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-14 lg:h-16 bg-white border-b border-line flex items-center gap-3 px-4 lg:px-7 shrink-0">
          <button className="lg:hidden -ml-1 p-1.5" onClick={() => setOpen(true)} aria-label="Open menu"><Menu className="size-5" /></button>
          <div className="lg:hidden"><Logo size={28} /></div>
          <div className="ml-auto flex items-center gap-2">{topRight}</div>
        </header>
        <main className="flex-1 overflow-y-auto"><div className="max-w-[1400px] mx-auto px-4 lg:px-7 py-5 lg:py-6"><Outlet /></div></main>
      </div>
    </div>
  )
}
