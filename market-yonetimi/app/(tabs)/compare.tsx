import { router, useLocalSearchParams } from 'expo-router';
import {
  Check,
  Info,
  RefreshCw,
  Share2,
  Store,
  Trophy,
} from 'lucide-react-native';
import { useEffect, useMemo, useState } from 'react';
import {
  Keyboard,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { EmptyState } from '../../src/components/EmptyState';
import { MarketAvatar } from '../../src/components/MarketAvatar';
import { ProductImage } from '../../src/components/ProductImage';
import { CircleIconButton } from '../../src/components/primitives';
import { SearchBar } from '../../src/components/SearchBar';
import { SkeletonBlock, usePulse } from '../../src/components/Skeleton';
import { useToast } from '../../src/components/Toast';
import { fetchComparison } from '../../src/services/marketPriceService';
import { isMockMode } from '../../src/config/environment';
import type { ComparisonRow, PriceComparison } from '../../src/types';
import { filterProducts } from '../../src/services/productService';
import { useStore } from '../../src/store/StoreContext';
import { TAB_BAR_HEIGHT, colors, radius, shadowCard, spacing } from '../../src/theme/theme';
import { formatDateTime, relativeTimeTr } from '../../src/utils/date';
import { formatTL } from '../../src/utils/money';

export default function CompareScreen() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ productId?: string }>();
  const { products, marketName, hydrated } = useStore();
  const toast = useToast();
  const pulse = usePulse();

  const [selectedId, setSelectedId] = useState<string | null>(params.productId ?? null);
  const [query, setQuery] = useState('');
  const [comparison, setComparison] = useState<PriceComparison | null>(null);
  const [loading, setLoading] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    if (params.productId) setSelectedId(params.productId);
  }, [params.productId]);

  useEffect(() => {
    if (!selectedId && products.length > 0) {
      const valid = params.productId && products.some((p) => p.id === params.productId);
      setSelectedId(valid ? params.productId! : products[0].id);
    }
  }, [products, selectedId, params.productId]);

  const selected = useMemo(
    () => products.find((p) => p.id === selectedId) ?? products[0],
    [products, selectedId],
  );

  useEffect(() => {
    if (!selected) return;
    let cancelled = false;
    setLoading(true);
    fetchComparison(selected, marketName)
      .then((data) => {
        if (!cancelled) {
          setComparison(data);
          setLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setComparison(null);
          setLoading(false);
          toast('Fiyatlar alınamadı. Tekrar dene.', 'error');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [selected, marketName, refreshTick]);

  const results = useMemo(() => {
    if (!query.trim()) return [];
    return filterProducts(products, { query, category: 'Tümü', brand: 'Tümü' }).slice(0, 7);
  }, [products, query]);

  const selectProduct = (id: string) => {
    setSelectedId(id);
    setQuery('');
    Keyboard.dismiss();
  };

  const handleShare = async () => {
    if (!selected || !comparison) {
      toast('Paylaşılacak karşılaştırma henüz yüklenmedi', 'warning');
      return;
    }
    const lines = [
      `${selected.name} — Fiyat Karşılaştırması`,
      ``,
      `Bizde (${marketName}): ${formatTL(comparison.ourPrice)}`,
      `En ucuz: ${comparison.cheapest.marketName} — ${formatTL(comparison.cheapest.price)}`,
      comparison.ourIsCheapest
        ? 'Biz en ucuz fiyatı sunuyoruz.'
        : `Aradaki fark: ${formatTL(comparison.diffToCheapest)}`,
      ``,
      'Market fiyatları:',
      ...[...comparison.rows]
        .sort((a, b) => a.price - b.price)
        .map((row) => `- ${row.marketName}: ${formatTL(row.price)}`),
    ];
    try {
      const result = await Share.share({
        title: 'Fiyat Karşılaştırması',
        message: lines.join('\n'),
      });
      if (result.action !== Share.dismissedAction) {
        toast('Karşılaştırma paylaşıldı');
      }
    } catch (error) {
      console.warn('Paylaşım başarısız:', error);
      toast('Paylaşılamadı. Tekrar dene.', 'error');
    }
  };

  const handleRefresh = () => {
    setRefreshTick((t) => t + 1);
    toast(isMockMode ? 'Fiyatlar yenilendi (demo verisi)' : 'Fiyatlar yenilendi', 'info');
  };

  const diffPercent =
    comparison && comparison.cheapest.price > 0
      ? (comparison.diffToCheapest / comparison.cheapest.price) * 100
      : 0;

  const lastUpdatedIso = comparison
    ? ([...comparison.rows].map((r) => r.lastUpdated).sort().pop() ??
      new Date().toISOString())
    : null;
  const lastUpdatedText = lastUpdatedIso
    ? `${formatDateTime(lastUpdatedIso)} (${relativeTimeTr(lastUpdatedIso)})`
    : '';

  return (
    <View style={[styles.screen, { paddingTop: insets.top + spacing.sm }]}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: TAB_BAR_HEIGHT + 28 }]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.headerRow}>
          <View style={styles.flex1}>
            <Text style={styles.title}>Fiyat Karşılaştırma</Text>
            <Text style={styles.subtitle}>Diğer marketlerdeki güncel fiyatlar</Text>
          </View>
          <CircleIconButton
            icon={Share2}
            onPress={() => void handleShare()}
            backgroundColor={colors.surface}
            accessibilityLabel="Karşılaştırmayı paylaş"
          />
          <CircleIconButton
            icon={RefreshCw}
            onPress={handleRefresh}
            backgroundColor={colors.surface}
            accessibilityLabel="Fiyatları yenile"
          />
        </View>

        <SearchBar
          value={query}
          onChangeText={setQuery}
          placeholder="Karşılaştırmak için ürün ara…"
        />

        {query.trim().length > 0 ? (
          <View style={[styles.resultsCard, shadowCard]}>
            {results.length > 0 ? (
              results.map((product) => (
                <Pressable
                  key={product.id}
                  onPress={() => selectProduct(product.id)}
                  style={({ pressed }) => [
                    styles.resultRow,
                    { opacity: pressed ? 0.85 : 1 },
                  ]}
                  accessibilityRole="button"
                >
                  <ProductImage uri={product.imageUrl} width={42} height={42} borderRadius={radius.sm} iconSize={17} />
                  <View style={styles.flex1}>
                    <Text style={styles.resultName} numberOfLines={1}>
                      {product.name}
                    </Text>
                    <Text style={styles.resultMeta} numberOfLines={1}>
                      {product.brand} • {product.barcode}
                    </Text>
                  </View>
                  <Text style={styles.resultPrice}>{formatTL(product.salePrice)}</Text>
                </Pressable>
              ))
            ) : (
              <Text style={styles.noResult}>Aramanla eşleşen ürün bulunamadı.</Text>
            )}
          </View>
        ) : null}

        <View style={styles.demoBanner}>
          <Info size={16} color={colors.warning} strokeWidth={2.2} />
          <Text style={styles.demoBannerText}>
            {isMockMode
              ? 'Demo verileri gösteriliyor — gerçek market API bağlantısı yakında eklenecek. Fiyatlar örnek amaçlıdır.'
              : 'Fiyatlar ASP.NET Core API üzerinden geliyor.'}
          </Text>
        </View>

        {!hydrated || products.length === 0 ? (
          products.length === 0 && hydrated ? (
            <EmptyState
              title="Karşılaştıracak ürün yok"
              description="Önce Ürünlerim sekmesinden bir ürün ekle; fiyat karşılaştırması burada görünecek."
              actionLabel="Ürün Ekle"
              onAction={() => router.push('/product/new')}
            />
          ) : (
            <View style={styles.skeletonWrap}>
              <SkeletonBlock width="100%" height={84} borderRadius={radius.lg} opacity={pulse} />
              <SkeletonBlock width="100%" height={84} borderRadius={radius.lg} opacity={pulse} style={styles.mtMd} />
              <SkeletonBlock width="100%" height={220} borderRadius={radius.lg} opacity={pulse} style={styles.mtMd} />
            </View>
          )
        ) : selected ? (
          <>
            <View style={[styles.productCard, shadowCard]}>
              <ProductImage uri={selected.imageUrl} width={66} height={66} borderRadius={radius.md} iconSize={24} />
              <View style={styles.flex1}>
                <Text style={styles.productName} numberOfLines={2}>
                  {selected.name}
                </Text>
                <Text style={styles.productMeta} numberOfLines={1}>
                  {selected.unit}
                  {selected.brand ? ` • ${selected.brand}` : ''}
                </Text>
                <Text style={styles.productBarcode}>Barkod: {selected.barcode}</Text>
              </View>
              <View style={styles.ourPriceWrap}>
                <Text style={styles.ourPriceLabel}>Bizde</Text>
                <Text style={styles.ourPriceValue}>{formatTL(selected.salePrice)}</Text>
              </View>
            </View>

            {loading ? (
              <View>
                <SkeletonBlock width="100%" height={88} borderRadius={radius.xl} opacity={pulse} />
                <SkeletonBlock width="100%" height={280} borderRadius={radius.lg} opacity={pulse} style={styles.mtMd} />
              </View>
            ) : !comparison ? (
              <EmptyState
                title="Fiyatlar yüklenemedi"
                description="Rakip fiyatları alınırken bir sorun oluştu. Bağlantını kontrol edip tekrar dene."
                actionLabel="Tekrar Dene"
                onAction={handleRefresh}
              />
            ) : (
              <>
                <View style={styles.ourHero}>
                  <View style={styles.ourHeroIconWrap}>
                    <Store size={22} color={colors.white} strokeWidth={2.1} />
                  </View>
                  <View style={styles.flex1}>
                    <Text style={styles.ourHeroName}>Bizim Marketimiz</Text>
                    <Text style={styles.ourHeroSub}>{marketName}</Text>
                    {comparison.ourIsCheapest ? (
                      <View style={[styles.heroBadge, styles.heroBadgeOk]}>
                        <Check size={12} color={colors.primaryDark} strokeWidth={3} />
                        <Text style={[styles.heroBadgeText, { color: colors.primaryDark }]}>
                          En Uygun Fiyat
                        </Text>
                      </View>
                    ) : (
                      <View style={[styles.heroBadge, styles.heroBadgeWarn]}>
                        <Trophy size={12} color={colors.white} strokeWidth={2.4} />
                        <Text style={[styles.heroBadgeText, { color: colors.white }]}>
                          En ucuzdan {formatTL(comparison.diffToCheapest)} (
                          %{diffPercent.toLocaleString('tr-TR', { maximumFractionDigits: 1 })}) pahalı
                        </Text>
                      </View>
                    )}
                  </View>
                  <Text style={styles.ourHeroPrice}>{formatTL(comparison.ourPrice)}</Text>
                </View>

                <View style={[styles.listCard, shadowCard]}>
                  {comparison.rows.map((row, index) => (
                    <ComparisonRowView
                      key={row.id}
                      row={row}
                      isFirst={index === 0}
                      ourPrice={comparison.ourPrice}
                    />
                  ))}
                </View>

                <Text style={styles.footerNote}>
                  Son güncelleme: {lastUpdatedText} •{' '}
                  {isMockMode ? 'Fiyatlar demo verisidir.' : 'Canlı API verisi.'}
                </Text>
              </>
            )}
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}

function ComparisonRowView({
  row,
  isFirst,
  ourPrice,
}: {
  row: ComparisonRow;
  isFirst: boolean;
  ourPrice: number;
}) {
  const isCheapest = isFirst;
  const diff = row.price - ourPrice;
  const bg = row.isOurs
    ? colors.primarySoft
    : isCheapest
      ? '#EFF8F2'
      : colors.surface;
  return (
    <View
      style={[
        styles.compRow,
        { backgroundColor: bg },
        !isFirst && styles.compRowBorder,
        row.isOurs && styles.compRowUrRadiusTop,
      ]}
    >
      <MarketAvatar marketName={row.marketName} size={42} ours={row.isOurs} />
      <View style={styles.flex1}>
        <View style={styles.compNameRow}>
          <Text style={styles.compName} numberOfLines={1}>
            {row.marketName}
          </Text>
          {row.isOurs ? (
            <View style={styles.usBadge}>
              <Text style={styles.usBadgeText}>Biz</Text>
            </View>
          ) : null}
          {isCheapest ? (
            <View style={styles.cheapBadge}>
              <Trophy size={11} color={colors.success} strokeWidth={2.4} />
              <Text style={styles.cheapBadgeText}>En Ucuz</Text>
            </View>
          ) : null}
        </View>
        <Text style={styles.compUpdated}>
          {relativeTimeTr(row.lastUpdated)} güncellendi
        </Text>
      </View>
      <View style={styles.compRight}>
        <Text style={styles.compPrice}>{formatTL(row.price)}</Text>
        {row.isOurs ? (
          <Text style={styles.compDiffUs}>Bizim fiyatımız</Text>
        ) : diff !== 0 ? (
          <View
            style={[
              styles.diffPill,
              {
                backgroundColor:
                  diff < 0 ? colors.successSoft : colors.dangerSoft,
              },
            ]}
          >
            <Text
              style={[
                styles.diffPillText,
                { color: diff < 0 ? colors.success : colors.danger },
              ]}
            >
              {`%${(Math.abs(diff) / (ourPrice > 0 ? ourPrice : 1) * 100).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} ${diff < 0 ? 'daha ucuz' : 'daha pahalı'}`}
            </Text>
          </View>
        ) : (
          <Text style={styles.compDiffExpensive}>Aynı fiyat</Text>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { paddingHorizontal: spacing.lg },
  flex1: { flex: 1 },
  mtMd: { marginTop: spacing.md },
  skeletonWrap: { marginTop: spacing.lg },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginBottom: spacing.lg,
  },
  title: { fontSize: 24, fontWeight: '800', color: colors.ink, letterSpacing: -0.4 },
  subtitle: { fontSize: 13.5, color: colors.mutedDark, marginTop: 2 },
  resultsCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: spacing.sm,
    marginTop: spacing.md,
  },
  resultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.sm,
  },
  resultName: { fontSize: 14.5, fontWeight: '700', color: colors.ink },
  resultMeta: { fontSize: 12, color: colors.mutedDark, marginTop: 2 },
  resultPrice: { fontSize: 14.5, fontWeight: '800', color: colors.primaryDark },
  noResult: { fontSize: 13.5, color: colors.mutedDark, padding: spacing.md, textAlign: 'center' },
  demoBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.warningSoft,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    marginTop: spacing.md,
    marginBottom: spacing.lg,
  },
  demoBannerText: { flex: 1, fontSize: 12.5, color: colors.inkSoft, lineHeight: 17, fontWeight: '600' },
  productCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: spacing.md,
    marginBottom: spacing.lg,
  },
  productName: { fontSize: 16, fontWeight: '800', color: colors.ink, lineHeight: 21 },
  productMeta: { fontSize: 12.5, color: colors.mutedDark, marginTop: 3 },
  productBarcode: { fontSize: 11.5, color: colors.muted, marginTop: 2, letterSpacing: 0.4 },
  ourPriceWrap: { alignItems: 'flex-end' },
  ourPriceLabel: { fontSize: 11.5, color: colors.mutedDark, fontWeight: '700' },
  ourPriceValue: { fontSize: 18, fontWeight: '800', color: colors.primaryDark, marginTop: 2 },
  statsRow: { flexDirection: 'row', gap: spacing.md, marginBottom: spacing.lg },
  ourHero: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.primary,
    borderRadius: radius.xl,
    padding: spacing.lg,
    marginBottom: spacing.lg,
  },
  ourHeroIconWrap: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  ourHeroName: { fontSize: 16.5, fontWeight: '800', color: colors.white },
  ourHeroSub: { fontSize: 12.5, color: 'rgba(255,255,255,0.85)', marginTop: 2 },
  heroBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    alignSelf: 'flex-start',
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    marginTop: spacing.sm,
  },
  heroBadgeOk: { backgroundColor: colors.white },
  heroBadgeWarn: { backgroundColor: 'rgba(255,255,255,0.22)' },
  heroBadgeText: { fontSize: 12, fontWeight: '800' },
  ourHeroPrice: { fontSize: 23, fontWeight: '800', color: colors.white, letterSpacing: -0.4 },
  diffPill: {
    borderRadius: radius.pill,
    paddingHorizontal: 8,
    paddingVertical: 3,
    marginTop: 4,
  },
  diffPillText: { fontSize: 11, fontWeight: '800' },
  listCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    overflow: 'hidden',
  },
  compRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md + 2,
  },
  compRowBorder: { borderTopWidth: 1, borderTopColor: colors.border },
  compRowUrRadiusTop: {},
  compNameRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' },
  compName: { fontSize: 15.5, fontWeight: '700', color: colors.ink },
  usBadge: {
    backgroundColor: colors.primary,
    borderRadius: radius.pill,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  usBadgeText: { fontSize: 10.5, fontWeight: '800', color: colors.white },
  cheapBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: colors.successSoft,
    borderRadius: radius.pill,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  cheapBadgeText: { fontSize: 10.5, fontWeight: '800', color: colors.success },
  compUpdated: { fontSize: 12, color: colors.mutedDark, marginTop: 2 },
  compRight: { alignItems: 'flex-end' },
  compPrice: { fontSize: 16.5, fontWeight: '800', color: colors.ink, letterSpacing: -0.2 },
  compDiffUs: { fontSize: 11.5, color: colors.primaryDark, fontWeight: '700', marginTop: 2 },
  compDiffCheap: { fontSize: 11.5, color: colors.success, fontWeight: '700', marginTop: 2 },
  compDiffExpensive: { fontSize: 11.5, color: colors.muted, fontWeight: '600', marginTop: 2 },
  footerNote: {
    fontSize: 12,
    color: colors.muted,
    textAlign: 'center',
    marginTop: spacing.lg,
    lineHeight: 17,
  },
});