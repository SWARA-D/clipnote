'use client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ReactQueryDevtools } from '@tanstack/react-query-devtools'
import { Toaster } from 'react-hot-toast'
import { useState } from 'react'

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () => new QueryClient({
      defaultOptions: {
        queries: {
          staleTime: 60_000,
          retry: (count, error: any) => {
            if (error?.status === 401 || error?.status === 404) return false
            return count < 2
          },
        },
      },
    })
  )

  return (
    <QueryClientProvider client={queryClient}>
      {children}
      <Toaster
        position="bottom-right"
        toastOptions={{
          style: {
            background: '#1c2128',
            color: '#e6edf3',
            border: '1px solid rgba(139,148,158,0.15)',
            fontFamily: 'var(--font-display)',
            fontSize: '13px',
          },
          success: { iconTheme: { primary: '#22c55e', secondary: '#1c2128' } },
          error:   { iconTheme: { primary: '#ef4444', secondary: '#1c2128' } },
        }}
      />
      <ReactQueryDevtools initialIsOpen={false} />
    </QueryClientProvider>
  )
}
