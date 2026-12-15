import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import type { ComponentType, ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, radius, shadowCard, spacing } from '../theme/theme';

export type IconComponent = ComponentType<{
  size?: number;
  color?: string;
  strokeWidth?: number;
}>;

export function Chip({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={[styles.chip, selected ? styles.chipSelected : styles.chipIdle]}
      accessibilityRole="button"
      accessibilityState={{ selected }}
    >
      <Text
        style={[
          styles.chipText,
          { color: selected ? colors.white : colors.inkSoft },
        ]}
        numberOfLines={1}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export function SectionHeader({
  title,
  subtitle,
  actionLabel,
  onAction,
}: {
  title: string;
  subtitle?: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <View style={styles.sectionHeader}>
      <View style={styles.flex1}>
        <Text style={styles.sectionTitle}>{title}</Text>
        {subtitle ? <Text style={styles.sectionSubtitle}>{subtitle}</Text> : null}
      </View>
      {actionLabel && onAction ? (
        <Pressable
          onPress={onAction}
          style={styles.sectionAction}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={actionLabel}
        >
          <Text style={styles.sectionActionText}>{actionLabel}</Text>
          <ChevronRight size={16} color={colors.primary} strokeWidth={2.4} />
        </Pressable>
      ) : null}
    </View>
  );
}

export function StatCard({
  icon: Icon,
  label,
  value,
  sub,
  tone = 'primary',
}: {
  icon: IconComponent;
  label: string;
  value: string;
  sub?: string;
  tone?: 'primary' | 'warning' | 'ink';
}) {
  const iconBg =
    tone === 'warning'
      ? colors.warningSoft
      : tone === 'ink'
        ? colors.surfaceMuted
        : colors.primarySoft;
  const iconColor =
    tone === 'warning' ? colors.warning : tone === 'ink' ? colors.inkSoft : colors.primary;
  return (
    <View style={[styles.statCard, shadowCard]}>
      <View style={[styles.statIconWrap, { backgroundColor: iconBg }]}>
        <Icon size={19} color={iconColor} strokeWidth={2.1} />
      </View>
      <Text style={styles.statValue} numberOfLines={1}>
        {value}
      </Text>
      <Text style={styles.statLabel} numberOfLines={1}>
        {label}
      </Text>
      {sub ? (
        <Text style={styles.statSub} numberOfLines={1}>
          {sub}
        </Text>
      ) : null}
    </View>
  );
}

export function CircleIconButton({
  icon: Icon,
  onPress,
  backgroundColor = colors.surface,
  color = colors.ink,
  size = 40,
  badge,
  accessibilityLabel,
}: {
  icon: IconComponent;
  onPress: () => void;
  backgroundColor?: string;
  color?: string;
  size?: number;
  badge?: number;
  accessibilityLabel: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.circleButton,
        shadowCard,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor,
          opacity: pressed ? 0.85 : 1,
          transform: [{ scale: pressed ? 0.96 : 1 }],
        },
      ]}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
    >
      <Icon size={size * 0.5} color={color} strokeWidth={2.1} />
      {badge !== undefined && badge > 0 ? (
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{badge > 9 ? '9+' : String(badge)}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

export function BackButton({ onPress }: { onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.circleButton,
        styles.backButton,
        { opacity: pressed ? 0.85 : 1, transform: [{ scale: pressed ? 0.96 : 1 }] },
      ]}
      accessibilityRole="button"
      accessibilityLabel="Geri dön"
    >
      <ChevronLeft size={22} color={colors.ink} strokeWidth={2.4} />
    </Pressable>
  );
}

export function ScreenTopBar({
  title,
  subtitle,
  left,
  right,
}: {
  title: string;
  subtitle?: string;
  left?: ReactNode;
  right?: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.topBar, { paddingTop: insets.top + spacing.sm }]}>
      <View style={styles.topBarSide}>{left}</View>
      <View style={styles.flex1Center}>
        <Text style={styles.topBarTitle} numberOfLines={1}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={styles.topBarSubtitle} numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      <View style={styles.topBarSideRight}>{right}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex1: { flex: 1 },
  flex1Center: { flex: 1, alignItems: 'center' },
  chip: {
    paddingHorizontal: spacing.lg,
    paddingVertical: 9,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  chipSelected: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipIdle: { backgroundColor: colors.surface, borderColor: colors.border },
  chipText: { fontSize: 13.5, fontWeight: '700' },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
  },
  sectionTitle: { fontSize: 17.5, fontWeight: '800', color: colors.ink, letterSpacing: -0.2 },
  sectionSubtitle: { fontSize: 13, color: colors.mutedDark, marginTop: 2 },
  sectionAction: { flexDirection: 'row', alignItems: 'center', gap: 2, paddingVertical: 4 },
  sectionActionText: { fontSize: 13.5, fontWeight: '700', color: colors.primaryDark },
  statCard: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: spacing.lg,
    paddingHorizontal: spacing.sm,
    alignItems: 'center',
  },
  statIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.sm,
  },
  statValue: { fontSize: 19, fontWeight: '800', color: colors.ink, letterSpacing: -0.3, textAlign: 'center' },
  statLabel: { fontSize: 12, color: colors.mutedDark, marginTop: 3, fontWeight: '600', textAlign: 'center' },
  statSub: { fontSize: 11, color: colors.muted, marginTop: 1, textAlign: 'center' },
  circleButton: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.surface,
  },
  badge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: colors.danger,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
    borderWidth: 2,
    borderColor: colors.surface,
  },
  badgeText: { fontSize: 10, fontWeight: '800', color: colors.white },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
  },
  topBarSide: { width: 44, alignItems: 'flex-start' },
  topBarSideRight: { width: 44, alignItems: 'flex-end' },
  topBarTitle: { fontSize: 17, fontWeight: '700', color: colors.ink, textAlign: 'center' },
  topBarSubtitle: { fontSize: 12, color: colors.mutedDark, marginTop: 1, textAlign: 'center' },
});