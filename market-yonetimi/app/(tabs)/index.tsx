import { router, useFocusEffect } from 'expo-router';
import {
  ArrowRight,
  Bell,
  Boxes,
  CheckCircle2,
  FileUp,
  Leaf,
  Package,
  Percent,
  ScanBarcode,
  Search,
  ShieldAlert,
  ShoppingBasket,
  ShoppingCart,
  TrendingDown,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ProductImage } from '../../src/components/ProductImage';
import { ProductMiniCard } from '../../src/components/ProductCard';
import {
  CircleIconButton,
  SectionHeader,
  StatCard,
} from '../../src/components/primitives';
import { usePulse, SkeletonBlock } from '../../src/components/Skeleton';
import { isMockMode } from '../../src/config/environment';
import {
  buildComparison,
  competitorRecordToMarketPrice,
  findDiscountDeals,
  maybeAutoRefreshCompetitorPrices,
  type DiscountDeal,
} from '../../src/services/marketPriceService';
import { getBackupReminderState } from '../../src/services/storage/backupService';
import {
  sqliteGetTodaySalesStats,
  sqliteLoadCompetitorPrices,
  type TodaySalesStats,
} from '../../src/services/storage/sqliteStorage';
import {
  loadPreferences,
  type NotificationPreferences,
} from '../../src/services/preferencesService';
import { useStore } from '../../src/store/StoreContext';
import { TAB_BAR_HEIGHT, colors, radius, shadowCard, spacing } from '../../src/theme/theme';
import { formatDateTime, relativeTimeTr } from '../../src/utils/date';
import { calcProfit, formatAmount, formatPercent, formatSignedTL, formatTL } from '../../src/utils/money';
import { initialsOf } from '../../src/utils/text';

interface AlertItem {
  id: string;
  type: 'stock' | 'price';
  title: string;
  description: string;
  productId: string;
}

