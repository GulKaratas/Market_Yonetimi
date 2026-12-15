import { Boxes, ChevronRight } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { MarketPrice, Product } from '../types';
import { colors, radius, shadowCard, spacing } from '../theme/theme';
import { calcProfit, formatAmount, formatPercent, formatTL } from '../utils/money';
import { MarketPriceBadges } from './MarketPriceBadges';
import { ProductImage } from './ProductImage';

function MarginBadge({ product }: { product: Product }) {
  const profit = calcProfit(product.purchasePrice, product.salePrice);
  if (profit.ratePercent === null) return null;
  const negative = profit.amount < 0;
  return (
    <View
      style={[
        styles.marginBadge,
        { backgroundColor: negative ? colors.dangerSoft : colors.successSoft },
      ]}
    >
      <Text
        style={[
          styles.marginBadgeText,
          { color: negative ? colors.danger : colors.success },
        ]}
      >
        {formatPercent(profit.ratePercent)}
      </Text>
    </View>
  );
}

export function ProductGridCard({
  product,
  onPress,
  competitorPrices,
}: {
  product: Product;
  onPress: () => void;
  competitorPrices?: MarketPrice[] | null;
}) {
  const lowStock = product.stockQuantity <= 5;
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.gridCard,
        shadowCard,
        { opacity: pressed ? 0.92 : 1, transform: [{ scale: pressed ? 0.985 : 1 }] },
      ]}
      accessibilityRole="button"
      accessibilityLabel={`${product.name}, ${formatTL(product.salePrice)}`}
    >
      <View>
        <ProductImage
          uri={product.imageUrl}
          name={product.name}
          category={product.category}
          height={112}
          borderRadius={radius.md}
          iconSize={28}
        />
        <View style={styles.marginBadgeWrap}>
          <MarginBadge product={product} />
        </View>
      </View>
      <Text style={styles.gridName} numberOfLines={2}>
        {product.name}
      </Text>
      <Text style={styles.gridBrand} numberOfLines={1}>
        {product.brand || product.category}
        {product.unit ? ` • ${product.unit}` : ''}
      </Text>
      <View style={styles.gridPriceRow}>
        <Text style={styles.gridPrice}>{formatTL(product.salePrice)}</Text>
        <View
          style={[
            styles.stockBadge,
            lowStock && styles.stockBadgeLow,
          ]}
        >
          <Boxes size={11} color={lowStock ? colors.danger : colors.primaryDark} strokeWidth={2.2} />
          <Text
            style={[
              styles.stockBadgeText,
              lowStock && styles.stockBadgeTextLow,
            ]}
          >
            Stok: {formatAmount(product.stockQuantity)}
          </Text>
        </View>
      </View>
      <MarketPriceBadges product={product} prices={competitorPrices} />
    </Pressable>
  );
}

export function ProductListCard({
  product,
  onPress,
  competitorPrices,
}: {
  product: Product;
  onPress: () => void;
  competitorPrices?: MarketPrice[] | null;
}) {
  const lowStock = product.stockQuantity <= 5;
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.listCard,
        shadowCard,
        { opacity: pressed ? 0.92 : 1, transform: [{ scale: pressed ? 0.99 : 1 }] },
      ]}
      accessibilityRole="button"
      accessibilityLabel={`${product.name}, ${formatTL(product.salePrice)}`}
    >
      <ProductImage
        uri={product.imageUrl}
        name={product.name}
        category={product.category}
        width={56}
        height={64}
        borderRadius={radius.md}
        iconSize={22}
      />
      <View style={styles.listMiddle}>
        <Text style={styles.listName} numberOfLines={1}>
          {product.name}
        </Text>
        <Text style={styles.listMeta} numberOfLines={1}>
          {product.brand || product.category}
          {product.unit ? ` • ${product.unit}` : ''}
        </Text>
        <Text style={styles.listBarcode} numberOfLines={1}>
          {product.barcode}
        </Text>
        <View style={styles.stockRow}>
          <Boxes size={12} color={lowStock ? colors.danger : colors.primary} strokeWidth={2.2} />
          <Text style={[styles.stockText, lowStock && styles.stockTextLow]}>
            Stok: {formatAmount(product.stockQuantity)} {product.unit}
          </Text>
        </View>
        <MarketPriceBadges product={product} prices={competitorPrices} />
      </View>
      <View style={styles.listRight}>
        <Text style={styles.listPrice}>{formatTL(product.salePrice)}</Text>
        <MarginBadge product={product} />
      </View>
      <ChevronRight size={18} color={colors.muted} strokeWidth={2.2} />
    </Pressable>
  );
}

