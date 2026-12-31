"use client";
import { Suspense, useState } from "react";
import { useAuth } from "@clerk/nextjs";
import { QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "next-themes";
import { newQueryClient } from "@/lib/query-client";
import { Toaster as Sonner } from "@/components/ui/sonner";

export default function Providers({ children }) {
  const { userId } = useAuth();
  const [session, setSession] = useState(() => ({ n: 0, userId, client: newQueryClient() }));
  // Whoever signs in next on this device starts with an empty cache. The key makes every open query switch to it.
  if (userId !== session.userId)
    setSession(
      session.userId ? { n: session.n + 1, userId, client: newQueryClient() } : { ...session, userId },
    );
  return (
    <ThemeProvider attribute="class" forcedTheme="light" disableTransitionOnChange>
      <QueryClientProvider key={session.n} client={session.client}>
        <Suspense>{children}</Suspense>
        <Sonner />
      </QueryClientProvider>
    </ThemeProvider>
  );
}
