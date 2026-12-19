import type { Metadata } from 'next';
import Link from 'next/link';
import type { CSSProperties, ReactNode } from 'react';
import { loadBrand } from '../lib/brand';
import { CartProvider } from '../lib/cart';
import './globals.css';

export async function generateMetadata(): Promise<Metadata> {
  const { brand } = await loadBrand();
  return { title: `${brand.name} · Order online` };
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  const { brand, live } = await loadBrand();
  const style = { '--brand': brand.theme.primaryColor ?? '#c2410c' } as CSSProperties;
  return (
    <html lang="en">
      <body style={style}>
        <CartProvider brandId={brand.id}>
          <header className="top">
            <Link href="/" className="logo">{brand.name}</Link>
            <span className="tag">Order online</span>
          </header>
          <p className="demo" role="note">
            Preview: checkout is simulated and no real order is placed{live ? '' : '. The brand is a demo because the API was not reachable'}.
          </p>
          <main>{children}</main>
        </CartProvider>
      </body>
    </html>
  );
}
