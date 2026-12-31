import { router, useLocalSearchParams } from 'expo-router';
import {
  ArrowLeftRight,
  BarChart3,
  CalendarDays,
  Boxes,
  Heart,
  Pencil,
  RefreshCw,
  ShoppingCart,
  Store,
  Tag,
  Trash2,
  TrendingDown,
  TrendingUp,
  Trophy,
} from 'lucide-react-native';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  Pressable,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ConfirmModal } from '../../src/components/ConfirmModal';
import { EmptyState } from '../../src/components/EmptyState';
import { MarketAvatar } from '../../src/components/MarketAvatar';
import { PriceChart } from '../../src/components/PriceChart';
import { ProductImage } from '../../src/components/ProductImage';
import { BackButton, SectionHeader } from '../../src/components/primitives';
import { useToast } from '../../src/components/Toast';
import { COMPETITOR_MARKETS, PRIORITY_MARKET_IDS, resolveMarketId } from '../../src/data/markets';
import { buildComparison, marketPriceService } from '../../src/services/marketPriceService';
import { productService } from '../../src/services/productService';
import type { PriceComparison, PriceHistoryEntry } from '../../src/types';
import { useStore } from '../../src/store/StoreContext';
import { colors, radius, shadowCard, spacing } from '../../src/theme/theme';
import { formatDate, formatDateTime, relativeTimeTr } from '../../src/utils/date';
import { calcProfit, formatAmount, formatPercent, formatTL } from '../../src/utils/money';

