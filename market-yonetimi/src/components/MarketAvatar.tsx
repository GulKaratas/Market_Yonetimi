import { StyleSheet, Text, View } from 'react-native';
import { getMarketVisual } from '../data/markets';
import { initialsOf } from '../utils/text';

export function MarketAvatar({
  marketName,
  size = 40,
  ours = false,
}: {
  marketName: string;
  size?: number;
  ours?: boolean;
}) {
  const visual = ours
    ? { color: '#16A34A', initials: initialsOf(marketName) }
    : getMarketVisual(marketName);
  return (
    <View
      style={[
        styles.base,
        {
          width: size,
          height: size,
          borderRadius: Math.max(8, size * 0.28),
          backgroundColor: visual.color,
        },
      ]}
    >
      <Text
        style={[styles.text, { fontSize: Math.max(11, size * 0.38) }]}
        numberOfLines={1}
      >
        {visual.initials}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  base: { alignItems: 'center', justifyContent: 'center' },
  text: { fontWeight: '800', color: '#FFFFFF', letterSpacing: 0.2 },
});