export function ProductMiniCard({
  product,
  onPress,
  competitorPrices,
}: {
  product: Product;
  onPress: () => void;
  competitorPrices?: MarketPrice[] | null;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.miniCard,
        shadowCard,
        { opacity: pressed ? 0.92 : 1, transform: [{ scale: pressed ? 0.98 : 1 }] },
      ]}
      accessibilityRole="button"
      accessibilityLabel={product.name}
    >
      <ProductImage
        uri={product.imageUrl}
        name={product.name}
        category={product.category}
        height={92}
        borderRadius={radius.md}
        iconSize={24}
      />
      <Text style={styles.miniName} numberOfLines={2}>
        {product.name}
      </Text>
      <Text style={styles.miniUnit} numberOfLines={1}>
        {product.unit || product.category}
      </Text>
      <Text style={styles.miniPrice}>{formatTL(product.salePrice)}</Text>
      <MarketPriceBadges product={product} prices={competitorPrices} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  gridCard: {
    flex: 1,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: spacing.sm,
  },
  marginBadgeWrap: { position: 'absolute', top: spacing.sm, right: spacing.sm },
  marginBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.pill,
  },
  marginBadgeText: { fontSize: 11, fontWeight: '800' },
  gridName: {
    fontSize: 14.5,
    fontWeight: '700',
    color: colors.ink,
    marginTop: spacing.md,
    lineHeight: 19,
    minHeight: 38,
  },
  gridBrand: { fontSize: 12.5, color: colors.mutedDark, marginTop: 2 },
  gridPriceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  gridPrice: { fontSize: 17, fontWeight: '800', color: colors.ink, letterSpacing: -0.2 },
  stockBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.primarySoft,
    borderRadius: radius.pill,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  stockBadgeLow: { backgroundColor: colors.dangerSoft },
  stockBadgeText: { fontSize: 11, fontWeight: '700', color: colors.primaryDark },
  stockBadgeTextLow: { color: colors.danger },
  listCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: spacing.md,
  },
  listMiddle: { flex: 1 },
  listName: { fontSize: 15, fontWeight: '700', color: colors.ink },
  listMeta: { fontSize: 12.5, color: colors.mutedDark, marginTop: 2 },
  listBarcode: { fontSize: 11.5, color: colors.muted, marginTop: 2, letterSpacing: 0.4 },
  stockRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: spacing.xs },
  stockText: { fontSize: 12, color: colors.mutedDark, fontWeight: '600' },
  stockTextLow: { color: colors.danger },
  listRight: { alignItems: 'flex-end', gap: 5 },
  listPrice: { fontSize: 17, fontWeight: '800', color: colors.ink, letterSpacing: -0.2 },
  miniCard: {
    width: 148,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: spacing.sm,
  },
  miniName: {
    fontSize: 13.5,
    fontWeight: '700',
    color: colors.ink,
    marginTop: spacing.sm,
    lineHeight: 18,
    minHeight: 36,
  },
  miniUnit: { fontSize: 12, color: colors.mutedDark, marginTop: 2 },
  miniPrice: { fontSize: 15.5, fontWeight: '800', color: colors.ink, marginTop: 4 },
});
