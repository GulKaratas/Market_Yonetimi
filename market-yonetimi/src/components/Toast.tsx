import { AlertTriangle, CheckCircle2, Info } from 'lucide-react-native';
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import { colors, radius, shadowFloating, spacing } from '../theme/theme';

type ToastTone = 'success' | 'info' | 'warning' | 'error';

interface ToastState {
  id: number;
  message: string;
  tone: ToastTone;
}

type ShowToast = (message: string, tone?: ToastTone) => void;

const ToastContext = createContext<ShowToast | null>(null);

const TONE_CONFIG: Record<
  ToastTone,
  { bg: string; fg: string; Icon: typeof CheckCircle2 }
> = {
  success: { bg: colors.primarySoft, fg: colors.primaryDark, Icon: CheckCircle2 },
  info: { bg: colors.surfaceMuted, fg: colors.inkSoft, Icon: Info },
  warning: { bg: colors.warningSoft, fg: colors.warning, Icon: AlertTriangle },
  error: { bg: colors.dangerSoft, fg: colors.danger, Icon: AlertTriangle },
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<ToastState | null>(null);
  const opacity = useRef(new Animated.Value(0)).current;
  const translateY = useRef(new Animated.Value(12)).current;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback<ShowToast>(
    (message, tone = 'success') => {
      if (timer.current) clearTimeout(timer.current);
      setToast({ id: Date.now(), message, tone });
      Animated.parallel([
        Animated.timing(opacity, {
          toValue: 1,
          duration: 220,
          useNativeDriver: true,
        }),
        Animated.timing(translateY, {
          toValue: 0,
          duration: 220,
          useNativeDriver: true,
        }),
      ]).start();
      timer.current = setTimeout(() => {
        Animated.parallel([
          Animated.timing(opacity, {
            toValue: 0,
            duration: 200,
            useNativeDriver: true,
          }),
          Animated.timing(translateY, {
            toValue: 10,
            duration: 200,
            useNativeDriver: true,
          }),
        ]).start(() => setToast(null));
      }, 2600);
    },
    [opacity, translateY],
  );

  const value = useMemo(() => showToast, [showToast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      {toast ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.host,
            { opacity, transform: [{ translateY }] },
          ]}
        >
          <ToastCard toast={toast} />
        </Animated.View>
      ) : null}
    </ToastContext.Provider>
  );
}

function ToastCard({ toast }: { toast: ToastState }) {
  const config = TONE_CONFIG[toast.tone];
  const Icon = config.Icon;
  return (
    <View style={[styles.card, shadowFloating]}>
      <View style={[styles.iconWrap, { backgroundColor: config.bg }]}>
        <Icon size={18} color={config.fg} strokeWidth={2.2} />
      </View>
      <Text style={styles.message} numberOfLines={2}>
        {toast.message}
      </Text>
    </View>
  );
}

export function useToast(): ShowToast {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast yalnızca ToastProvider içinde kullanılabilir');
  return ctx;
}

const styles = StyleSheet.create({
  host: {
    position: 'absolute',
    left: spacing.lg,
    right: spacing.lg,
    bottom: 128,
    alignItems: 'center',
    zIndex: 999,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: spacing.sm,
    paddingLeft: spacing.sm,
    paddingRight: spacing.lg,
    maxWidth: '100%',
  },
  iconWrap: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.sm,
  },
  message: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.ink,
    flexShrink: 1,
  },
});