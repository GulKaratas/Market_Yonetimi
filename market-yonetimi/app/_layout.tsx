import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { Appearance } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ToastProvider } from '../src/components/Toast';
import {
  loadPreferences,
  type ThemePreference,
} from '../src/services/preferencesService';
import { StoreProvider } from '../src/store/StoreContext';
import { colors } from '../src/theme/theme';

function useStatusBarStyle(): 'light' | 'dark' {
  const [theme, setTheme] = useState<ThemePreference>('system');
  const [scheme, setScheme] = useState(() => Appearance.getColorScheme());

  useEffect(() => {
    let alive = true;
    loadPreferences()
      .then((prefs) => {
        if (alive) setTheme(prefs.theme);
      })
      .catch(() => undefined);
    const subscription = Appearance.addChangeListener(({ colorScheme }) => {
      setScheme(colorScheme);
    });
    return () => {
      alive = false;
      subscription.remove();
    };
  }, []);

  if (theme === 'dark') return 'light';
  if (theme === 'light') return 'dark';
  return scheme === 'dark' ? 'light' : 'dark';
}

export default function RootLayout() {
  const statusBarStyle = useStatusBarStyle();
  return (
    <SafeAreaProvider>
      <StoreProvider>
        <ToastProvider>
          <StatusBar style={statusBarStyle} />
          <Stack
            screenOptions={{
              headerShown: false,
              contentStyle: { backgroundColor: colors.bg },
            }}
          >
            <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
            <Stack.Screen name="product/[id]" options={{ headerShown: false }} />
            <Stack.Screen name="product/new" options={{ headerShown: false }} />
            <Stack.Screen name="product/edit" options={{ headerShown: false }} />
            <Stack.Screen name="settings" options={{ headerShown: false }} />
            <Stack.Screen name="import-prices" options={{ headerShown: false }} />
            <Stack.Screen name="quick-sale" options={{ headerShown: false }} />
          </Stack>
        </ToastProvider>
      </StoreProvider>
    </SafeAreaProvider>
  );
}
