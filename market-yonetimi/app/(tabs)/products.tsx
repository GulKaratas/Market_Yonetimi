import { useLocalSearchParams, router } from 'expo-router';
import {
  ArrowDownWideNarrow,
  BarChart3,
  Check,
  FileUp,
  Heart,
  LayoutGrid,
  List,
  Plus,
  RefreshCw,
  ScanBarcode,
  X,
} from 'lucide-react-native';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  FlatList,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { EmptyState } from '../../src/components/EmptyState';
import { useCompetitorPricesByProduct } from '../../src/components/MarketPriceBadges';
import { ProductGridCard, ProductListCard } from '../../src/components/ProductCard';
import { useToast } from '../../src/components/Toast';
import { Chip, CircleIconButton } from '../../src/components/primitives';
import { ProductGridSkeleton, usePulse } from '../../src/components/Skeleton';
import { SearchBar, SearchTrailingButton } from '../../src/components/SearchBar';
import { ALL_FILTER, CATEGORIES } from '../../src/constants';
import { marketPriceService } from '../../src/services/marketPriceService';
import {
  filterProducts,
  getBrands,
  sortProducts,
} from '../../src/services/productService';
import { useStore } from '../../src/store/StoreContext';
import { TAB_BAR_HEIGHT, colors, radius, shadowFloating, spacing } from '../../src/theme/theme';
import type { Product, ProductSort } from '../../src/types';

type ViewMode = 'grid' | 'list';

const SORT_OPTIONS: { value: ProductSort; label: string }[] = [
  { value: 'newest', label: 'Yeni eklenene göre' },
  { value: 'priceAsc', label: 'Fiyat: Düşükten yükseğe' },
  { value: 'priceDesc', label: 'Fiyat: Yüksekten düşüğe' },
  { value: 'marginDesc', label: 'Kâr oranı: Yüksekten düşüğe' },
  { value: 'nameAsc', label: 'İsim: A’dan Z’ye' },
];

