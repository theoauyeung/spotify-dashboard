import type { Metadata } from 'next'
import './globals.css'

export const metadata: Metadata = {
  title: 'The Listening Archive',
  description: 'A personal record of sound, discovery, and everything in between.',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  )
}
