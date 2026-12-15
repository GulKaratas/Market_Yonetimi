import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, {
  Circle,
  Defs,
  LinearGradient,
  Polyline,
  Rect,
  Stop,
  Text as SvgText,
} from 'react-native-svg';
import type { PriceHistoryEntry } from '../types';
import { colors, radius, spacing } from '../theme/theme';
import { formatDate } from '../utils/date';
import { formatTL } from '../utils/money';

interface PriceChartProps {
  data: PriceHistoryEntry[];
  width: number;
  height?: number;
}

const PAD_X = 14;
const PAD_TOP = 22;
const PAD_BOTTOM = 16;

export function PriceChart({ data, width, height = 150 }: PriceChartProps) {
  const chart = useMemo(() => {
    if (data.length === 0) return null;
    const values = data.map((d) => d.salePrice);
    const min = Math.min(...values);
    const max = Math.max(...values);
    const range = max - min || Math.max(1, max * 0.05);
    const lo = min - range * 0.15;
    const hi = max + range * 0.15;
    const innerWidth = Math.max(10, width - PAD_X * 2);
    const innerHeight = Math.max(10, height - PAD_TOP - PAD_BOTTOM);
    const points = data.map((entry, index) => {
      const x =
        data.length === 1
          ? width / 2
          : PAD_X + (index / (data.length - 1)) * innerWidth;
      const y =
        PAD_TOP +
        (1 - (entry.salePrice - lo) / (hi - lo)) * innerHeight;
      return { x, y, entry };
    });
    return { points, min, max };
  }, [data, width, height]);

  if (!chart) {
    return (
      <View style={[styles.empty, { height }]}>
        <Text style={styles.emptyText}>Fiyat geçmişi bulunmuyor</Text>
      </View>
    );
  }

  const { points } = chart;
  const linePoints = points.map((p) => `${p.x},${p.y}`).join(' ');
  const areaPoints =
    points.length > 1
      ? `${points[0].x},${height - PAD_BOTTOM} ${linePoints} ${points[points.length - 1].x},${height - PAD_BOTTOM}`
      : `${points[0].x},${height - PAD_BOTTOM} ${points[0].x},${points[0].y} ${points[0].x},${height - PAD_BOTTOM}`;
  const first = points[0];
  const last = points[points.length - 1];

  return (
    <View>
      <Svg width={width} height={height}>
        <Defs>
          <LinearGradient id="priceFill" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={colors.primary} stopOpacity={0.22} />
            <Stop offset="1" stopColor={colors.primary} stopOpacity={0.01} />
          </LinearGradient>
        </Defs>
        <Polyline points={areaPoints} fill="url(#priceFill)" stroke="none" />
        {points.length > 1 ? (
          <Polyline
            points={linePoints}
            fill="none"
            stroke={colors.primary}
            strokeWidth={2.5}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        ) : null}
        {points.map((point, index) => (
          <Circle
            key={`${point.entry.id}-${index}`}
            cx={point.x}
            cy={point.y}
            r={index === points.length - 1 ? 4.5 : 3}
            fill={colors.surface}
            stroke={colors.primary}
            strokeWidth={2.2}
          />
        ))}
        <SvgText
          x={Math.min(Math.max(first.x, 28), width - 28)}
          y={Math.max(12, first.y - 10)}
          fontSize="10"
          fontWeight="600"
          fill={colors.mutedDark}
          textAnchor="middle"
        >
          {formatTL(first.entry.salePrice)}
        </SvgText>
        {points.length > 1 ? (
          <>
            {(() => {
              const label = formatTL(last.entry.salePrice);
              const tipW = label.length * 7.2 + 18;
              const tipH = 24;
              const tipX = Math.min(
                Math.max(last.x - tipW / 2, 4),
                Math.max(4, width - tipW - 4),
              );
              const below = last.y < PAD_TOP + 30;
              const tipY = below ? last.y + 10 : last.y - tipH - 10;
              const textY = tipY + tipH / 2 + 4;
              return (
                <>
                  <Rect
                    x={tipX}
                    y={tipY}
                    width={tipW}
                    height={tipH}
                    rx={8}
                    fill={colors.darkTooltip}
                  />
                  <SvgText
                    x={tipX + tipW / 2}
                    y={textY}
                    fontSize="11"
                    fontWeight="700"
                    fill={colors.white}
                    textAnchor="middle"
                  >
                    {label}
                  </SvgText>
                </>
              );
            })()}
          </>
        ) : null}
      </Svg>
      <View style={styles.axisRow}>
        <Text style={styles.axisText}>{formatDate(first.entry.changedAt)}</Text>
        <Text style={styles.axisText}>{formatDate(last.entry.changedAt)}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  empty: {
    borderRadius: radius.md,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyText: { fontSize: 13, color: colors.mutedDark, fontWeight: '600' },
  axisRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.xs,
    marginTop: spacing.xs,
  },
  axisText: { fontSize: 11, color: colors.muted },
});