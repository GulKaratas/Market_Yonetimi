import { Tabs } from 'expo-router';
import {
  ArrowLeftRight,
  Home,
  Package,
  ScanBarcode,
  type LucideIcon,
} from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, radius, shadowFloating, spacing } from '../../src/theme/theme';

interface TabMeta {
  name: string;
  label: string;
  icon: LucideIcon;
  special?: boolean;
}

const TABS: TabMeta[] = [
  { name: 'index', label: 'Ana Sayfa', icon: Home },
  { name: 'products', label: 'Ürünlerim', icon: Package },
  { name: 'compare', label: 'Karşılaştırma', icon: ArrowLeftRight },
  { name: 'scan', label: 'Barkod', icon: ScanBarcode, special: true },
];

interface TabBarProps {
  state: { index: number; routes: { name: string; key: string }[] };
  emitter?: {
    emit: (event: {
      type: 'tabPress';
      target: string;
      canPreventDefault?: boolean;
    }) => { defaultPrevented?: boolean };
  };
  navigateToTab?: (name: string) => void;
  navigation?: {
    navigate: (name: string) => void;
    emit: (event: {
      type: 'tabPress';
      target: string;
      canPreventDefault?: boolean;
    }) => { defaultPrevented?: boolean };
  };
}

function CustomTabBar({ state, emitter, navigateToTab, navigation }: TabBarProps) {
  const insets = useSafeAreaInsets();
  return (
    <View
      style={[
        styles.host,
        { paddingBottom: Math.max(insets.bottom, spacing.sm) },
      ]}
      pointerEvents="box-none"
    >
      <View style={[styles.bar, shadowFloating]}>
        {state.routes.map((route, index) => {
          const meta = TABS.find((t) => t.name === route.name) ?? TABS[0];
          const Icon = meta.icon;
          const focused = state.index === index;
          const activeBg = 'transparent';
          const activeColor = colors.primaryDark;
          const idleBg = 'transparent';
          const idleColor = colors.muted;
          return (
            <Pressable
              key={route.key}
              onPress={() => {
                const emitFn = emitter?.emit ?? navigation?.emit;
                const event = emitFn?.({
                  type: 'tabPress',
                  target: route.key,
                  canPreventDefault: true,
                });
                if (!focused && !event?.defaultPrevented) {
                  if (navigateToTab) {
                    navigateToTab(route.name);
                  } else {
                    navigation?.navigate(route.name);
                  }
                }
              }}
              style={({ pressed }) => [
                styles.tabButton,
                {
                  backgroundColor: focused ? activeBg : idleBg,
                  opacity: pressed ? 0.85 : 1,
                  transform: [{ scale: pressed ? 0.96 : 1 }],
                },
              ]}
              accessibilityRole="button"
              accessibilityState={{ selected: focused }}
              accessibilityLabel={meta.label}
            >
              <Icon
                size={21}
                color={focused ? activeColor : idleColor}
                strokeWidth={focused ? 2.4 : 2.1}
              />
              <Text
                style={[
                  styles.tabLabel,
                  {
                    color: focused ? activeColor : idleColor,
                    fontWeight: focused ? '800' : '600',
                  },
                ]}
                numberOfLines={1}
              >
                {meta.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{ headerShown: false }}
      tabBar={(props) => <CustomTabBar {...(props as unknown as TabBarProps)} />}
    >
      <Tabs.Screen name="index" options={{ title: 'Ana Sayfa' }} />
      <Tabs.Screen name="products" options={{ title: 'Ürünlerim' }} />
      <Tabs.Screen name="compare" options={{ title: 'Karşılaştırma' }} />
      <Tabs.Screen name="scan" options={{ title: 'Barkod' }} />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  host: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
  },
  bar: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.xl,
    padding: spacing.xs,
    gap: spacing.xs,
  },
  tabButton: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    paddingVertical: 9,
    borderRadius: radius.lg,
  },
  tabLabel: { fontSize: 11.5, letterSpacing: -0.1 },
});