export default function ProductDetailScreen() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const params = useLocalSearchParams<{ id: string }>();
  const { getProduct, history, marketName, hydrated, deleteProduct, favoriteIds, toggleFavorite, refresh } =
    useStore();
  const toast = useToast();
  const [confirmOpen, setConfirmOpen] = useState(false);

  const product = params.id ? getProduct(params.id) : undefined;

  const [remoteHistory, setRemoteHistory] = useState<PriceHistoryEntry[] | null>(null);

  // Fiyat geçmişini kaynaktan çek; başarısızsa önbellekteki geçmiş kullanılır.
  useEffect(() => {
    if (!product) return;
    let alive = true;
    setRemoteHistory(null);
    productService
      .getPriceHistory(product.id)
      .then((entries) => {
        if (alive) setRemoteHistory(entries);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [product?.id, product?.updatedAt]);

  const productHistory = useMemo(() => {
    if (!product) return [];
    const source =
      remoteHistory ?? history.filter((h) => h.productId === product.id);
    return [...source].sort(
      (a, b) => new Date(a.changedAt).getTime() - new Date(b.changedAt).getTime(),
    );
  }, [history, product, remoteHistory]);

  const [comparison, setComparison] = useState<PriceComparison | null>(null);
  const [liveBusy, setLiveBusy] = useState(false);
  const autoFetchedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!product) return;
    let alive = true;
    marketPriceService
      .fetchComparison(product, marketName)
      .then((result) => {
        if (!alive) return;
        setComparison(result);
        // Rakip fiyatı hiç yoksa veya 4'ten az zincir olup güncel değilse otomatik canlı çek.
        const competitors = result.rows.filter((r) => !r.isOurs);
        const presentIds = new Set(
          competitors.map((r) => r.marketId || r.marketName.toLocaleLowerCase('tr-TR')),
        );
        const newestApiAt = competitors
          .filter((r) => r.source === 'api')
          .reduce((max, r) => Math.max(max, new Date(r.lastUpdated).getTime() || 0), 0);
        const isStale = !newestApiAt || Date.now() - newestApiAt > 2 * 60 * 60 * 1000;
        const missingPriority =
          !presentIds.has('bim') || !presentIds.has('a101') || !presentIds.has('tarim_kredi');
        const shouldAutoFetch =
          competitors.length === 0 || (isStale && (competitors.length < 4 || missingPriority));
        if (shouldAutoFetch && !autoFetchedRef.current.has(product.id)) {
          autoFetchedRef.current.add(product.id);
          setLiveBusy(true);
          marketPriceService
            .fetchLiveMarketPrices(product)
            .then((res) => {
              if (alive && res.fromApi) {
                setComparison(buildComparison(product, marketName, res.prices));
                if (res.imageUrl) void refresh().catch(() => undefined);
              }
            })
            .catch(() => undefined)
            .finally(() => {
              if (alive) setLiveBusy(false);
            });
        }
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [product, marketName]);

  if (!hydrated) {
    return (
      <View style={styles.loadingWrap}>
        <ProductImage height={300} borderRadius={0} width={width} />
        <Text style={styles.loadingText}>Ürün yükleniyor…</Text>
      </View>
    );
  }

  if (!product) {
    return (
      <View style={[styles.screen, { paddingTop: insets.top + spacing.lg }]}>
        <View style={styles.notFoundHeader}>
          <BackButton onPress={() => goBack()} />
        </View>
        <EmptyState
          title="Ürün bulunamadı"
          description="Bu ürün silinmiş olabilir ya da bağlantı geçersiz."
          actionLabel="Ürünlerime Dön"
          onAction={() => goBack()}
        />
      </View>
    );
  }

  function goBack() {
    if (router.canGoBack()) router.back();
    else router.replace('/(tabs)/products');
  }

  const profit = calcProfit(product.purchasePrice, product.salePrice);
  const profitNegative = profit.amount < 0;
  const cheapestCompetitor = comparison?.rows.find((r) => !r.isOurs);
  const chartWidth = width - spacing.lg * 2 - spacing.lg * 2;

  const favorite = favoriteIds.includes(product.id);

  const handleToggleFavorite = async () => {
    try {
      const nowFavorite = await toggleFavorite(product.id);
      toast(nowFavorite ? 'Favorilere eklendi' : 'Favorilerden çıkarıldı', 'info');
    } catch (error) {
      console.warn('Favori güncellenemedi:', error);
      toast('Favori kaydedilemedi. Tekrar dene.', 'error');
    }
  };

  const handleLiveFetch = async () => {
    if (liveBusy) return;
    setLiveBusy(true);
    try {
      const result = await marketPriceService.fetchLiveMarketPrices(product);
      setComparison(buildComparison(product, marketName, result.prices));
      if (result.fromApi) {
        toast(
          result.matchedTitle
            ? `Canlı fiyatlar güncellendi: ${result.matchedTitle}`
            : 'Canlı fiyatlar güncellendi (marketfiyati.org.tr)',
          'success',
        );
      } else if (result.error === 'no-match') {
        toast('Canlı eşleşme bulunamadı; kayıtlı fiyatlar gösteriliyor.', 'warning');
      } else {
        toast('Canlı fiyatlara ulaşılamadı; kayıtlı fiyatlar gösteriliyor.', 'warning');
      }
    } catch (error) {
      console.warn('Canlı fiyatlar çekilemedi:', error);
      toast('Fiyatlar güncellenemedi. Tekrar dene.', 'error');
    } finally {
      setLiveBusy(false);
    }
  };

  const handleDelete = async () => {
    try {
      await deleteProduct(product.id);
      setConfirmOpen(false);
      toast('Ürün silindi', 'info');
      goBack();
    } catch (error) {
      console.warn('Ürün silinemedi:', error);
      setConfirmOpen(false);
      toast('Silinemedi. Tekrar dene.', 'error');
    }
  };

  const detailRows: { label: string; value: string; warn?: boolean }[] = [
    { label: 'Barkod', value: product.barcode },
    { label: 'Marka', value: product.brand || '—' },
    { label: 'Kategori', value: product.category || '—' },
    { label: 'Birim', value: product.unit || '—' },
    {
      label: 'Stok Miktarı',
      value: `${formatAmount(product.stockQuantity)} ${product.unit}`,
      warn: product.stockQuantity <= 5,
    },
    {
      label: 'Son Fiyat Güncelleme',
      value: `${formatDateTime(product.updatedAt)} (${relativeTimeTr(product.updatedAt)})`,
    },
    { label: 'Eklenme Tarihi', value: formatDate(product.createdAt) },
  ];

  const historyStats = (() => {
    if (productHistory.length === 0) return null;
    const prices = productHistory.map((h) => h.salePrice);
    const min = Math.min(...prices);
    const max = Math.max(...prices);
    const avg = prices.reduce((a, b) => a + b, 0) / prices.length;
    return { min, max, avg };
  })();

  return (
    <View style={styles.screen}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
        <View style={styles.heroWrap}>
          <View style={[styles.heroTop, { top: insets.top + spacing.sm }]}>
            <BackButton onPress={goBack} />
            <Pressable
              onPress={() => void handleToggleFavorite()}
              style={({ pressed }) => [
                styles.favoriteButton,
                { opacity: pressed ? 0.85 : 1, transform: [{ scale: pressed ? 0.94 : 1 }] },
              ]}
              accessibilityRole="button"
              accessibilityLabel={favorite ? 'Favorilerden çıkar' : 'Favorilere ekle'}
              accessibilityState={{ selected: favorite }}
            >
              <Heart
                size={20}
                color={favorite ? colors.danger : colors.ink}
                fill={favorite ? colors.danger : 'none'}
                strokeWidth={2.1}
              />
            </Pressable>
          </View>
          <View style={styles.heroImageWrap}>
            <View style={styles.heroCircle} />
            <ProductImage
              uri={product.imageUrl}
              name={product.name}
              category={product.category}
              width={168}
              height={208}
              borderRadius={radius.lg}
              iconSize={48}
              style={styles.heroImage}
            />
          </View>
        </View>

        <View style={styles.sheet}>
          <View style={styles.chipRow}>
            <View style={styles.categoryChip}>
              <Tag size={13} color={colors.primaryDark} strokeWidth={2.2} />
              <Text style={styles.categoryChipText}>{product.category || 'Diğer'}</Text>
            </View>
            <Text style={styles.brandText}>{product.brand}</Text>
          </View>

          <Text style={styles.name}>{product.name}</Text>
          <Text style={styles.unitText}>{product.unit}</Text>
          <Text style={styles.barcodeText}>Barkod: {product.barcode}</Text>

          <View style={styles.priceBlock}>
            <View style={styles.flex1}>
              <Text style={styles.priceValue}>{formatTL(product.salePrice)}</Text>
            </View>
            {profit.ratePercent !== null ? (
              <View
                style={[
                  styles.marginBigBadge,
                  {
                    backgroundColor: profitNegative
                      ? colors.dangerSoft
                      : colors.successSoft,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.marginBigText,
                    { color: profitNegative ? colors.danger : colors.success },
                  ]}
                >
                  {formatPercent(profit.ratePercent)} kâr
                </Text>
              </View>
            ) : null}
          </View>

          {!comparison ? (
            <View style={styles.compareCard}>
              <Text style={styles.compareSub}>Rakip fiyatları yükleniyor…</Text>
            </View>
          ) : cheapestCompetitor ? (
            <Pressable
              onPress={() =>
                router.push({
                  pathname: '/(tabs)/compare',
                  params: { productId: product.id },
                })
              }
              style={({ pressed }) => [
                styles.compareCard,
                { opacity: pressed ? 0.92 : 1 },
              ]}
              accessibilityRole="button"
              accessibilityLabel="Fiyatları karşılaştır"
            >
              <View style={styles.compareLeft}>
                <MarketAvatar marketName={cheapestCompetitor.marketName} size={38} />
                <View>
                  <Text style={styles.compareTitle}>Diğer marketlerde</Text>
                  <Text style={styles.compareSub}>
                    En ucuz: {cheapestCompetitor.marketName} — {formatTL(cheapestCompetitor.price)}
                  </Text>
                </View>
              </View>
              {comparison.ourIsCheapest ? (
                <View style={[styles.compareBadge, styles.compareBadgeOk]}>
                  <Trophy size={13} color={colors.success} strokeWidth={2.2} />
                  <Text style={[styles.compareBadgeText, { color: colors.success }]}>
                    Biz en ucuzuz
                  </Text>
                </View>
              ) : (
                <View style={[styles.compareBadge, styles.compareBadgeWarn]}>
                  <ArrowLeftRight size={13} color={colors.warning} strokeWidth={2.2} />
                  <Text style={[styles.compareBadgeText, { color: colors.warning }]}>
                    {formatTL(comparison.diffToCheapest)} fark
                  </Text>
                </View>
              )}
            </Pressable>
          ) : null}

          <View style={styles.sectionBlock}>
            <View style={styles.chartHeaderRow}>
              <Text style={styles.chartTitle}>Market Karşılaştırması</Text>
              <Text style={styles.chartSub}>BİM • A101 • Tarım Kredi • Migros</Text>
            </View>
            <View style={[styles.marketCard, shadowCard]}>
              <View style={styles.marketOurRow}>
                <Text style={styles.marketOurLabel}>Bizim fiyatımız ({marketName})</Text>
                <Text style={styles.marketOurPrice}>{formatTL(product.salePrice)}</Text>
              </View>
              {COMPETITOR_MARKETS.filter((m) => PRIORITY_MARKET_IDS.includes(m.id)).map(
                (market) => {
                  const row = comparison?.rows.find(
                    (r) =>
                      !r.isOurs &&
                      resolveMarketId({ marketId: r.marketId, marketName: r.marketName }) ===
                        market.id,
                  );
                  const diff = row ? row.price - product.salePrice : 0;
                  const cheaper = !!row && diff < 0;
                  const pricier = !!row && diff > 0;
                  return (
                    <View key={market.id} style={styles.marketRow}>
                      <MarketAvatar marketName={market.name} size={36} />
                      <View style={styles.flex1}>
                        <Text style={styles.marketName}>{market.name}</Text>
                        <Text style={styles.marketSource}>
                          {row
                            ? row.source === 'api'
                              ? 'Canlı (marketfiyati.org.tr)'
                              : 'Elle girildi'
                            : 'Fiyat yok'}
                        </Text>
                      </View>
                      {row ? (
                        <View style={styles.marketRight}>
                          <Text
                            style={[
                              styles.marketPrice,
                              cheaper && styles.marketPriceCheaper,
                              pricier && styles.marketPricePricier,
                            ]}
                          >
                            {formatTL(row.price)}
                          </Text>
                          {diff === 0 ? (
                            <Text style={styles.marketDiffFlat}>Aynı fiyat</Text>
                          ) : (
                            <View
                              style={[
                                styles.marketDiffPill,
                                {
                                  backgroundColor: cheaper
                                    ? colors.successSoft
                                    : colors.dangerSoft,
                                },
                              ]}
                            >
                              <Text
                                style={[
                                  styles.marketDiffPillText,
                                  { color: cheaper ? colors.success : colors.danger },
                                ]}
                              >
                                {`%${(Math.abs(diff) / (product.salePrice > 0 ? product.salePrice : 1) * 100).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} ${cheaper ? 'ucuz' : 'pahalı'}`}
                              </Text>
                            </View>
                          )}
                        </View>
                      ) : (
                        <Text style={styles.marketNoPrice}>—</Text>
                      )}
                    </View>
                  );
                },
              )}
              {liveBusy ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6 }}>
                  <ActivityIndicator size="small" color={colors.primaryDark} />
                  <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.primaryDark }}>
                    Canlı market fiyatları güncelleniyor…
                  </Text>
                </View>
              ) : null}
              <Pressable
                onPress={() =>
                  router.push({
                    pathname: '/(tabs)/compare',
                    params: { productId: product.id },
                  })
                }
                style={({ pressed }) => [styles.compareLink, { opacity: pressed ? 0.75 : 1 }]}
                accessibilityRole="button"
                accessibilityLabel="Karşılaştırma ekranını aç"
              >
                <Text style={styles.compareLinkText}>Karşılaştırmada aç ve elle düzenle</Text>
              </Pressable>
            </View>
          </View>

          <View style={styles.financeGrid}>
            <View style={styles.financeRow}>
              <View style={[styles.financeCard, shadowCard]}>
                <View style={styles.financeTop}>
                  <ShoppingCart size={16} color={colors.mutedDark} strokeWidth={2} />
                  <Text style={styles.financeLabel}>Alış Fiyatı</Text>
                </View>
                <Text style={styles.financeValue} numberOfLines={1}>
                  {formatTL(product.purchasePrice)}
                </Text>
              </View>
              <View style={[styles.financeCard, shadowCard]}>
                <View style={styles.financeTop}>
                  {profitNegative ? (
                    <TrendingDown size={16} color={colors.danger} strokeWidth={2.1} />
                  ) : (
                    <TrendingUp size={16} color={colors.success} strokeWidth={2.1} />
                  )}
                  <Text style={styles.financeLabel}>Kâr Tutarı</Text>
                </View>
                <Text
                  style={[
                    styles.financeValue,
                    { color: profitNegative ? colors.danger : colors.success },
                  ]}
                  numberOfLines={1}
                >
                  {formatTL(profit.amount)}
                </Text>
              </View>
            </View>
            <View style={styles.financeRow}>
              <View style={[styles.financeCard, styles.financeCardGreen, shadowCard]}>
                <View style={styles.financeTop}>
                  <BarChart3 size={16} color={colors.primaryDark} strokeWidth={2.1} />
                  <Text style={[styles.financeLabel, styles.financeLabelGreen]}>Kâr Oranı</Text>
                </View>
                <Text
                  style={[
                    styles.financeValue,
                    styles.financeValueGreen,
                    profitNegative && styles.financeValueDanger,
                  ]}
                  numberOfLines={1}
                >
                  {formatPercent(profit.ratePercent)}
                </Text>
              </View>
              <View style={[styles.financeCard, shadowCard]}>
                <View style={styles.financeTop}>
                  <Boxes size={16} color={colors.warning} strokeWidth={2.1} />
                  <Text style={styles.financeLabel}>Stok Miktarı</Text>
                </View>
                <Text style={styles.financeValue} numberOfLines={1}>
                  {formatAmount(product.stockQuantity)}{' '}
                  <Text style={styles.financeUnit}>adet</Text>
                </Text>
              </View>
            </View>
          </View>

          <View style={styles.sectionBlock}>
            <SectionHeader title="Ürün Bilgileri" />
            <View style={[styles.detailCard, shadowCard]}>
              {detailRows.map((row, index) => (
                <View
                  key={row.label}
                  style={[styles.detailRow, index > 0 && styles.detailRowBorder]}
                >
                  <Text style={styles.detailLabel}>{row.label}</Text>
                  <View style={styles.detailValueWrap}>
                    <Text style={styles.detailValue}>{row.value}</Text>
                    {row.warn ? (
                      <View style={styles.stockWarnChip}>
                        <Text style={styles.stockWarnText}>Kritik stok</Text>
                      </View>
                    ) : null}
                  </View>
                </View>
              ))}
            </View>
          </View>

          <View style={styles.sectionBlock}>
            <View style={styles.chartHeaderRow}>
              <Text style={styles.chartTitle}>Fiyat Geçmişi</Text>
              <Text style={styles.chartSub}>Son 5 Fiyat</Text>
            </View>
            <View style={[styles.chartCard, shadowCard]}>
              <PriceChart data={productHistory.slice(-5)} width={chartWidth} />
              {historyStats ? (
                <View style={styles.historyStatsRow}>
                  <View style={styles.historyStat}>
                    <Text style={styles.historyStatLabel}>En Düşük</Text>
                    <Text style={styles.historyStatValue}>{formatTL(historyStats.min)}</Text>
                  </View>
                  <View style={styles.historyStat}>
                    <Text style={styles.historyStatLabel}>Ortalama</Text>
                    <Text style={styles.historyStatValue}>{formatTL(historyStats.avg)}</Text>
                  </View>
                  <View style={styles.historyStat}>
                    <Text style={styles.historyStatLabel}>En Yüksek</Text>
                    <Text style={styles.historyStatValue}>{formatTL(historyStats.max)}</Text>
                  </View>
                </View>
              ) : null}
            </View>
          </View>

          <View style={styles.actionRow}>
            <Pressable
              onPress={() =>
                router.push({ pathname: '/product/edit', params: { id: product.id } })
              }
              style={({ pressed }) => [
                styles.editButton,
                { opacity: pressed ? 0.9 : 1, transform: [{ scale: pressed ? 0.985 : 1 }] },
              ]}
              accessibilityRole="button"
            >
              <Pencil size={18} color={colors.primaryDark} strokeWidth={2.2} />
              <Text style={styles.editButtonText}>Düzenle</Text>
            </Pressable>
            <Pressable
              onPress={() => setConfirmOpen(true)}
              style={({ pressed }) => [
                styles.deleteButton,
                { opacity: pressed ? 0.9 : 1, transform: [{ scale: pressed ? 0.985 : 1 }] },
              ]}
              accessibilityRole="button"
              accessibilityLabel="Ürünü sil"
            >
              <Trash2 size={18} color={colors.danger} strokeWidth={2.2} />
              <Text style={styles.deleteButtonText}>Sil</Text>
            </Pressable>
          </View>

          <View style={styles.metaHint}>
            <CalendarDays size={14} color={colors.muted} strokeWidth={2} />
            <Text style={styles.metaHintText}>
              Son güncelleme {relativeTimeTr(product.updatedAt)}
            </Text>
          </View>
          <View style={[styles.metaHint, { marginTop: spacing.xs }]}>
            <Store size={14} color={colors.muted} strokeWidth={2} />
            <Text style={styles.metaHintText}>{marketName} envanteri</Text>
          </View>
          <View style={[styles.metaHint, { marginTop: spacing.xs }]}>
            <Boxes size={14} color={colors.muted} strokeWidth={2} />
            <Text style={styles.metaHintText}>
              Stok: {formatAmount(product.stockQuantity)} {product.unit}
            </Text>
          </View>
        </View>
      </ScrollView>

      <ConfirmModal
        visible={confirmOpen}
        title="Ürünü sil?"
        message={`${product.name} kalıcı olarak silinecek. Bu işlem geri alınamaz.`}
        confirmLabel="Ürünü Sil"
        tone="danger"
        onConfirm={handleDelete}
        onCancel={() => setConfirmOpen(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  loadingWrap: { flex: 1, backgroundColor: colors.bg },
  loadingText: {
    fontSize: 14,
    color: colors.mutedDark,
    textAlign: 'center',
    marginTop: spacing.xl,
    fontWeight: '600',
  },
  notFoundHeader: { paddingHorizontal: spacing.lg, marginBottom: spacing.md },
  scrollContent: { paddingBottom: spacing.xxxl },
  heroWrap: { position: 'relative', backgroundColor: colors.mint },
  heroTop: {
    position: 'absolute',
    left: spacing.lg,
    right: spacing.lg,
    zIndex: 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  favoriteButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroImageWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 92,
    paddingBottom: spacing.xxl,
  },
  heroCircle: {
    position: 'absolute',
    width: 250,
    height: 250,
    borderRadius: 125,
    backgroundColor: colors.mintStrong,
    top: 70,
  },
  heroImage: { backgroundColor: 'transparent' },
  sheet: {
    flex: 1,
    backgroundColor: colors.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    marginTop: -22,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.xl,
  },
  flex1: { flex: 1 },
  chipRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  categoryChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.primarySoft,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
  },
  categoryChipText: { fontSize: 12.5, fontWeight: '700', color: colors.primaryDark },
  brandText: { fontSize: 13.5, color: colors.mutedDark, fontWeight: '600' },
  name: { fontSize: 24, fontWeight: '800', color: colors.ink, marginTop: spacing.md, letterSpacing: -0.4, lineHeight: 30 },
  unitText: { fontSize: 15, color: colors.mutedDark, marginTop: spacing.xs, fontWeight: '600' },
  barcodeText: { fontSize: 13, color: colors.muted, marginTop: 2, letterSpacing: 0.3 },
  priceBlock: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: spacing.lg },
  priceLabel: { fontSize: 13, color: colors.mutedDark, fontWeight: '600' },
  priceValue: { fontSize: 34, fontWeight: '800', color: colors.ink, letterSpacing: -0.6, marginTop: 2 },
  marginBigBadge: { borderRadius: radius.pill, paddingHorizontal: spacing.md, paddingVertical: 7 },
  marginBigText: { fontSize: 14, fontWeight: '800' },
  compareCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.primaryTint,
    borderRadius: radius.lg,
    padding: spacing.md,
    marginTop: spacing.lg,
  },
  compareLeft: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, flex: 1 },
  compareTitle: { fontSize: 14.5, fontWeight: '800', color: colors.ink },
  compareSub: { fontSize: 12.5, color: colors.inkSoft, marginTop: 2 },
  compareBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
  },
  compareBadgeOk: { backgroundColor: colors.successSoft },
  compareBadgeWarn: { backgroundColor: colors.warningSoft },
  compareBadgeText: { fontSize: 12.5, fontWeight: '800' },
  financeGrid: { gap: spacing.md, marginTop: spacing.lg },
  financeRow: { flexDirection: 'row', gap: spacing.md },
  financeTop: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 6 },
  financeCard: {
    flex: 1,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: spacing.md,
    gap: 2,
  },
  financeCardGreen: { backgroundColor: colors.primarySoft, borderColor: colors.primaryTint },
  financeLabelGreen: { color: colors.primaryDark },
  financeValueGreen: { color: colors.primaryDark },
  financeValueDanger: { color: colors.danger },
  financeUnit: { fontSize: 13, fontWeight: '600', color: colors.mutedDark },
  financeLabel: { fontSize: 12, color: colors.mutedDark, fontWeight: '600', marginTop: 2 },
  financeValue: { fontSize: 16.5, fontWeight: '800', color: colors.ink, letterSpacing: -0.2 },
  sectionBlock: { marginTop: spacing.xxl },
  detailCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.lg,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    paddingVertical: spacing.md,
  },
  detailRowBorder: { borderTopWidth: 1, borderTopColor: colors.border },
  detailLabel: { fontSize: 14, color: colors.mutedDark, fontWeight: '500' },
  detailValueWrap: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexShrink: 1 },
  detailValue: { fontSize: 14.5, fontWeight: '700', color: colors.ink, textAlign: 'right' },
  stockWarnChip: {
    backgroundColor: colors.warningSoft,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
  },
  stockWarnText: { fontSize: 11, fontWeight: '800', color: colors.warning },
  chartCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: spacing.lg,
  },
  historyStatsRow: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderTopColor: colors.border,
    marginTop: spacing.md,
    paddingTop: spacing.md,
  },
  historyStat: { flex: 1, alignItems: 'center' },
  historyStatLabel: { fontSize: 11.5, color: colors.mutedDark, fontWeight: '600' },
  historyStatValue: { fontSize: 15, fontWeight: '800', color: colors.ink, marginTop: 3 },
  chartHeaderRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
  },
  chartTitle: { fontSize: 17.5, fontWeight: '800', color: colors.ink, letterSpacing: -0.2 },
  chartSub: { fontSize: 12.5, color: colors.mutedDark, fontWeight: '600' },
  actionRow: { flexDirection: 'row', gap: spacing.md, marginTop: spacing.xxl },
  editButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderWidth: 1.5,
    borderColor: colors.primary,
    borderRadius: radius.lg,
    paddingVertical: 15,
  },
  editButtonText: { color: colors.primaryDark, fontSize: 15.5, fontWeight: '800' },
  deleteButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    backgroundColor: colors.dangerSoft,
    borderRadius: radius.lg,
    paddingVertical: 15,
  },
  deleteButtonText: { color: colors.danger, fontSize: 15.5, fontWeight: '800' },
  metaHint: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.lg },
  metaHintText: { fontSize: 12.5, color: colors.muted },
  marketCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  marketOurRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.sm,
  },
  marketOurLabel: { fontSize: 14, fontWeight: '700', color: colors.primaryDark },
  marketOurPrice: { fontSize: 17, fontWeight: '800', color: colors.primaryDark },
  marketRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingVertical: spacing.md,
  },
  marketName: { fontSize: 15, fontWeight: '700', color: colors.ink },
  marketSource: { fontSize: 12, color: colors.mutedDark, marginTop: 2 },
  marketRight: { alignItems: 'flex-end' },
  marketPrice: { fontSize: 16.5, fontWeight: '800', color: colors.ink },
  marketPriceCheaper: { color: colors.success },
  marketPricePricier: { color: colors.danger },
  marketNoPrice: { fontSize: 16, fontWeight: '700', color: colors.muted },
  marketDiffFlat: { fontSize: 11.5, color: colors.muted, fontWeight: '600', marginTop: 2 },
  marketDiffPill: {
    borderRadius: radius.pill,
    paddingHorizontal: 8,
    paddingVertical: 3,
    marginTop: 4,
  },
  marketDiffPillText: { fontSize: 11, fontWeight: '800' },
  liveButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    paddingVertical: 13,
    marginTop: spacing.md,
  },
  liveButtonText: { color: colors.white, fontSize: 15, fontWeight: '800' },
  compareLink: { alignItems: 'center', paddingVertical: spacing.md },
  compareLinkText: { fontSize: 13.5, fontWeight: '700', color: colors.primary },
});