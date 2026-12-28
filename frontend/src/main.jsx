import '@fontsource-variable/inter'
import './index.css'
import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { Loading, Toaster } from './components/ui'
import ShopLayout from './layouts/ShopLayout'
import { AuthProvider } from './lib/auth'
import { CartProvider } from './lib/cart'
import { ConfigProvider } from './lib/config'
import { Account, AuthPage, Categories, NotFound, OrderDetail, Orders } from './pages/shop/Account'
import Cart from './pages/shop/Cart'
import Checkout from './pages/shop/Checkout'
import Home from './pages/shop/Home'
import Product from './pages/shop/Product'

// Partner portal and admin console load on demand, so webstore visitors never download them.
const PartnerApp = lazy(() => import('./pages/partner/PartnerApp'))
const AdminApp = lazy(() => import('./pages/admin/AdminApp'))

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ConfigProvider>
      <AuthProvider>
        <BrowserRouter>
          <Suspense fallback={<Loading className="min-h-screen" />}>
            <Routes>
              <Route path="/partner/*" element={<PartnerApp />} />
              <Route path="/admin/*" element={<AdminApp />} />
              <Route element={<CartProvider><ShopLayout /></CartProvider>}>
                <Route index element={<Home />} />
                <Route path="categories" element={<Categories />} />
                <Route path="p/:slug" element={<Product />} />
                <Route path="cart" element={<Cart />} />
                <Route path="checkout" element={<Checkout />} />
                <Route path="orders" element={<Orders />} />
                <Route path="orders/:number" element={<OrderDetail />} />
                <Route path="account" element={<Account />} />
                <Route path="login" element={<AuthPage mode="login" />} />
                <Route path="register" element={<AuthPage mode="register" />} />
                <Route path="*" element={<NotFound />} />
              </Route>
            </Routes>
          </Suspense>
          <Toaster />
        </BrowserRouter>
      </AuthProvider>
    </ConfigProvider>
  </StrictMode>,
)
