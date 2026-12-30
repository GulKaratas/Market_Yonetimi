import { router, useFocusEffect } from 'expo-router';
import {
  Check,
  Minus,
  Plus,
  ScanBarcode,
  ShoppingBasket,
  Trash2,
} from 'lucide-react-native';
import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BackButton, SectionHeader } from '../src/components/primitives';
import { ProductImage } from '../src/components/ProductImage';
import { useToast } from '../src/components/Toast';
import { recordCloudSale } from '../src/services/cloud/supabaseService';
import { filterProducts } from '../src/services/productService';
import {
  sqliteGetProductById,
  sqliteRecordSale,
} from '../src/services/storage/sqliteStorage';
import { consumePickedBarcode } from '../src/store/scanHandoff';
import { useStore } from '../src/store/StoreContext';
import { colors, radius, shadowCard, spacing } from '../src/theme/theme';
import { formatAmount, formatTL, round2 } from '../src/utils/money';
import { normalizeBarcode } from '../src/utils/text';

type CartLine = { productId: string; quantity: number };

export default function QuickSaleScreen() {
  const insets = useSafeAreaInsets();
  const { products, findByBarcode, refresh, hydrated } = useStore();
  const toast = useToast();
  const [query, setQuery] = useState('');
  const [barcodeInput, setBarcodeInput] = useState('');
  const [cart, setCart] = useState<CartLine[]>([]);
  const [completing, setCompleting] = useState(false);

  const addToCart = useCallback(
    (productId: string) => {
      setCart((prev) => {
        const existing = prev.find((line) => line.productId === productId);
        if (existing) {
          return prev.map((line) =>
            line.productId === productId
              ? { ...line, quantity: line.quantity + 1 }
              : line,
          );
        }
        return [...prev, { productId, quantity: 1 }];
      });
    },
    [],
  );

  const addByBarcode = useCallback(
    (raw: string) => {
      const code = normalizeBarcode(raw);
      if (!code) return;
      const found = findByBarcode(code);
      if (!found) {
        toast(`Barkod bulunamadı: ${code}`, 'warning');
        return;
      }
      addToCart(found.id);
      toast(`${found.name} sepete eklendi`);
    },
    [addToCart, findByBarcode, toast],
  );

  useFocusEffect(
    useCallback(() => {
      const picked = consumePickedBarcode();
      if (picked) addByBarcode(picked);
    }, [addByBarcode]),
  );

  const searchResults = useMemo(() => {
    if (!query.trim()) return [];
    return filterProducts(products, { query, category: 'Tümü', brand: 'Tümü' }).slice(0, 8);
  }, [products, query]);

  const cartDetailed = useMemo(
    () =>
      cart
        .map((line) => {
          const product = products.find((p) => p.id === line.productId);
          return product ? { product, quantity: line.quantity } : null;
        })
        .filter((line): line is NonNullable<typeof line> => line !== null),
    [cart, products],
  );

  const totals = useMemo(() => {
    let amount = 0;
    let cost = 0;
    let count = 0;
    for (const line of cartDetailed) {
      amount += line.quantity * line.product.salePrice;
      cost += line.quantity * line.product.purchasePrice;
      count += line.quantity;
    }
    amount = round2(amount);
    cost = round2(cost);
    return { amount, cost, profit: round2(amount - cost), count };
  }, [cartDetailed]);

  const changeQty = (productId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((line) =>
          line.productId === productId
            ? { ...line, quantity: line.quantity + delta }
            : line,
        )
        .filter((line) => line.quantity > 0),
    );
  };

  const removeLine = (productId: string) => {
    setCart((prev) => prev.filter((line) => line.productId !== productId));
  };

  const handleComplete = async () => {
    if (completing || cartDetailed.length === 0) return;
    setCompleting(true);
    try {
      const result = await sqliteRecordSale(
        cartDetailed.map((line) => ({
          productId: line.product.id,
          quantity: line.quantity,
        })),
      );
      const updatedProducts = (
        await Promise.all(
          cartDetailed.map((line) => sqliteGetProductById(line.product.id).catch(() => null)),
        )
      ).filter((p): p is NonNullable<typeof p> => p !== null);
      const saleItems = cartDetailed.map((line, idx) => ({
        id: `${result.sale.id}-${idx + 1}`,
        saleId: result.sale.id,
        productId: line.product.id,
        productName: line.product.name,
        barcode: line.product.barcode,
        quantity: line.quantity,
        unitPrice: line.product.salePrice,
        unitCost: line.product.purchasePrice,
        lineTotal: round2(line.quantity * line.product.salePrice),
      }));
      void recordCloudSale(result.sale, saleItems, updatedProducts).catch((err) =>
        console.warn('Satış buluta eşitlenemedi:', err),
      );
      await refresh();
      setCart([]);
      setQuery('');
      setBarcodeInput('');
      toast(
        `Satış tamamlandı: ${formatTL(result.sale.totalAmount)}`,
        'success',
      );
      for (const warning of result.warnings) {
        toast(warning, 'warning');
      }
    } catch (error) {
      console.warn('Satış tamamlanamadı:', error);
      toast(
        error instanceof Error ? error.message : 'Satış tamamlanamadı. Tekrar dene.',
        'error',
      );
    } finally {
      setCompleting(false);
    }
  };

  return (
    <View style={[styles.screen, { paddingTop: insets.top + spacing.sm }]}>
      <View style={styles.header}>
        <BackButton
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)'))}
        />
        <Text style={styles.headerTitle}>Hızlı Satış / Kasa</Text>
        <View style={styles.headerSpacer} />
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.scanRow}>
          <TextInput
            value={barcodeInput}
            onChangeText={(t) => setBarcodeInput(t.replace(/[^\d]/g, ''))}
            placeholder="Barkodu yaz veya kamerayla oku"
            placeholderTextColor={colors.muted}
            style={styles.barcodeInput}
            keyboardType="numeric"
            returnKeyType="search"
            onSubmitEditing={() => {
              addByBarcode(barcodeInput);
              setBarcodeInput('');
            }}
            accessibilityLabel="Barkod girişi"
          />
          <Pressable
            onPress={() => {
              addByBarcode(barcodeInput);
              setBarcodeInput('');
            }}
            style={({ pressed }) => [styles.addButton, { opacity: pressed ? 0.9 : 1 }]}
            accessibilityRole="button"
            accessibilityLabel="Barkodu sepete ekle"
          >
            <Plus size={18} color={colors.white} strokeWidth={2.4} />
            <Text style={styles.addButtonText}>Ekle</Text>
          </Pressable>
        </View>
        <Pressable
          onPress={() => router.push({ pathname: '/(tabs)/scan', params: { mode: 'sale' } })}
          style={({ pressed }) => [styles.cameraButton, { opacity: pressed ? 0.92 : 1 }]}
          accessibilityRole="button"
          accessibilityLabel="Kamerayla barkod okut"
        >
          <ScanBarcode size={22} color={colors.white} strokeWidth={2.1} />
          <Text style={styles.cameraButtonText}>Kamerayla Barkod Oku</Text>
        </Pressable>

        <View style={styles.sectionGap}>
          <SectionHeader title="Ürün Ara" subtitle="Ürüne dokun, sepete eklensin" />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Ürün, marka veya barkod ara…"
            placeholderTextColor={colors.muted}
            style={styles.searchInput}
            autoCorrect={false}
            autoCapitalize="none"
            accessibilityLabel="Ürün arama"
          />
          {query.trim().length > 0 ? (
            <View style={[styles.resultsCard, shadowCard]}>
              {searchResults.length > 0 ? (
                searchResults.map((product) => (
                  <Pressable
                    key={product.id}
                    onPress={() => {
                      addToCart(product.id);
                      toast(`${product.name} sepete eklendi`);
                    }}
                    style={({ pressed }) => [
                      styles.resultRow,
                      { opacity: pressed ? 0.85 : 1 },
                    ]}
                    accessibilityRole="button"
                    accessibilityLabel={`${product.name} sepete ekle`}
                  >
                    <ProductImage
                      uri={product.imageUrl}
                      width={44}
                      height={44}
                      borderRadius={radius.sm}
                      iconSize={18}
                    />
                    <View style={styles.flex1}>
                      <Text style={styles.resultName} numberOfLines={1}>
                        {product.name}
                      </Text>
                      <Text style={styles.resultMeta} numberOfLines={1}>
                        {product.barcode} • Stok: {formatAmount(product.stockQuantity)}
                      </Text>
                    </View>
                    <Text style={styles.resultPrice}>{formatTL(product.salePrice)}</Text>
                  </Pressable>
                ))
              ) : (
                <Text style={styles.noResult}>Eşleşen ürün bulunamadı.</Text>
              )}
            </View>
          ) : null}
        </View>

        <View style={styles.sectionGap}>
          <SectionHeader title="Sepet" subtitle={`${totals.count} ürün`} />
          {cartDetailed.length === 0 ? (
            <View style={[styles.emptyCard, shadowCard]}>
              <View style={styles.emptyIconWrap}>
                <ShoppingBasket size={26} color={colors.primary} strokeWidth={1.9} />
              </View>
              <Text style={styles.emptyTitle}>Sepet boş</Text>
              <Text style={styles.emptyDesc}>
                {!hydrated
                  ? 'Ürünler yükleniyor…'
                  : 'Barkod okutarak veya ürün arayarak sepete ürün ekle.'}
              </Text>
            </View>
          ) : (
            <View style={[styles.cartCard, shadowCard]}>
              {cartDetailed.map((line, index) => {
                const lineTotal = round2(line.quantity * line.product.salePrice);
                const lineProfit = round2(
                  line.quantity * (line.product.salePrice - line.product.purchasePrice),
                );
                return (
                  <View
                    key={line.product.id}
                    style={[styles.cartRow, index > 0 && styles.cartRowBorder]}
                  >
                    <ProductImage
                      uri={line.product.imageUrl}
                      width={52}
                      height={52}
                      borderRadius={radius.sm}
                      iconSize={20}
                    />
                    <View style={styles.flex1}>
                      <Text style={styles.cartName} numberOfLines={2}>
                        {line.product.name}
                      </Text>
                      <Text style={styles.cartMeta}>
                        {formatTL(line.product.salePrice)} • Kâr {formatTL(lineProfit)}
                      </Text>
                      <View style={styles.qtyRow}>
                        <Pressable
                          onPress={() => changeQty(line.product.id, -1)}
                          style={({ pressed }) => [
                            styles.qtyButton,
                            { opacity: pressed ? 0.85 : 1 },
                          ]}
                          accessibilityRole="button"
                          accessibilityLabel="Adedi azalt"
                        >
                          <Minus size={17} color={colors.primaryDark} strokeWidth={2.4} />
                        </Pressable>
                        <Text style={styles.qtyText}>{formatAmount(line.quantity)}</Text>
                        <Pressable
                          onPress={() => changeQty(line.product.id, 1)}
                          style={({ pressed }) => [
                            styles.qtyButton,
                            { opacity: pressed ? 0.85 : 1 },
                          ]}
                          accessibilityRole="button"
                          accessibilityLabel="Adedi artır"
                        >
                          <Plus size={17} color={colors.primaryDark} strokeWidth={2.4} />
                        </Pressable>
                        <Pressable
                          onPress={() => removeLine(line.product.id)}
                          style={({ pressed }) => [
                            styles.deleteButton,
                            { opacity: pressed ? 0.85 : 1 },
                          ]}
                          accessibilityRole="button"
                          accessibilityLabel="Satırı sil"
                        >
                          <Trash2 size={17} color={colors.danger} strokeWidth={2.1} />
                        </Pressable>
                      </View>
                    </View>
                    <Text style={styles.lineTotal}>{formatTL(lineTotal)}</Text>
                  </View>
                );
              })}
            </View>
          )}
        </View>

        {cartDetailed.length > 0 ? (
          <View style={[styles.totalsCard, shadowCard]}>
            <View style={styles.totalRow}>
              <Text style={styles.totalLabel}>Toplam Tutar</Text>
              <Text style={styles.totalValue}>{formatTL(totals.amount)}</Text>
            </View>
            <View style={styles.totalRow}>
              <Text style={styles.totalLabel}>Tahmini Kâr</Text>
              <Text
                style={[
                  styles.profitValue,
                  { color: totals.profit < 0 ? colors.danger : colors.success },
                ]}
              >
                {formatTL(totals.profit)}
              </Text>
            </View>
            <Pressable
              onPress={() => void handleComplete()}
              disabled={completing}
              style={({ pressed }) => [
                styles.completeButton,
                {
                  opacity: completing ? 0.65 : pressed ? 0.92 : 1,
                  transform: [{ scale: pressed ? 0.985 : 1 }],
                },
              ]}
              accessibilityRole="button"
              accessibilityLabel="Satışı tamamla"
            >
              {completing ? (
                <ActivityIndicator size="small" color={colors.white} />
              ) : (
                <Check size={20} color={colors.white} strokeWidth={2.4} />
              )}
              <Text style={styles.completeButtonText}>
                {completing ? 'Kaydediliyor…' : 'Satışı Tamamla'}
              </Text>
            </Pressable>
            <Text style={styles.completeHint}>
              Satış kaydedilir ve stoktan düşülür.
            </Text>
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  flex1: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
  },
  headerTitle: { fontSize: 19, fontWeight: '800', color: colors.ink },
  headerSpacer: { width: 40 },
  content: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xxxl },
  sectionGap: { marginTop: spacing.xxl },
  scanRow: { flexDirection: 'row', gap: spacing.sm, alignItems: 'center' },
  barcodeInput: {
    flex: 1,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    height: 54,
    paddingHorizontal: spacing.md,
    fontSize: 16,
    color: colors.ink,
  },
  addButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    height: 54,
    paddingHorizontal: spacing.lg,
    justifyContent: 'center',
  },
  addButtonText: { color: colors.white, fontSize: 15, fontWeight: '800' },
  cameraButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    backgroundColor: colors.primaryDark,
    borderRadius: radius.md,
    paddingVertical: 14,
    marginTop: spacing.sm,
  },
  cameraButtonText: { color: colors.white, fontSize: 15.5, fontWeight: '800' },
  searchInput: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.pill,
    height: 52,
    paddingHorizontal: spacing.lg,
    fontSize: 15.5,
    color: colors.ink,
    marginBottom: spacing.md,
  },
  resultsCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: spacing.sm,
  },
  resultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.sm,
    minHeight: 56,
  },
  resultName: { fontSize: 14.5, fontWeight: '700', color: colors.ink },
  resultMeta: { fontSize: 12, color: colors.mutedDark, marginTop: 2 },
  resultPrice: { fontSize: 14.5, fontWeight: '800', color: colors.primaryDark },
  noResult: { fontSize: 13.5, color: colors.mutedDark, padding: spacing.md, textAlign: 'center' },
  emptyCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: spacing.xl,
    alignItems: 'center',
  },
  emptyIconWrap: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
  },
  emptyTitle: { fontSize: 16, fontWeight: '800', color: colors.ink },
  emptyDesc: { fontSize: 13.5, color: colors.mutedDark, marginTop: 4, textAlign: 'center' },
  cartCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.md,
    overflow: 'hidden',
  },
  cartRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
  },
  cartRowBorder: { borderTopWidth: 1, borderTopColor: colors.border },
  cartName: { fontSize: 14.5, fontWeight: '700', color: colors.ink, lineHeight: 19 },
  cartMeta: { fontSize: 12.5, color: colors.mutedDark, marginTop: 2 },
  qtyRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.sm },
  qtyButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleteButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.dangerSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: spacing.sm,
  },
  qtyText: { fontSize: 16, fontWeight: '800', color: colors.ink, minWidth: 28, textAlign: 'center' },
  lineTotal: { fontSize: 15, fontWeight: '800', color: colors.primaryDark },
  totalsCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: spacing.lg,
    marginTop: spacing.lg,
  },
  totalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.xs,
  },
  totalLabel: { fontSize: 14.5, color: colors.mutedDark, fontWeight: '600' },
  totalValue: { fontSize: 18, fontWeight: '800', color: colors.ink },
  profitValue: { fontSize: 16, fontWeight: '800' },
  completeButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    paddingVertical: 15,
    marginTop: spacing.md,
  },
  completeButtonText: { color: colors.white, fontSize: 16, fontWeight: '800' },
  completeHint: { fontSize: 12.5, color: colors.muted, marginTop: spacing.sm, textAlign: 'center' },
});
