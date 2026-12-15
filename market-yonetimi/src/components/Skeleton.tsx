import { useEffect, useRef } from 'react';
import { Animated, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { colors, radius, spacing } from '../theme/theme';

export function usePulse() {
  const value = useRef(new Animated.Value(0.45)).current;
  useEffect(() => {
    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(value, { toValue: 0.9, duration: 700, useNativeDriver: true }),
        Animated.timing(value, { toValue: 0.45, duration: 700, useNativeDriver: true }),
      ]),
    );
    animation.start();
    return () => animation.stop();
  }, [value]);
  return value;
}

export function SkeletonBlock({
  width,
  height,
  borderRadius = radius.sm,
  style,
  opacity,
}: {
  width?: number | `${number}%`;
  height: number;
  borderRadius?: number;
  style?: StyleProp<ViewStyle>;
  opacity: Animated.Value;
}) {
  return (
    <Animated.View
      style={[
        { width, height, borderRadius, backgroundColor: colors.border, opacity },
        style,
      ]}
    />
  );
}

export function ProductGridSkeleton({ opacity }: { opacity: Animated.Value }) {
  return (
    <View style={styles.gridRow}>
      {[0, 1].map((index) => (
        <View key={index} style={styles.gridCard}>
          <SkeletonBlock width="100%" height={104} borderRadius={radius.md} opacity={opacity} />
          <SkeletonBlock width="85%" height={13} opacity={opacity} style={styles.line} />
          <SkeletonBlock width="55%" height={11} opacity={opacity} style={styles.lineSm} />
          <SkeletonBlock width="65%" height={16} opacity={opacity} style={styles.line} />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  gridRow: { flexDirection: 'row', gap: spacing.md, marginBottom: spacing.md },
  gridCard: {
    flex: 1,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: spacing.sm,
  },
  line: { marginTop: spacing.sm },
  lineSm: { marginTop: spacing.xs },
});