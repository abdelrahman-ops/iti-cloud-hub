'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AuthUser } from '@cloudhub/shared';
import { apiFetch } from '@/lib/api';

interface ToastMessage {
  id: string;
  title: string;
  tone?: 'info' | 'success' | 'error';
}

interface AppContextValue {
  user: AuthUser | null;
  unreadNotifications: number;
  isAuthLoading: boolean;
  isPersonaSheetOpen: boolean;
  openPersonaSheet: () => void;
  closePersonaSheet: () => void;
  refreshAuth: () => Promise<void>;
  theme: 'light' | 'dark';
  setTheme: (next: 'light' | 'dark') => void;
  toggleTheme: () => void;
  toast: (title: string, tone?: 'info' | 'success' | 'error') => void;
}

const AppContext = createContext<AppContextValue | null>(null);

function AppStateProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const [isPersonaSheetOpen, setIsPersonaSheetOpen] = useState(false);
  const [theme, setThemeState] = useState<'light' | 'dark'>('light');
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  useEffect(() => {
    const isDark = document.documentElement.classList.contains('dark');
    setThemeState(isDark ? 'dark' : 'light');
  }, []);

  const setTheme = useCallback((next: 'light' | 'dark') => {
    setThemeState(next);
    document.documentElement.classList.toggle('dark', next === 'dark');
    try {
      window.localStorage.setItem('cloudhub-theme', next);
    } catch {
      // ignore storage errors
    }
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme(theme === 'dark' ? 'light' : 'dark');
  }, [theme, setTheme]);

  const toast = useCallback((title: string, tone: 'info' | 'success' | 'error' = 'info') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev, { id, title, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3400);
  }, []);

  const authQuery = useQuery({
    queryKey: ['auth', 'me'],
    queryFn: () =>
      apiFetch<{ user: AuthUser | null; unreadNotifications?: number }>('/auth/me'),
    staleTime: 30_000,
  });

  const refreshAuth = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: ['auth', 'me'] });
  }, [queryClient]);

  return (
    <AppContext.Provider
      value={{
        user: authQuery.data?.user ?? null,
        unreadNotifications: authQuery.data?.unreadNotifications ?? 0,
        isAuthLoading: authQuery.isLoading,
        isPersonaSheetOpen,
        openPersonaSheet: () => setIsPersonaSheetOpen(true),
        closePersonaSheet: () => setIsPersonaSheetOpen(false),
        refreshAuth,
        theme,
        setTheme,
        toggleTheme,
        toast,
      }}
    >
      {children}
      {/* Floating Toast Stack */}
      <div className="fixed top-20 right-4 left-4 sm:left-auto sm:w-80 z-[90] flex flex-col gap-2 pointer-events-none">
        {toasts.map((t) => (
          <div
            key={t.id}
            role="status"
            className={`pointer-events-auto rounded-2xl border px-4 py-3 text-sm font-medium shadow-float backdrop-blur-md transition-all ${
              t.tone === 'error'
                ? 'bg-rose-500 text-white border-rose-400'
                : t.tone === 'success'
                  ? 'bg-emerald-500 text-white border-emerald-400'
                  : 'bg-surface border-border text-foreground'
            }`}
          >
            {t.title}
          </div>
        ))}
      </div>
    </AppContext.Provider>
  );
}

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            retry: 1,
            refetchOnWindowFocus: false,
          },
        },
      }),
  );

  return (
    <QueryClientProvider client={queryClient}>
      <AppStateProvider>{children}</AppStateProvider>
    </QueryClientProvider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside Providers');
  return ctx;
}
