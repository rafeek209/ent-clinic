import { Analytics } from '@vercel/analytics/next'
import type { Metadata, Viewport } from 'next'
import { AuthProvider } from '@/lib/auth-context'
import { ClinicUpdate } from '@/components/clinic-update'
import './globals.css'

export const metadata: Metadata = {
  title: 'ENT Clinic',
  description: 'ENT Clinic dashboard for managing patient records and consultations',
  applicationName: 'ENT Clinic',
  icons: {
    icon: [
      { url: '/favicon.ico?v=2', sizes: 'any' },
      { url: '/icon.png?v=2', type: 'image/png', sizes: '512x512' },
    ],
    apple: '/apple-icon.png?v=2',
  },
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  colorScheme: 'light dark',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: 'white' },
    { media: '(prefers-color-scheme: dark)', color: 'black' },
  ],
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="antialiased bg-background text-foreground min-h-dvh overflow-x-hidden">
        <AuthProvider>
          {children}
        </AuthProvider>
        <ClinicUpdate />
        <Analytics />
      </body>
    </html>
  )
}