export default function ProductsScreen() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ q?: string; focus?: string; favorites?: string }>();
  const { products, hydrated, favoriteIds, refresh } = useStore();
  const toast = useToast();
  const pulse = usePulse();
  const [priceTick, setPriceTick] = useState(0);
  const pricesByProduct = useCompetitorPricesByProduct(priceTick);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkProgress, setBulkProgress] = useState<{ done: number; total: number } | null>(null);

  const [query, setQuery] = useState(params.q ?? '');
  const [category, setCategory] = useState<string>(ALL_FILTER);
  const [brand, setBrand] = useState<string>(ALL_FILTER);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [sort, setSort] = useState<ProductSort>('newest');
  const [viewMode, setViewMode] = useState<ViewMode>('list');
  const [sortOpen, setSortOpen] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const searchRef = useRef<{ focus: () => void } | null>(null);

  useEffect(() => {
    if (typeof params.q === 'string') setQuery(params.q);
  }, [params.q]);

  useEffect(() => {
    if (params.favorites === '1') setFavoritesOnly(true);
  }, [params.favorites]);

  // Ana sayfadaki arama kutusundan gelindiyse klavyeyi aç.
  useEffect(() => {
    if (params.focus === '1') {
      const timer = setTimeout(() => searchRef.current?.focus(), 350);
      return () => clearTimeout(timer);
    }
  }, [params.focus]);

  const categories = useMemo(() => {
    const all = [ALL_FILTER, ...CATEGORIES];
    const extras = Array.from(new Set(products.map((p) => p.category))).filter(
      (c) => !all.includes(c as (typeof CATEGORIES)[number]) && c.trim().length > 0,
    );
    return [...all, ...extras];
  }, [products]);

  const brands = useMemo(() => getBrands(products), [products]);

  const filtered = useMemo(() => {
    const base = filterProducts(products, { query, category, brand });
    const visible = favoritesOnly
      ? base.filter((p) => favoriteIds.includes(p.id))
      : base;
    return sortProducts(visible, sort);
  }, [products, query, category, brand, sort, favoritesOnly, favoriteIds]);

  const filtersActive =
    query.trim().length > 0 ||
    category !== ALL_FILTER ||
    brand !== ALL_FILTER ||
    favoritesOnly;

  const clearFilters = () => {
    setQuery('');
    setCategory(ALL_FILTER);
    setBrand(ALL_FILTER);
    setFavoritesOnly(false);
  };

  const openProduct = (product: Product) => router.push(`/product/${product.id}`);

  const handleBulkUpdatePrices = async () => {
    if (bulkBusy || products.length === 0) return;
    setBulkBusy(true);
    setBulkProgress({ done: 0, total: products.length });
    try {
      const summary = await marketPriceService.fetchLiveMarketPricesForProducts(products, {
        onProgress: (done, total) => setBulkProgress({ done, total }),
      });
      setPriceTick((tick) => tick + 1);
      if (summary.updatedCount > 0) {
        await refresh().catch(() => undefined);
        toast(
          `${summary.updatedCount}/${summary.total} ürünün BİM, A101, Tarım Kredi ve Migros canlı fiyatları güncellendi`,
          'success',
        );
      } else {
        toast(
          'Canlı fiyat eşleşmesi bulunamadı; kayıtlı fiyatlar gösteriliyor.',
          'warning',
        );
      }
    } catch (error) {
      console.warn('Toplu fiyat güncelleme başarısız:', error);
      toast('Fiyatlar güncellenemedi. Bağlantını kontrol edip tekrar dene.', 'error');
    } finally {
      setBulkBusy(false);
      setBulkProgress(null);
    }
  };

  if (!hydrated) {
    return (
      <View style={[styles.screen, { paddingTop: insets.top + spacing.lg }]}>
        <View style={styles.content}>
          <ProductGridSkeleton opacity={pulse} />
          <ProductGridSkeleton opacity={pulse} />
          <ProductGridSkeleton opacity={pulse} />
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.screen, { paddingTop: insets.top + spacing.sm }]}>
      <View style={styles.headerRow}>
        <View style={styles.flex1}>
          <Text style={styles.title}>Ürünlerim</Text>
          <Text style={styles.subtitle}>{products.length} ürün kayıtlı</Text>
        </View>
        <CircleIconButton
          icon={FileUp}
          onPress={() => router.push('/import-prices')}
          backgroundColor={colors.surface}
          accessibilityLabel="Fiyat listesi yükle"
        />
        <CircleIconButton
          icon={BarChart3}
          onPress={() => setSortOpen(true)}
          backgroundColor={colors.surface}
          accessibilityLabel="Sıralama seçenekleri"
        />
      </View>

      <View style={styles.content}>
        <SearchBar
          value={query}
          onChangeText={setQuery}
          placeholder="Ürün adı, marka veya barkod ara…"
          autoFocus={params.focus === '1'}
          textInputRef={searchRef}
          trailing={
            <SearchTrailingButton
              icon={ScanBarcode}
              onPress={() => router.navigate('/(tabs)/scan')}
              accessibilityLabel="Barkod okut"
            />
          }
        />

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.horizontalChips}
          style={styles.horizontalChipsScroll}
        >
          {categories.map((cat) => (
            <Chip
              key={cat}
              label={cat}
              selected={category === cat}
              onPress={() => setCategory(cat)}
            />
          ))}
        </ScrollView>

        <View style={styles.filterToolbar}>
          {brands.length > 1 ? (
            <Pressable
              onPress={() => setFilterOpen(true)}
              style={[
                styles.toolbarPill,
                brand !== ALL_FILTER && styles.toolbarPillActive,
              ]}
              accessibilityRole="button"
              accessibilityLabel="Marka filtresi"
            >
              <Text
                style={[
                  styles.toolbarPillText,
                  brand !== ALL_FILTER && styles.toolbarPillTextActive,
                ]}
                numberOfLines={1}
              >
                {brand !== ALL_FILTER ? `Marka: ${brand}` : 'Marka Seç'}
              </Text>
            </Pressable>
          ) : null}

          <Pressable
            onPress={() => setFavoritesOnly((v) => !v)}
            style={({ pressed }) => [
              styles.toolbarPill,
              favoritesOnly && styles.favoritesChipActive,
              { opacity: pressed ? 0.85 : 1 },
            ]}
            accessibilityRole="button"
            accessibilityState={{ selected: favoritesOnly }}
            accessibilityLabel={`Favoriler, ${favoriteIds.length} ürün`}
          >
            <Heart
              size={14}
              color={favoritesOnly ? colors.white : colors.danger}
              fill={favoritesOnly ? colors.white : 'none'}
              strokeWidth={2.2}
            />
            <Text
              style={[
                styles.toolbarPillText,
                favoritesOnly && styles.favoritesChipTextActive,
              ]}
            >
              Favoriler ({favoriteIds.length})
            </Text>
          </Pressable>

          {filtersActive ? (
            <Pressable onPress={clearFilters} hitSlop={6} accessibilityRole="button">
              <Text style={styles.clearText}>Temizle</Text>
            </Pressable>
          ) : null}
        </View>

        <View style={styles.viewRow}>
          <View style={styles.flex1}>
            <Text style={styles.resultText}>
              {filtered.length} ürün listeleniyor
            </Text>
          </View>
          <View style={styles.viewToggle}>
            <Pressable
              onPress={() => setViewMode('grid')}
              style={[
                styles.toggleButton,
                viewMode === 'grid' && styles.toggleButtonActive,
              ]}
              accessibilityRole="button"
              accessibilityLabel="Izgara görünümü"
            >
              <LayoutGrid
                size={17}
                color={viewMode === 'grid' ? colors.primaryDark : colors.mutedDark}
                strokeWidth={2.2}
              />
            </Pressable>
            <Pressable
              onPress={() => setViewMode('list')}
              style={[
                styles.toggleButton,
                viewMode === 'list' && styles.toggleButtonActive,
              ]}
              accessibilityRole="button"
              accessibilityLabel="Liste görünümü"
            >
              <List
                size={17}
                color={viewMode === 'list' ? colors.primaryDark : colors.mutedDark}
                strokeWidth={2.2}
              />
            </Pressable>
          </View>
        </View>
      </View>

      {filtered.length === 0 ? (
        <View style={styles.emptyWrap}>
          {products.length === 0 ? (
            <EmptyState
              title="Henüz ürün yok"
              description="İlk ürününü ekleyerek envanterini oluştur. Barkod okutarak da hızlıca kayıt açabilirsin."
              actionLabel="İlk Ürünü Ekle"
              onAction={() => router.push('/product/new')}
            />
          ) : favoritesOnly && favoriteIds.length === 0 ? (
            <EmptyState
              title="Henüz favori ürün yok"
              description="Bir ürünün detayında kalp simgesine dokunarak favorilere ekleyebilirsin."
              actionLabel="Tüm Ürünleri Göster"
              onAction={() => setFavoritesOnly(false)}
            />
          ) : (
            <EmptyState
              title="Ürün bulunamadı"
              description="Arama yazını ya da filtrelerini değiştirerek tekrar dene."
              actionLabel="Filtreleri Temizle"
              onAction={clearFilters}
              secondaryActionLabel="Yeni Ürün Ekle"
              onSecondaryAction={() => router.push('/product/new')}
            />
          )}
        </View>
      ) : (
        <FlatList
          key={viewMode}
          data={filtered}
          keyExtractor={(item) => item.id}
          numColumns={viewMode === 'grid' ? 2 : 1}
          columnWrapperStyle={viewMode === 'grid' ? styles.gridColumns : undefined}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          renderItem={({ item }) =>
            viewMode === 'grid' ? (
              <View style={styles.gridItem}>
                <ProductGridCard
                  product={item}
                  onPress={() => openProduct(item)}
                  competitorPrices={pricesByProduct.get(item.id)}
                />
              </View>
            ) : (
              <View style={styles.listItem}>
                <ProductListCard
                  product={item}
                  onPress={() => openProduct(item)}
                  competitorPrices={pricesByProduct.get(item.id)}
                />
              </View>
            )
          }
        />
      )}

      <Pressable
        onPress={() => router.push('/product/new')}
        style={({ pressed }) => [
          styles.fab,
          shadowFloating,
          { bottom: insets.bottom + TAB_BAR_HEIGHT - 22 },
          { opacity: pressed ? 0.9 : 1, transform: [{ scale: pressed ? 0.97 : 1 }] },
        ]}
        accessibilityRole="button"
        accessibilityLabel="Ürün ekle"
      >
        <Plus size={26} color={colors.white} strokeWidth={2.6} />
      </Pressable>

      <Modal visible={filterOpen} transparent animationType="fade" onRequestClose={() => setFilterOpen(false)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setFilterOpen(false)}>
          <Pressable style={styles.sheet} onPress={(e) => e.stopPropagation()}>
            <View style={styles.sheetHandle} />
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>Marka Seç</Text>
              <Pressable onPress={() => setFilterOpen(false)} hitSlop={10}>
                <X size={20} color={colors.mutedDark} />
              </Pressable>
            </View>
            <ScrollView style={{ maxHeight: 360 }} showsVerticalScrollIndicator={false}>
              {[ALL_FILTER, ...brands].map((item) => {
                const selected = brand === item;
                return (
                  <Pressable
                    key={item}
                    onPress={() => {
                      setBrand(item);
                      setFilterOpen(false);
                    }}
                    style={[styles.sortRow, selected && styles.sortRowSelected]}
                  >
                    <Text
                      style={[
                        styles.sortLabel,
                        { color: selected ? colors.primaryDark : colors.ink },
                      ]}
                    >
                      {item === ALL_FILTER ? 'Tüm Markalar' : item}
                    </Text>
                    {selected ? <Check size={18} color={colors.primary} strokeWidth={2.5} /> : null}
                  </Pressable>
                );
              })}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal visible={sortOpen} transparent animationType="fade" onRequestClose={() => setSortOpen(false)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setSortOpen(false)}>
          <Pressable style={styles.sheet} onPress={(e) => e.stopPropagation()}>
            <View style={styles.sheetHandle} />
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>Sırala</Text>
              <Pressable onPress={() => setSortOpen(false)} hitSlop={8} accessibilityLabel="Kapat">
                <X size={20} color={colors.mutedDark} strokeWidth={2.2} />
              </Pressable>
            </View>
            {SORT_OPTIONS.map((option) => {
              const selected = sort === option.value;
              return (
                <Pressable
                  key={option.value}
                  onPress={() => {
                    setSort(option.value);
                    setSortOpen(false);
                  }}
                  style={({ pressed }) => [
                    styles.sortRow,
                    selected && styles.sortRowSelected,
                    { opacity: pressed ? 0.85 : 1 },
                  ]}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                >
                  <ArrowDownWideNarrow
                    size={18}
                    color={selected ? colors.primary : colors.mutedDark}
                    strokeWidth={2.1}
                  />
                  <Text
                    style={[
                      styles.sortLabel,
                      { color: selected ? colors.primaryDark : colors.ink },
                    ]}
                  >
                    {option.label}
                  </Text>
                  {selected ? (
                    <Check size={18} color={colors.primary} strokeWidth={2.6} />
                  ) : null}
                </Pressable>
              );
            })}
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
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    marginBottom: spacing.md,
  },
  title: { fontSize: 24, fontWeight: '800', color: colors.ink, letterSpacing: -0.4 },
  subtitle: { fontSize: 13.5, color: colors.mutedDark, marginTop: 2 },
  viewToggle: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.pill,
    padding: 3,
    gap: 2,
  },
  toggleButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toggleButtonActive: { backgroundColor: colors.primarySoft },
  chipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginTop: spacing.md,
  },
  horizontalChipsScroll: { marginTop: spacing.md },
  horizontalChips: { gap: spacing.xs, paddingRight: spacing.lg },
  filterToolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  toolbarPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  toolbarPillActive: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primary,
  },
  toolbarPillText: { fontSize: 12.5, fontWeight: '700', color: colors.inkSoft },
  toolbarPillTextActive: { color: colors.primaryDark },
  brandChipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginTop: spacing.sm,
  },
  resultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.md,
  },
  // viewRow stilleri yukarıda tanımlı
  resultText: { fontSize: 13, color: colors.mutedDark, fontWeight: '600' },
  clearText: { fontSize: 13, color: colors.primary, fontWeight: '700' },
  emptyWrap: { flex: 1, justifyContent: 'center' },
  listContent: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: TAB_BAR_HEIGHT + 28,
  },
  gridColumns: { gap: spacing.md },
  gridItem: { flex: 1, marginBottom: spacing.md },
  listItem: { marginBottom: spacing.md },
  fab: {
    position: 'absolute',
    right: spacing.lg,
    width: 58,
    height: 58,
    borderRadius: 29,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primary,
  },
  fabText: { color: colors.white, fontSize: 15, fontWeight: '800' },
  viewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginTop: spacing.md,
  },
  modalBackdrop: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xxl,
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
  sortRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
  },
  sortRowSelected: { backgroundColor: colors.primarySoft },
  sortLabel: { flex: 1, fontSize: 15, fontWeight: '600' },
  favoritesChip: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    marginTop: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  favoritesChipActive: { backgroundColor: colors.danger, borderColor: colors.danger },
  favoritesChipText: { fontSize: 13, fontWeight: '700', color: colors.danger },
  favoritesChipTextActive: { color: colors.white },
  bulkUpdateButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    marginTop: spacing.md,
    paddingVertical: 10,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.primaryTint,
    backgroundColor: colors.primarySoft,
  },
  bulkUpdateText: { fontSize: 13, fontWeight: '800', color: colors.primaryDark },
});