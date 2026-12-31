import { ClerkProvider, useAuth } from '@clerk/expo';
import { tokenCache } from '@clerk/expo/token-cache';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { type ReactNode, useState } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { Header } from '@/header';
import { setTokenGetter } from '@/lib/api';
import '@/lib/appearance';
import { useMe } from '@/lib/me';
import { useColors, useNavigationTheme } from '@/theme';
import { Toaster } from '@/toaster';

const publishableKey = process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY ?? '';
if (!publishableKey) throw new Error('Set EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY in apps/mobile/.env');

const newQueryClient = () => new QueryClient();

/** Gives whoever signs in next an empty cache, so they never see the previous account's courses or profile. */
function AccountCache({ children }: { children: ReactNode }) {
  const { userId } = useAuth();
  const [session, setSession] = useState(() => ({ n: 0, userId, client: newQueryClient() }));
  if (userId !== session.userId)
    setSession(
      session.userId ? { n: session.n + 1, userId, client: newQueryClient() } : { ...session, userId },
    );
  // The key makes every open query switch to the new client.
  return (
    <QueryClientProvider key={session.n} client={session.client}>
      {children}
    </QueryClientProvider>
  );
}

function RootNavigator() {
  const c = useColors();
  const { isLoaded, isSignedIn, getToken } = useAuth();
  setTokenGetter(getToken);
  const me = useMe();
  const [sawSignedOut, setSawSignedOut] = useState(false);
  if (isLoaded && !isSignedIn && !sawSignedOut) setSawSignedOut(true);
  if (!isLoaded) return null;

  // After signing in, stay on the form until we know whether setup is finished. When the app opens already
  // signed in, go straight to the tabs instead, so a slow or missing connection never blocks learning.
  const signingIn = !!isSignedIn && sawSignedOut && me.isPending;

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Protected guard={!!isSignedIn && !signingIn}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="course/[id]" options={withHeader} />
        <Stack.Screen name="onboarding" options={{ gestureEnabled: false }} />
        <Stack.Screen name="edit-name" options={{ ...withHeader, title: 'Your name' }} />
        <Stack.Screen name="edit/[field]" options={withHeader} />
        <Stack.Screen
          name="appearance"
          options={{ ...sheet, contentStyle: { backgroundColor: c.background } }}
        />
      </Stack.Protected>
      <Stack.Protected guard={!isSignedIn || signingIn}>
        <Stack.Screen name="(auth)" />
      </Stack.Protected>
      <Stack.Screen name="terms" options={withHeader} />
      <Stack.Screen name="privacy" options={withHeader} />
    </Stack>
  );
}

// Native iOS form sheet that sizes itself to what's inside.
const sheet = {
  presentation: 'formSheet',
  sheetAllowedDetents: 'fitToContents',
  sheetGrabberVisible: true,
} as const;

const withHeader = {
  headerShown: true,
  title: '',
  header: (props: Parameters<typeof Header>[0]) => <Header {...props} />,
};

export default function RootLayout() {
  const navigationTheme = useNavigationTheme();
  return (
    <ClerkProvider publishableKey={publishableKey} tokenCache={tokenCache}>
      <AccountCache>
        <ThemeProvider value={navigationTheme}>
          <GestureHandlerRootView>
            <RootNavigator />
            <StatusBar style="auto" />
            <Toaster />
          </GestureHandlerRootView>
        </ThemeProvider>
      </AccountCache>
    </ClerkProvider>
  );
}