export default function DashboardScreen() {
  const insets = useSafeAreaInsets();
  const { products, history, marketName, hydrated, loadError, refresh, favoriteIds } = useStore();
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [notifPrefs, setNotifPrefs] = useState<NotificationPreferences | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [todaySales, setTodaySales] = useState<TodaySalesStats | null>(null);
  const [backupReminder, setBackupReminder] = useState(false);
  const [discountDeals, setDiscountDeals] = useState<DiscountDeal[]>([]);
  const [autoSyncingPrices, setAutoSyncingPrices] = useState(false);

  const loadDiscountDeals = useCallback(async () => {
    if (products.length === 0) return;
    try {
      const records = await sqliteLoadCompetitorPrices();
      setDiscountDeals(findDiscountDeals(products, records));
    } catch {
      // Önbellek okunamazsa indirim kartı sessizce boş kalır.
    }
  }, [products]);

  const loadTodaySales = useCallback(async () => {
    try {
      setTodaySales(await sqliteGetTodaySalesStats());
    } catch {
      // Satış özeti okunamazsa kartlar 0 gösterir; ana ekran yine çalışır.
    }
  }, []);

  const loadBackupReminder = useCallback(async () => {
    try {
      const state = await getBackupReminderState();
      setBackupReminder(state.needsReminder);
    } catch {
      // Yedek durumu okunamazsa banner gizlenir.
    }
  }, []);
  const pulse = usePulse();

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      loadPreferences()
        .then((prefs) => {
          if (alive) setNotifPrefs(prefs.notifications);
        })
        .catch(() => undefined);
      void loadTodaySales();
      void loadBackupReminder();
      void loadDiscountDeals();
      return () => {
        alive = false;
      };
    }, [loadTodaySales, loadBackupReminder, loadDiscountDeals]),
  );

  // Uygulama açıldığında buton gerektirmeden arka planda canlı fiyatları otomatik güncelle.
  useEffect(() => {
    if (!hydrated || products.length === 0) return;
    let alive = true;
    setAutoSyncingPrices(true);
    maybeAutoRefreshCompetitorPrices(products, { favoriteIds })
      .then((summary) => {
        if (alive && summary && summary.updatedCount > 0) {
          void loadDiscountDeals();
        }
      })
      .finally(() => {
        if (alive) setAutoSyncingPrices(false);
      });
    return () => {
      alive = false;
    };
  }, [hydrated, products, favoriteIds, loadDiscountDeals]);

  const handlePullRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await refresh();
      const prefs = await loadPreferences().catch(() => null);
      if (prefs) setNotifPrefs(prefs.notifications);
      await loadTodaySales();
      await loadBackupReminder();
      await maybeAutoRefreshCompetitorPrices(products, { favoriteIds, force: true });
      await loadDiscountDeals();
    } finally {
      setRefreshing(false);
    }
  };

  const stats = useMemo(() => {
    const totalStock = products.reduce((sum, p) => sum + (p.stockQuantity || 0), 0);
    const rates = products
      .map((p) => calcProfit(p.purchasePrice, p.salePrice).ratePercent)
      .filter((r): r is number => r !== null);
    const avgMargin = rates.length
      ? rates.reduce((a, b) => a + b, 0) / rates.length
      : null;
    const lowStockCount = products.filter((p) => p.stockQuantity <= 5).length;
    return { totalStock, avgMargin, lowStockCount };
  }, [products]);

  const recentProducts = useMemo(
    () =>
      [...products]
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
        .slice(0, 6),
    [products],
  );

  const priceChanges = useMemo(() => {
    const sorted = [...history]
      .filter((h) => h.note !== 'Ürün eklendi')
      .sort((a, b) => new Date(b.changedAt).getTime() - new Date(a.changedAt).getTime())
      .slice(0, 5);
    return sorted
      .map((entry) => {
        const product = products.find((p) => p.id === entry.productId);
        const previous = history
          .filter(
            (h) =>
              h.productId === entry.productId &&
              new Date(h.changedAt).getTime() < new Date(entry.changedAt).getTime(),
          )
          .sort((a, b) => new Date(b.changedAt).getTime() - new Date(a.changedAt).getTime())[0];
        const delta = previous ? entry.salePrice - previous.salePrice : 0;
        return { entry, product, delta };
      })
      .filter((item) => Boolean(item.product));
  }, [history, products]);

  const [alerts, setAlerts] = useState<AlertItem[]>([]);

  useEffect(() => {
    if (!hydrated || !notifPrefs) return;
    let alive = true;
    (async () => {
      const stockAlerts: AlertItem[] = !(notifPrefs.enabled && notifPrefs.stockAlerts)
        ? []
        : products
        .filter((p) => p.stockQuantity <= 5)
        .slice(0, 4)
        .map((p) => ({
          id: `stock-${p.id}`,
          type: 'stock' as const,
          title: p.stockQuantity <= 0 ? 'Stok bitti' : 'Kritik stok',
          description: `${p.name} — ${formatAmount(p.stockQuantity)} ${p.unit} kaldı`,
          productId: p.id,
        }));
      // Rakip uyarıları yalnızca kullanıcının girdiği gerçek fiyatlardan kurulur.
      let comparisons: Array<ReturnType<typeof buildComparison> | null>;
      if (!(notifPrefs.enabled && notifPrefs.priceAlerts)) {
        comparisons = products.map(() => null);
      } else if (isMockMode) {
        const records = await sqliteLoadCompetitorPrices().catch(() => []);
        const byProduct = new Map<string, ReturnType<typeof competitorRecordToMarketPrice>[]>();
        for (const record of records) {
          const list = byProduct.get(record.productId) ?? [];
          list.push(competitorRecordToMarketPrice(record));
          byProduct.set(record.productId, list);
        }
        comparisons = products.map((product) =>
          buildComparison(product, marketName, byProduct.get(product.id) ?? []),
        );
      } else {
        comparisons = products.map((product) =>
          buildComparison(product, marketName, []),
        );
      }
      const dealAlerts: AlertItem[] = !(notifPrefs.enabled && notifPrefs.priceAlerts)
        ? []
        : discountDeals
            .filter((d) => d.reason === 'discount' || d.reason === 'drop')
            .slice(0, 4)
            .map((d) => ({
              id: `deal-${d.id}`,
              type: 'price' as const,
              title:
                d.reason === 'discount'
                  ? `Bugün ${d.marketName}'ta indirimde`
                  : `${d.marketName} fiyatı düştü`,
              description: `${d.product.name} — ${formatTL(d.price)}${
                d.previousPrice ? ` (önceki ${formatTL(d.previousPrice)})` : ''
              } • Bizde ${formatTL(d.ourPrice)}`,
              productId: d.product.id,
            }));
      const priceAlerts: AlertItem[] = products
        .map((product, index) => ({ product, comparison: comparisons[index] }))
        .filter((item) => item.comparison && !item.comparison.ourIsCheapest)
        .sort((a, b) => b.comparison!.diffToCheapest - a.comparison!.diffToCheapest)
        .slice(0, 3)
        .map((item) => ({
          id: `price-${item.product.id}`,
          type: 'price' as const,
          title: 'Rakip daha ucuz',
          description: `${item.product.name} — ${item.comparison!.cheapest.marketName} ${formatTL(item.comparison!.cheapest.price)}`,
          productId: item.product.id,
        }));
      if (alive) setAlerts([...dealAlerts, ...stockAlerts, ...priceAlerts]);
    })();
    return () => {
      alive = false;
    };
  }, [products, marketName, hydrated, notifPrefs, discountDeals]);

  const priceAlertCount = alerts.filter((a) => a.type === 'price').length;

  if (!hydrated) {
    return (
      <View style={[styles.screen, { paddingTop: insets.top + spacing.lg }]}>
        <View style={styles.content}>
          <SkeletonBlock width="55%" height={20} opacity={pulse} />
          <SkeletonBlock width="40%" height={13} opacity={pulse} style={styles.mt8} />
          <SkeletonBlock width="100%" height={52} borderRadius={radius.pill} opacity={pulse} style={styles.mtLg} />
          <View style={styles.statsRow}>
            {[0, 1, 2].map((i) => (
              <SkeletonBlock key={i} width="31%" height={104} borderRadius={radius.lg} opacity={pulse} />
            ))}
          </View>
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.screen, { paddingTop: insets.top + spacing.sm }]}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: TAB_BAR_HEIGHT }]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void handlePullRefresh()}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        }
      >
        <View style={styles.header}>
          <View style={styles.logoWrap}>
            <Leaf size={22} color={colors.white} strokeWidth={2.2} />
          </View>
          <View style={styles.flex1}>
            <Text style={styles.logoTitle} numberOfLines={1}>
              Marketim
            </Text>
            <Text style={styles.logoSub} numberOfLines={1}>
              Akıllı Market Yönetimi
            </Text>
          </View>
          <CircleIconButton
            icon={Bell}
            onPress={() => setAlertsOpen(true)}
            backgroundColor={colors.surface}
            badge={alerts.length}
            accessibilityLabel="Bildirimler"
          />
          <Pressable
            onPress={() => router.push('/settings')}
            style={({ pressed }) => [styles.avatar, { opacity: pressed ? 0.85 : 1 }]}
            accessibilityRole="button"
            accessibilityLabel="Ayarlar"
          >
            <Text style={styles.avatarText}>{initialsOf(marketName)}</Text>
          </Pressable>
        </View>

        <View style={styles.heroCard}>
          <View style={styles.flex1}>
            <Text style={styles.heroTitle}>Merhaba 👋</Text>
            <Text style={styles.heroSub}>Bugünün verileri hazır!</Text>
          </View>
          <View style={styles.basketWrap}>
            <View style={styles.basketCircle}>
              <ShoppingBasket size={46} color={colors.primaryDark} strokeWidth={1.7} />
            </View>
            <View style={styles.basketDotTop} />
            <View style={styles.basketLeaf}>
              <Leaf size={16} color={colors.primary} strokeWidth={2} />
            </View>
          </View>
        </View>

        {backupReminder ? (
          <Pressable
            onPress={() => router.push('/settings')}
            style={({ pressed }) => [styles.backupBanner, { opacity: pressed ? 0.92 : 1 }]}
            accessibilityRole="button"
            accessibilityLabel="Verilerinizi korumak için yedek alın, Ayarlar'a git"
          >
            <View style={styles.backupBannerIconWrap}>
              <ShieldAlert size={19} color={colors.warning} strokeWidth={2.1} />
            </View>
            <View style={styles.flex1}>
              <Text style={styles.backupBannerTitle}>Verilerinizi korumak için yedek alın</Text>
              <Text style={styles.backupBannerDesc}>
                Son yedeğiniz 7 günden eski veya hiç alınmamış.
              </Text>
            </View>
            <Text style={styles.backupBannerAction}>Ayarlar</Text>
          </Pressable>
        ) : null}

        <View style={styles.todayRow}>
          <View style={styles.statWrap}>
            <StatCard
              icon={Wallet}
              label="Bugünkü Ciro"
              value={formatTL(todaySales?.revenue ?? 0)}
              sub="bugün"
            />
          </View>
          <View style={styles.statWrap}>
            <StatCard
              icon={TrendingUp}
              label="Bugünkü Kâr"
              value={formatTL(todaySales?.profit ?? 0)}
              sub="bugün"
              tone={(todaySales?.profit ?? 0) < 0 ? 'warning' : 'primary'}
            />
          </View>
          <View style={styles.statWrap}>
            <StatCard
              icon={ShoppingCart}
              label="Bugünkü Satış Adedi"
              value={String(todaySales?.saleCount ?? 0)}
              sub={`${formatAmount(todaySales?.itemCount ?? 0)} ürün`}
            />
          </View>
        </View>

        {loadError ? (
          <View style={styles.loadErrorCard}>
            <Text style={styles.loadErrorText}>
              Veriler güncel değil. Bağlantıyı kontrol edip tekrar dene.
            </Text>
            <Pressable
              onPress={() => void refresh()}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Verileri yenile"
            >
              <Text style={styles.loadErrorAction}>Tekrar Dene</Text>
            </Pressable>
          </View>
        ) : null}

        <View style={styles.searchMock}>
          <Pressable
            onPress={() =>
              router.navigate({ pathname: '/(tabs)/products', params: { focus: '1' } })
            }
            style={({ pressed }) => [styles.searchMockTrigger, { opacity: pressed ? 0.85 : 1 }]}
            accessibilityRole="search"
            accessibilityLabel="Ürün arama"
          >
            <Search size={19} color={colors.muted} strokeWidth={2.2} />
            <Text style={styles.searchMockText}>Ürün ara veya barkod girin…</Text>
          </Pressable>
          <Pressable
            onPress={() => router.navigate('/(tabs)/scan')}
            style={({ pressed }) => [
              styles.searchScanChip,
              { opacity: pressed ? 0.75 : 1 },
            ]}
            accessibilityRole="button"
            accessibilityLabel="Barkod okut"
          >
            <ScanBarcode size={18} color={colors.primary} strokeWidth={2.2} />
          </Pressable>
        </View>

        <Pressable
          onPress={() => router.navigate('/(tabs)/scan')}
          style={({ pressed }) => [
            styles.scanButton,
            { opacity: pressed ? 0.92 : 1, transform: [{ scale: pressed ? 0.985 : 1 }] },
          ]}
          accessibilityRole="button"
          accessibilityLabel="Barkod oku"
        >
          <ScanBarcode size={23} color={colors.white} strokeWidth={2.1} />
          <Text style={styles.scanButtonText}>Barkod Oku</Text>
          <ArrowRight size={20} color={colors.white} strokeWidth={2.3} />
        </Pressable>

        <Pressable
          onPress={() => router.push('/quick-sale')}
          style={({ pressed }) => [
            styles.quickSaleButton,
            { opacity: pressed ? 0.92 : 1, transform: [{ scale: pressed ? 0.985 : 1 }] },
          ]}
          accessibilityRole="button"
          accessibilityLabel="Hızlı satış, kasayı aç"
        >
          <ShoppingCart size={23} color={colors.white} strokeWidth={2.1} />
          <Text style={styles.quickSaleButtonText}>Hızlı Satış / Kasa</Text>
          <ArrowRight size={20} color={colors.white} strokeWidth={2.3} />
        </Pressable>

        <Pressable
          onPress={() => router.push('/import-prices')}
          style={({ pressed }) => [
            styles.importButton,
            { opacity: pressed ? 0.92 : 1, transform: [{ scale: pressed ? 0.985 : 1 }] },
          ]}
          accessibilityRole="button"
          accessibilityLabel="Excel veya PDF fiyat listesi yükle"
        >
          <FileUp size={21} color={colors.primaryDark} strokeWidth={2.2} />
          <Text style={styles.importButtonText}>Fiyat Listesi Yükle (XLSX / PDF)</Text>
          <ArrowRight size={19} color={colors.primaryDark} strokeWidth={2.3} />
        </Pressable>

        <View style={styles.statsRow}>
          <Pressable
            onPress={() => router.navigate({ pathname: '/(tabs)/products', params: { favorites: '1' } })}
            style={({ pressed }) => [styles.statWrap, { opacity: pressed ? 0.88 : 1 }]}
            accessibilityRole="button"
            accessibilityLabel={`Favori ürünler, ${favoriteIds.length} ürün`}
          >
            <StatCard
              icon={Package}
              label="Ürün"
              value={products.length.toLocaleString('tr-TR')}
              sub={`${favoriteIds.length} favori`}
            />
          </Pressable>
          <Pressable
            onPress={() => router.navigate('/(tabs)/products')}
            style={({ pressed }) => [styles.statWrap, { opacity: pressed ? 0.88 : 1 }]}
            accessibilityRole="button"
            accessibilityLabel={`Toplam stok ${formatAmount(stats.totalStock)}, ${stats.lowStockCount} kritik ürün`}
          >
            <StatCard
              icon={Boxes}
              label="Toplam Stok"
              value={formatAmount(stats.totalStock)}
              sub={
                stats.lowStockCount > 0
                  ? `${stats.lowStockCount} kritik`
                  : 'hepsi yeterli'
              }
              tone={stats.lowStockCount > 0 ? 'warning' : 'primary'}
            />
          </Pressable>
          <Pressable
            onPress={() => router.navigate('/(tabs)/compare')}
            style={({ pressed }) => [styles.statWrap, { opacity: pressed ? 0.88 : 1 }]}
            accessibilityRole="button"
            accessibilityLabel={`Ortalama kâr oranı ${formatPercent(stats.avgMargin)}`}
          >
            <StatCard
              icon={Percent}
              label="Ort. Kâr Oranı"
              value={formatPercent(stats.avgMargin)}
              sub="ürün ortalaması"
            />
          </Pressable>
        </View>

        {discountDeals.length > 0 || autoSyncingPrices ? (
          <View style={styles.dealsSection}>
            <SectionHeader
              title="Bugün İndirimde / Fiyatı Düşenler"
              subtitle={
                autoSyncingPrices
                  ? 'Diğer market fiyatları arka planda güncelleniyor…'
                  : 'Diğer marketlerde indirim veya ani düşüş tespit edilen ürünler'
              }
            />
            {discountDeals.slice(0, 6).map((deal) => (
              <Pressable
                key={deal.id}
                onPress={() =>
                  router.navigate({
                    pathname: '/(tabs)/compare',
                    params: { productId: deal.product.id },
                  })
                }
                style={({ pressed }) => [
                  styles.dealCard,
                  shadowCard,
                  { opacity: pressed ? 0.9 : 1 },
                ]}
                accessibilityRole="button"
              >
                <View style={styles.dealBadgeWrap}>
                  <Text style={styles.dealBadgeText}>
                    {deal.reason === 'discount'
                      ? deal.promotionText || 'İNDİRİM'
                      : deal.reason === 'drop'
                        ? `-%${deal.dropPercent ?? 0} DÜŞTÜ`
                        : `-%${deal.dropPercent ?? 0} UCUZ`}
                  </Text>
                </View>
                <View style={styles.dealBody}>
                  <Text style={styles.dealTitle} numberOfLines={1}>
                    {deal.product.name}
                  </Text>
                  <Text style={styles.dealSub} numberOfLines={2}>
                    Bugün <Text style={styles.dealMarket}>{deal.marketName}</Text>
                    {deal.reason === 'discount'
                      ? `'ta indirimde: `
                      : deal.reason === 'drop'
                        ? `'ta fiyatı düştü: `
                        : `'ta daha ucuz: `}
                    <Text style={styles.dealPrice}>{formatTL(deal.price)}</Text>
                    {deal.previousPrice && deal.previousPrice > deal.price
                      ? ` (eski ${formatTL(deal.previousPrice)})`
                      : ''}
                    {` • Bizde ${formatTL(deal.ourPrice)}`}
                  </Text>
                </View>
                <ArrowRight size={17} color={colors.mutedDark} strokeWidth={2.2} />
              </Pressable>
            ))}
          </View>
        ) : null}

        {priceAlertCount > 0 ? (
          <Pressable
            onPress={() => router.navigate('/(tabs)/compare')}
            style={({ pressed }) => [styles.insightCard, { opacity: pressed ? 0.92 : 1 }]}
            accessibilityRole="button"
          >
            <View style={styles.insightIconWrap}>
              <TrendingDown size={20} color={colors.warning} strokeWidth={2.2} />
            </View>
            <View style={styles.flex1}>
              <Text style={styles.insightTitle}>Rakipte daha ucuz ürünler var</Text>
              <Text style={styles.insightDesc}>
                {priceAlertCount} üründe en ucuz fiyat başka markette. Fiyatları karşılaştır.
              </Text>
            </View>
          </Pressable>
        ) : null}

        <View style={styles.section}>
          <SectionHeader
            title="Son Eklenen Ürünler"
            actionLabel="Tümünü Gör"
            onAction={() => router.navigate('/(tabs)/products')}
          />
          {recentProducts.length > 0 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.miniRow}
            >
              {recentProducts.map((product) => (
                <ProductMiniCard
                  key={product.id}
                  product={product}
                  onPress={() => router.push(`/product/${product.id}`)}
                />
              ))}
            </ScrollView>
          ) : (
            <View>
              <Text style={styles.mutedText}>Henüz ürün eklenmedi.</Text>
              <Pressable
                onPress={() => router.push('/product/new')}
                hitSlop={8}
                accessibilityRole="button"
              >
                <Text style={styles.emptyActionText}>İlk Ürünü Ekle</Text>
              </Pressable>
            </View>
          )}
        </View>

        <View style={styles.section}>
          <SectionHeader title="Son Fiyat Değişiklikleri" />
          <View style={[styles.listCard, shadowCard]}>
            {priceChanges.length > 0 ? (
              priceChanges.map((item, index) => {
                const product = item.product!;
                const up = item.delta > 0;
                const flat = item.delta === 0;
                return (
                  <Pressable
                    key={item.entry.id}
                    onPress={() => router.push(`/product/${product.id}`)}
                    style={({ pressed }) => [
                      styles.changeRow,
                      index > 0 && styles.changeRowBorder,
                      { opacity: pressed ? 0.8 : 1 },
                    ]}
                    accessibilityRole="button"
                  >
                    <ProductImage
                      uri={product.imageUrl}
                      name={product.name}
                      category={product.category}
                      width={44}
                      height={44}
                      borderRadius={radius.md}
                      iconSize={18}
                    />
                    <View style={styles.flex1}>
                      <Text style={styles.changeName} numberOfLines={1}>
                        {product.name}
                      </Text>
                      <Text style={styles.changeMeta}>
                        {relativeTimeTr(item.entry.changedAt)} • {formatDateTime(item.entry.changedAt)}
                      </Text>
                    </View>
                    <View style={styles.changeRight}>
                      <Text style={styles.changePrice}>{formatTL(item.entry.salePrice)}</Text>
                      {!flat ? (
                        <View
                          style={[
                            styles.deltaChip,
                            { backgroundColor: up ? colors.warningSoft : colors.successSoft },
                          ]}
                        >
                          {up ? (
                            <TrendingUp size={12} color={colors.warning} strokeWidth={2.4} />
                          ) : (
                            <TrendingDown size={12} color={colors.success} strokeWidth={2.4} />
                          )}
                          <Text
                            style={[
                              styles.deltaText,
                              { color: up ? colors.warning : colors.success },
                            ]}
                          >
                            {formatSignedTL(item.delta)}
                          </Text>
                        </View>
                      ) : null}
                    </View>
                  </Pressable>
                );
              })
            ) : (
              <Text style={styles.mutedText}>Fiyat değişikliği geçmişi burada görünecek.</Text>
            )}
          </View>
        </View>
      </ScrollView>

      <Modal visible={alertsOpen} transparent animationType="fade" onRequestClose={() => setAlertsOpen(false)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setAlertsOpen(false)}>
          <Pressable style={styles.sheet} onPress={(e) => e.stopPropagation()}>
            <View style={styles.sheetHandle} />
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>Bildirimler</Text>
              <Pressable onPress={() => setAlertsOpen(false)} hitSlop={8} accessibilityLabel="Kapat">
                <X size={20} color={colors.mutedDark} strokeWidth={2.2} />
              </Pressable>
            </View>
            {notifPrefs && !notifPrefs.enabled ? (
              <View style={styles.allGood}>
                <Bell size={30} color={colors.muted} strokeWidth={1.8} />
                <Text style={styles.allGoodTitle}>Bildirimler kapalı</Text>
                <Text style={styles.allGoodDesc}>
                  Kritik stok ve fiyat uyarıları şu an gösterilmiyor.
                </Text>
                <Pressable
                  onPress={() => {
                    setAlertsOpen(false);
                    router.push('/settings');
                  }}
                  hitSlop={8}
                  accessibilityRole="button"
                >
                  <Text style={styles.emptyActionText}>Bildirim Ayarlarına Git</Text>
                </Pressable>
              </View>
            ) : alerts.length > 0 ? (
              alerts.map((alert) => (
                <Pressable
                  key={alert.id}
                  onPress={() => {
                    setAlertsOpen(false);
                    router.push(`/product/${alert.productId}`);
                  }}
                  style={({ pressed }) => [styles.alertRow, { opacity: pressed ? 0.85 : 1 }]}
                  accessibilityRole="button"
                >
                  <View
                    style={[
                      styles.alertIconWrap,
                      {
                        backgroundColor:
                          alert.type === 'stock' ? colors.warningSoft : colors.goldSoft,
                      },
                    ]}
                  >
                    {alert.type === 'stock' ? (
                      <Package size={17} color={colors.warning} strokeWidth={2.1} />
                    ) : (
                      <TrendingDown size={17} color={colors.gold} strokeWidth={2.1} />
                    )}
                  </View>
                  <View style={styles.flex1}>
                    <Text style={styles.alertTitle}>{alert.title}</Text>
                    <Text style={styles.alertDesc} numberOfLines={2}>
                      {alert.description}
                    </Text>
                  </View>
                </Pressable>
              ))
            ) : (
              <View style={styles.allGood}>
                <CheckCircle2 size={30} color={colors.success} strokeWidth={1.8} />
                <Text style={styles.allGoodTitle}>Her şey yolunda</Text>
                <Text style={styles.allGoodDesc}>
                  Kritik stok veya fiyat uyarısı bulunmuyor.
                </Text>
              </View>
            )}
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { paddingHorizontal: spacing.lg },
  flex1: { flex: 1 },
  mt8: { marginTop: spacing.sm },
  mtLg: { marginTop: spacing.lg },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginBottom: spacing.lg },
  logoWrap: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoTitle: { fontSize: 19, fontWeight: '800', color: colors.ink, letterSpacing: -0.3 },
  logoSub: { fontSize: 12, color: colors.primaryDark, fontWeight: '600', marginTop: 1 },
  avatar: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: colors.primary,
    borderWidth: 2,
    borderColor: colors.primaryTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { color: colors.white, fontSize: 14, fontWeight: '800' },
  heroCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.mint,
    borderRadius: radius.xl,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.lg,
    marginBottom: spacing.lg,
  },
  heroTitle: { fontSize: 24, fontWeight: '800', color: colors.ink, letterSpacing: -0.3 },
  heroSub: { fontSize: 14, color: colors.inkSoft, marginTop: 4, fontWeight: '500' },
  basketWrap: { width: 92, height: 92, alignItems: 'center', justifyContent: 'center' },
  basketCircle: {
    width: 84,
    height: 84,
    borderRadius: 42,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  basketDotTop: {
    position: 'absolute',
    top: 2,
    right: 14,
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.primaryTint,
  },
  basketLeaf: { position: 'absolute', bottom: 0, left: 4 },
  searchMock: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.pill,
    paddingLeft: spacing.lg,
    paddingRight: spacing.sm,
    height: 54,
    marginBottom: spacing.md,
    ...shadowCard,
  },
  searchMockTrigger: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    height: '100%',
  },
  searchMockText: { flex: 1, fontSize: 15, color: colors.muted },
  searchScanChip: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scanButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
    backgroundColor: colors.primary,
    borderRadius: radius.lg,
    height: 58,
    paddingHorizontal: spacing.lg,
    marginBottom: spacing.lg,
    ...shadowCard,
  },
  scanButtonText: { color: colors.white, fontSize: 17, fontWeight: '800', flex: 1, textAlign: 'center' },
  quickSaleButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
    backgroundColor: colors.primaryDeep,
    borderRadius: radius.lg,
    height: 58,
    paddingHorizontal: spacing.lg,
    marginBottom: spacing.md,
    ...shadowCard,
  },
  quickSaleButtonText: { color: colors.white, fontSize: 17, fontWeight: '800', flex: 1, textAlign: 'center' },
  importButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.primary,
    borderRadius: radius.lg,
    height: 52,
    paddingHorizontal: spacing.lg,
    marginBottom: spacing.lg,
  },
  importButtonText: { color: colors.primaryDark, fontSize: 15, fontWeight: '800', flex: 1, textAlign: 'center' },
  dealsSection: { marginBottom: spacing.lg },
  dealCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  dealBadgeWrap: {
    backgroundColor: colors.dangerSoft,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.sm,
  },
  dealBadgeText: { fontSize: 10.5, fontWeight: '800', color: colors.danger },
  dealBody: { flex: 1 },
  dealTitle: { fontSize: 14, fontWeight: '800', color: colors.ink },
  dealSub: { fontSize: 12.5, color: colors.mutedDark, marginTop: 2, lineHeight: 17 },
  dealMarket: { fontWeight: '800', color: colors.ink },
  dealPrice: { fontWeight: '800', color: colors.danger },
  todayRow: { flexDirection: 'row', gap: spacing.md, marginBottom: spacing.lg },
  backupBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.warningSoft,
    borderWidth: 1,
    borderColor: colors.goldSoft,
    borderRadius: radius.lg,
    padding: spacing.lg,
    marginBottom: spacing.lg,
  },
  backupBannerIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backupBannerTitle: { fontSize: 14.5, fontWeight: '800', color: colors.ink },
  backupBannerDesc: { fontSize: 12.5, color: colors.inkSoft, marginTop: 2, lineHeight: 17 },
  backupBannerAction: { fontSize: 14, fontWeight: '800', color: colors.primaryDark },
  addCard: {
    flex: 1,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.xl,
    padding: spacing.lg,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  addIconWrap: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addTitle: { color: colors.ink, fontSize: 16, fontWeight: '800' },
  addSub: { color: colors.mutedDark, fontSize: 12.5, marginTop: 2 },
  statsRow: { flexDirection: 'row', gap: spacing.md, marginBottom: spacing.lg },
  loadErrorCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    backgroundColor: colors.dangerSoft,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    marginBottom: spacing.lg,
  },
  loadErrorText: { flex: 1, fontSize: 13, color: colors.danger, fontWeight: '600', lineHeight: 18 },
  loadErrorAction: { fontSize: 13.5, color: colors.danger, fontWeight: '800' },
  insightCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.warningSoft,
    borderRadius: radius.lg,
    padding: spacing.lg,
    marginBottom: spacing.lg,
  },
  insightIconWrap: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  insightTitle: { fontSize: 15, fontWeight: '800', color: colors.ink },
  insightDesc: { fontSize: 13, color: colors.inkSoft, marginTop: 3, lineHeight: 18 },
  section: { marginBottom: spacing.xxl },
  miniRow: { gap: spacing.md, paddingRight: spacing.sm },
  mutedText: { fontSize: 14, color: colors.mutedDark },
  listCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.md,
  },
  changeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
  },
  changeRowBorder: { borderTopWidth: 1, borderTopColor: colors.border },
  changeName: { fontSize: 14.5, fontWeight: '700', color: colors.ink },
  changeMeta: { fontSize: 12, color: colors.mutedDark, marginTop: 2 },
  changeRight: { alignItems: 'flex-end', gap: 4 },
  changePrice: { fontSize: 15, fontWeight: '800', color: colors.ink },
  deltaChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: radius.pill,
  },
  deltaText: { fontSize: 11.5, fontWeight: '800' },
  modalBackdrop: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xxl,
    maxHeight: '75%',
  },
  sheetHandle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.borderStrong,
    marginBottom: spacing.md,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
  },
  sheetTitle: { fontSize: 18, fontWeight: '800', color: colors.ink },
  alertRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.md },
  alertIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  alertTitle: { fontSize: 14.5, fontWeight: '700', color: colors.ink },
  alertDesc: { fontSize: 12.5, color: colors.mutedDark, marginTop: 2 },
  allGood: { alignItems: 'center', paddingVertical: spacing.xxl },
  allGoodTitle: { fontSize: 16, fontWeight: '800', color: colors.ink, marginTop: spacing.md },
  allGoodDesc: { fontSize: 13.5, color: colors.mutedDark, marginTop: spacing.xs, textAlign: 'center' },
  statWrap: { flex: 1 },
  emptyActionText: { fontSize: 14, color: colors.primaryDark, fontWeight: '800', marginTop: spacing.sm },
});