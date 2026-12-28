import { BarChart3, Box, History, LayoutGrid, Layers, Lock, MapPin, Package, QrCode, ScanLine, Settings, Shield, ShieldCheck, Store, Ticket, User, Users, Wallet } from 'lucide-react'
import { Route, Routes } from 'react-router-dom'
import PortalLogin from '../../components/PortalLogin'
import { Card, Empty } from '../../components/ui'
import PortalLayout from '../../layouts/PortalLayout'
import { useAuth } from '../../lib/auth'
import { Categories, ItemEditor, Items, Locations } from './Catalog'
import Dashboard from './Dashboard'
import { Vouchers, Wallets } from './Finance'
import { Labels, Scan, Stock } from './Inventory'
import Orders from './Orders'
import { Admins, Customers, ResellerDetail, Resellers } from './People'
import { Audit, SettingsPage } from './System'

const NAV = [
  { label: 'Overview', items: [{ to: '/admin', icon: BarChart3, label: 'Dashboard', perm: 'dashboard', end: true }] },
  { label: 'Sales', items: [
    { to: '/admin/orders', icon: Package, label: 'Orders', perm: 'orders' },
    { to: '/admin/resellers', icon: Store, label: 'B2B resellers', perm: 'resellers' },
    { to: '/admin/customers', icon: User, label: 'B2C customers', perm: 'customers' }] },
  { label: 'Catalogue', items: [
    { to: '/admin/categories', icon: LayoutGrid, label: 'Categories', perm: 'catalog' },
    { to: '/admin/items', icon: Layers, label: 'Items & variations', perm: 'catalog' }] },
  { label: 'Finance', items: [
    { to: '/admin/wallets', icon: Wallet, label: 'Reseller wallets', perm: 'wallets' },
    { to: '/admin/vouchers', icon: Ticket, label: 'Vouchers', perm: 'vouchers' }] },
  { label: 'Inventory', items: [
    { to: '/admin/stock', icon: Box, label: 'Stock & movements', perm: 'inventory' },
    { to: '/admin/scan', icon: ScanLine, label: 'Scan in / out', perm: 'inventory' },
    { to: '/admin/labels', icon: QrCode, label: 'QR labels', perm: 'inventory' }] },
  { label: 'Operations', items: [{ to: '/admin/locations', icon: MapPin, label: 'Pickup locations', perm: 'locations' }] },
  { label: 'System', items: [
    { to: '/admin/admins', icon: Shield, label: 'Admins & roles', perm: 'admins' },
    { to: '/admin/audit', icon: History, label: 'Audit trail', perm: 'audit' },
    { to: '/admin/settings', icon: Settings, label: 'Settings', perm: 'settings' }] },
]

function Guard({ perm, children }) {
  const { can } = useAuth()
  if (!can(perm)) return <Card><Empty icon={Lock} title="No access" text="Your admin role doesn't include this area. Ask a super admin to update your role." /></Card>
  return children
}

export default function AdminApp() {
  const { can } = useAuth()
  const groups = NAV.map((g) => ({ ...g, items: g.items.filter((i) => can(i.perm)) })).filter((g) => g.items.length)
  const R = (perm, el) => <Guard perm={perm}>{el}</Guard>
  return (
    <Routes>
      <Route path="login" element={
        <PortalLogin portal="admin" role="admin" home="/admin" title="Admin Console" tagline="Run B2B and B2C from one place"
          points={[[BarChart3, 'One dashboard', 'Resellers and webstore side by side'], [Users, 'Manage everyone', 'Resellers, customers and admin roles'],
            [QrCode, 'QR inventory', 'Scan stock in and out, print labels'], [ShieldCheck, 'Full audit trail', 'Every action, tamper-evident']]}
          footer="Admin accounts are created by a super admin." />} />
      <Route element={<PortalLayout role="admin" loginPath="/admin/login" groups={groups} sub="ADMIN CONSOLE" dark topRight={<a href="/" target="_blank" rel="noreferrer" className="text-sm font-semibold text-brand-700">View webstore ↗</a>} />}>
        <Route index element={R('dashboard', <Dashboard />)} />
        <Route path="orders" element={R('orders', <Orders />)} />
        <Route path="resellers" element={R('resellers', <Resellers />)} />
        <Route path="resellers/:id" element={R('resellers', <ResellerDetail />)} />
        <Route path="customers" element={R('customers', <Customers />)} />
        <Route path="categories" element={R('catalog', <Categories />)} />
        <Route path="items" element={R('catalog', <Items />)} />
        <Route path="items/:id" element={R('catalog', <ItemEditor />)} />
        <Route path="wallets" element={R('wallets', <Wallets />)} />
        <Route path="vouchers" element={R('vouchers', <Vouchers />)} />
        <Route path="stock" element={R('inventory', <Stock />)} />
        <Route path="scan" element={R('inventory', <Scan />)} />
        <Route path="labels" element={R('inventory', <Labels />)} />
        <Route path="locations" element={R('locations', <Locations />)} />
        <Route path="admins" element={R('admins', <Admins />)} />
        <Route path="audit" element={R('audit', <Audit />)} />
        <Route path="settings" element={R('settings', <SettingsPage />)} />
      </Route>
    </Routes>
  )
}
