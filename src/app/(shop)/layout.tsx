import type { ReactNode } from 'react'
import { CartProvider } from '../../components/shop/CartContext'
import Providers from '../providers'
import CustomerAssistant from '../../components/shop/CustomerAssistant'
import { VisitorProvider } from '../../components/shop/visitor/VisitorContext'

export default function ShopLayout({ children }: { children: ReactNode }) {
  return (
    <Providers>
      <VisitorProvider>
        <CartProvider>{children}<CustomerAssistant /></CartProvider>
      </VisitorProvider>
    </Providers>
  )
}
