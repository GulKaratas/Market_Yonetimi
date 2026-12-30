import { router, useLocalSearchParams } from 'expo-router';
import {
  Check,
  Info,
  Pencil,
  Plus,
  RefreshCw,
  Share2,
  Store,
  Trash2,
  Trophy,
} from 'lucide-react-native';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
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
import { COMPETITOR_MARKETS } from '../../src/data/markets';
import {
  fetchComparison,
  marketPriceService,
} from '../../src/services/marketPriceService';
import type { ComparisonRow, PriceComparison } from '../../src/types';
import { filterProducts } from '../../src/services/productService';
import { useStore } from '../../src/store/StoreContext';
import { TAB_BAR_HEIGHT, colors, radius, shadowCard, spacing } from '../../src/theme/theme';
import { formatDateTime, relativeTimeTr } from '../../src/utils/date';
import { formatTL, parsePriceInput, round2, toInputString } from '../../src/utils/money';

export default function CompareScreen() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ productId?: string }>();
  const { products, marketName, hydrated, updateProduct } = useStore();
  const toast = useToast();
  const pulse = usePulse();

  const [selectedId, setSelectedId] = useState<string | null>(params.productId ?? null);
  const [query, setQuery] = useState('');
  const [comparison, setComparison] = useState<PriceComparison | null>(null);
  const [loading, setLoading] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [presetMarket, setPresetMarket] = useState<string>(COMPETITOR_MARKETS[0].name);
  const [customMarket, setCustomMarket] = useState('');
  const [priceInput, setPriceInput] = useState('');
  const [savingPrice, setSavingPrice] = useState(false);
  const [liveBusy, setLiveBusy] = useState(false);
  const [ourEditOpen, setOurEditOpen] = useState(false);
  const [ourPriceInput, setOurPriceInput] = useState('');
  const [savingOurPrice, setSavingOurPrice] = useState(false);
  const autoFetchedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (params.productId) setSelectedId(params.productId);
  }, [params.productId]);

  useEffect(() => {
    setEditingId(null);
    setCustomMarket('');
    setPriceInput('');
    setPresetMarket(COMPETITOR_MARKETS[0].name);
    setFormOpen(false);
    setOurEditOpen(false);
    setOurPriceInput('');
  }, [selectedId]);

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
        if (cancelled) return;
        setComparison(data);
        setLoading(false);
        // Rakip fiyatı henüz yoksa otomatik olarak marketfiyati.org.tr'den canlı çek.
        if (data.rows.length <= 1 && !autoFetchedRef.current.has(selected.id)) {
          autoFetchedRef.current.add(selected.id);
          setLiveBusy(true);
          marketPriceService
            .fetchLiveMarketPrices(selected)
            .then((res) => {
              if (!cancelled && res.fromApi) {
                setRefreshTick((t) => t + 1);
              }
            })
            .catch(() => undefined)
            .finally(() => {
              if (!cancelled) setLiveBusy(false);
            });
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
    toast('Fiyatlar yenilendi', 'info');
  };

  const handleLiveFetch = async () => {
    if (!selected || liveBusy) return;
    setLiveBusy(true);
    try {
      const result = await marketPriceService.fetchLiveMarketPrices(selected);
      setRefreshTick((t) => t + 1);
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

  const handleSaveOurPrice = async () => {
    if (!selected || savingOurPrice) return;
    const parsed = parsePriceInput(ourPriceInput);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      toast('Geçerli bir satış fiyatı gir.', 'warning');
      return;
    }
    setSavingOurPrice(true);
    try {
      await updateProduct(selected.id, { salePrice: round2(parsed) });
      setOurEditOpen(false);
      setOurPriceInput('');
      setRefreshTick((t) => t + 1);
      toast(`Satış fiyatı güncellendi: ${formatTL(round2(parsed))}`, 'success');
    } catch (error) {
      console.warn('Bizim fiyat güncellenemedi:', error);
      toast('Fiyat güncellenemedi. Tekrar dene.', 'error');
    } finally {
      setSavingOurPrice(false);
    }
  };

  const effectiveMarketName = customMarket.trim() || presetMarket;

  const handleSaveCompetitorPrice = async () => {
    if (!selected || savingPrice) return;
    const marketName = effectiveMarketName.trim();
    const price = parsePriceInput(priceInput);
    if (!marketName) {
      toast('Market adı gir.', 'warning');
      return;
    }
    if (!Number.isFinite(price) || price <= 0) {
      toast('Geçerli bir fiyat gir.', 'warning');
      return;
    }
    setSavingPrice(true);
    try {
      await marketPriceService.addCompetitorPrice({
        id: editingId ?? undefined,
        product: selected,
        marketName,
        price: round2(price),
      });
      setRefreshTick((t) => t + 1);
      setEditingId(null);
      setCustomMarket('');
      setPriceInput('');
      setFormOpen(false);
      toast('Rakip fiyatı kaydedildi');
    } catch (error) {
      console.warn('Rakip fiyatı kaydedilemedi:', error);
      toast(
        error instanceof Error ? error.message : 'Kaydedilemedi. Tekrar dene.',
        'error',
      );
    } finally {
      setSavingPrice(false);
    }
  };

  const handleEditCompetitor = (row: ComparisonRow) => {
    setEditingId(row.id);
    const isPreset = COMPETITOR_MARKETS.some((m) => m.name === row.marketName);
    if (isPreset) {
      setPresetMarket(row.marketName);
      setCustomMarket('');
    } else {
      setCustomMarket(row.marketName);
    }
    setPriceInput(toInputString(row.price));
    setFormOpen(true);
  };

  const handleDeleteCompetitor = async (row: ComparisonRow) => {
    try {
      await marketPriceService.deleteCompetitorPrice(row.id);
      setRefreshTick((t) => t + 1);
      if (editingId === row.id) {
        setEditingId(null);
        setPriceInput('');
        setFormOpen(false);
      }
      toast('Rakip fiyatı silindi', 'info');
    } catch (error) {
      console.warn('Rakip fiyatı silinemedi:', error);
      toast('Silinemedi. Tekrar dene.', 'error');
    }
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
                  <ProductImage
                    uri={product.imageUrl}
                    name={product.name}
                    category={product.category}
                    width={42}
                    height={42}
                    borderRadius={radius.sm}
                    iconSize={17}
                  />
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
          <Info size={16} color={colors.primaryDark} strokeWidth={2.2} />
          <Text style={styles.demoBannerText}>
            BİM, A101, Tarım Kredi ve Migros fiyatları marketfiyati.org.tr'den
            canlı çekilebilir; istersen elle fiyat ekleyip düzenleyebilirsin.
            Çekilen fiyatlar bu cihazda saklanır.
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
              <ProductImage
                uri={selected.imageUrl}
                name={selected.name}
                category={selected.category}
                width={66}
                height={66}
                borderRadius={radius.md}
                iconSize={24}
              />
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
              <Pressable
                onPress={() => {
                  setOurPriceInput(toInputString(selected.salePrice));
                  setOurEditOpen((v) => !v);
                }}
                style={styles.ourPriceWrap}
                accessibilityRole="button"
                accessibilityLabel="Bizim satış fiyatını düzenle"
              >
                <Text style={styles.ourPriceLabel}>Bizde (Düzenle)</Text>
                <Text style={styles.ourPriceValue}>{formatTL(selected.salePrice)}</Text>
              </Pressable>
            </View>

            {ourEditOpen ? (
              <View style={[styles.quickEditCard, shadowCard]}>
                <Text style={styles.quickEditLabel}>Yeni Satış Fiyatımız (₺)</Text>
                <View style={styles.quickEditRow}>
                  <TextInput
                    value={ourPriceInput}
                    onChangeText={setOurPriceInput}
                    keyboardType="decimal-pad"
                    placeholder="0,00"
                    placeholderTextColor={colors.muted}
                    style={styles.quickEditInput}
                  />
                  <Pressable
                    onPress={() => void handleSaveOurPrice()}
                    disabled={savingOurPrice}
                    style={[styles.quickEditSave, { opacity: savingOurPrice ? 0.6 : 1 }]}
                  >
                    <Check size={16} color={colors.white} strokeWidth={2.5} />
                    <Text style={styles.quickEditSaveText}>
                      {savingOurPrice ? '…' : 'Kaydet'}
                    </Text>
                  </Pressable>
                </View>
              </View>
            ) : null}

            <Pressable
              onPress={() => void handleLiveFetch()}
              disabled={liveBusy}
              style={({ pressed }) => [
                styles.liveButton,
                { opacity: liveBusy ? 0.65 : pressed ? 0.92 : 1 },
              ]}
              accessibilityRole="button"
              accessibilityLabel="Canlı fiyatları marketfiyati.org.tr üzerinden yenile"
              accessibilityState={{ disabled: liveBusy, busy: liveBusy }}
            >
              {liveBusy ? (
                <ActivityIndicator size="small" color={colors.white} />
              ) : (
                <RefreshCw size={18} color={colors.white} strokeWidth={2.4} />
              )}
              <Text style={styles.addPriceButtonText}>
                {liveBusy
                  ? 'Canlı fiyatlar güncelleniyor…'
                  : 'Şimdi Yenile (Otomatik güncellenir)'}
              </Text>
            </Pressable>

            <Pressable
              onPress={() => setFormOpen((v) => !v)}
              style={({ pressed }) => [styles.addPriceButton, { opacity: pressed ? 0.92 : 1 }]}
              accessibilityRole="button"
              accessibilityLabel="Rakip fiyatı ekle"
            >
              <Plus size={18} color={colors.white} strokeWidth={2.4} />
              <Text style={styles.addPriceButtonText}>
                {formOpen ? 'Formu Kapat' : editingId ? 'Rakip Fiyatını Düzenle' : 'Rakip Fiyatı Ekle'}
              </Text>
            </Pressable>

            {formOpen ? (
              <View style={[styles.priceFormCard, shadowCard]}>
                <Text style={styles.priceFormTitle}>
                  {editingId ? 'Rakip fiyatını düzenle' : 'Rakip fiyatı ekle'}
                </Text>
                <Text style={styles.priceFormLabel}>Market</Text>
                <View style={styles.marketChipsWrap}>
                  {COMPETITOR_MARKETS.map((market) => {
                    const active = !customMarket.trim() && presetMarket === market.name;
                    return (
                      <Pressable
                        key={market.id}
                        onPress={() => {
                          setPresetMarket(market.name);
                          setCustomMarket('');
                        }}
                        style={[
                          styles.marketChip,
                          active && styles.marketChipActive,
                        ]}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                        accessibilityLabel={market.name}
                      >
                        <Text
                          style={[
                            styles.marketChipText,
                            { color: active ? colors.white : colors.inkSoft },
                          ]}
                        >
                          {market.name}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
                <TextInput
                  value={customMarket}
                  onChangeText={setCustomMarket}
                  placeholder="Özel market adı (isteğe bağlı)"
                  placeholderTextColor={colors.muted}
                  style={styles.priceInput}
                  accessibilityLabel="Özel market adı"
                />
                <Text style={[styles.priceFormLabel, styles.priceFormLabelGap]}>Fiyat (₺)</Text>
                <TextInput
                  value={priceInput}
                  onChangeText={setPriceInput}
                  placeholder="0,00"
                  placeholderTextColor={colors.muted}
                  style={styles.priceInput}
                  keyboardType="decimal-pad"
                  returnKeyType="done"
                  onSubmitEditing={() => void handleSaveCompetitorPrice()}
                  accessibilityLabel="Rakip fiyatı"
                />
                <View style={styles.formButtonsRow}>
                  <Pressable
                    onPress={() => void handleSaveCompetitorPrice()}
                    disabled={savingPrice}
                    style={({ pressed }) => [
                      styles.savePriceButton,
                      { opacity: savingPrice ? 0.65 : pressed ? 0.92 : 1 },
                    ]}
                    accessibilityRole="button"
                    accessibilityLabel="Rakip fiyatını kaydet"
                  >
                    <Text style={styles.savePriceButtonText}>
                      {savingPrice ? 'Kaydediliyor…' : editingId ? 'Değişikliği Kaydet' : 'Kaydet'}
                    </Text>
                  </Pressable>
                  {editingId ? (
                    <Pressable
                      onPress={() => {
                        setEditingId(null);
                        setCustomMarket('');
                        setPriceInput('');
                        setFormOpen(false);
                      }}
                      style={({ pressed }) => [
                        styles.cancelPriceButton,
                        { opacity: pressed ? 0.9 : 1 },
                      ]}
                      accessibilityRole="button"
                      accessibilityLabel="Düzenlemeden vazgeç"
                    >
                      <Text style={styles.cancelPriceButtonText}>Vazgeç</Text>
                    </Pressable>
                  ) : null}
                </View>
              </View>
            ) : null}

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

                {comparison.rows.some((row) => !row.isOurs) ? (
                  <View style={[styles.listCard, shadowCard]}>
                    {comparison.rows.map((row, index) => (
                      <ComparisonRowView
                        key={row.id}
                        row={row}
                        isFirst={index === 0}
                        ourPrice={comparison.ourPrice}
                        onEdit={handleEditCompetitor}
                        onDelete={(r) => void handleDeleteCompetitor(r)}
                      />
                    ))}
                  </View>
                ) : (
                  <View style={[styles.emptyCompareCard, shadowCard]}>
                    <Store size={28} color={colors.primary} strokeWidth={1.9} />
                    <Text style={styles.emptyCompareTitle}>Rakip fiyatı yok</Text>
                    <Text style={styles.emptyCompareDesc}>
                      Bu ürün için henüz rakip fiyatı yok. Önce canlı fiyatları
                      çekmeyi dene ya da BİM, A101, Tarım Kredi, Migros
                      fiyatını elle ekleyince burada görünür.
                    </Text>
                    <Pressable
                      onPress={() => setFormOpen(true)}
                      style={({ pressed }) => [
                        styles.emptyAddButton,
                        { opacity: pressed ? 0.92 : 1 },
                      ]}
                      accessibilityRole="button"
                      accessibilityLabel="Rakip fiyatı ekle"
                    >
                      <Plus size={17} color={colors.white} strokeWidth={2.4} />
                      <Text style={styles.emptyAddButtonText}>Rakip Fiyatı Ekle</Text>
                    </Pressable>
                  </View>
                )}

                <Text style={styles.footerNote}>
                  Son güncelleme: {lastUpdatedText} • Canlı (API) ve elle girilen rakip fiyatları gösteriliyor.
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
  onEdit,
  onDelete,
}: {
  row: ComparisonRow;
  isFirst: boolean;
  ourPrice: number;
  onEdit?: (row: ComparisonRow) => void;
  onDelete?: (row: ComparisonRow) => void;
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
          {!row.isOurs && (row.discount || (row.previousPrice && row.previousPrice > row.price)) ? (
            <View style={styles.discountBadge}>
              <Text style={styles.discountBadgeText}>
                {row.promotionText ? row.promotionText : 'İNDİRİM'}
              </Text>
            </View>
          ) : null}
        </View>
        <Text style={styles.compUpdated}>
          {relativeTimeTr(row.lastUpdated)} güncellendi
          {!row.isOurs && row.source === 'api' ? ' • canlı (API)' : ''}
          {!row.isOurs && row.source !== 'api' ? ' • elle girildi' : ''}
        </Text>
      </View>
      <View style={styles.compRight}>
        {!row.isOurs && row.previousPrice && row.previousPrice > row.price ? (
          <Text style={styles.compOldPrice}>{formatTL(row.previousPrice)}</Text>
        ) : null}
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
        {!row.isOurs && onEdit && onDelete ? (
          <View style={styles.rowActions}>
            <Pressable
              onPress={() => onEdit(row)}
              style={({ pressed }) => [styles.rowActionButton, { opacity: pressed ? 0.85 : 1 }]}
              accessibilityRole="button"
              accessibilityLabel={`${row.marketName} fiyatını düzenle`}
            >
              <Pencil size={15} color={colors.primaryDark} strokeWidth={2.2} />
            </Pressable>
            <Pressable
              onPress={() => onDelete(row)}
              style={({ pressed }) => [
                styles.rowActionButton,
                styles.rowActionDelete,
                { opacity: pressed ? 0.85 : 1 },
              ]}
              accessibilityRole="button"
              accessibilityLabel={`${row.marketName} fiyatını sil`}
            >
              <Trash2 size={15} color={colors.danger} strokeWidth={2.1} />
            </Pressable>
          </View>
        ) : null}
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
  ourPriceLabel: { fontSize: 11.5, color: colors.primaryDark, fontWeight: '700' },
  ourPriceValue: { fontSize: 18, fontWeight: '800', color: colors.primaryDark, marginTop: 2 },
  quickEditCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.primary,
    borderRadius: radius.lg,
    padding: spacing.md,
    marginBottom: spacing.md,
    gap: spacing.sm,
  },
  quickEditLabel: { fontSize: 13, fontWeight: '700', color: colors.ink },
  quickEditRow: { flexDirection: 'row', gap: spacing.sm, alignItems: 'center' },
  quickEditInput: {
    flex: 1,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    fontSize: 16,
    fontWeight: '800',
    color: colors.ink,
    backgroundColor: colors.bg,
  },
  quickEditSave: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.primary,
    paddingHorizontal: spacing.lg,
    paddingVertical: 11,
    borderRadius: radius.md,
  },
  quickEditSaveText: { fontSize: 14, fontWeight: '800', color: colors.white },
  discountBadge: {
    backgroundColor: colors.dangerSoft,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: radius.pill,
  },
  discountBadgeText: { fontSize: 10.5, fontWeight: '800', color: colors.danger },
  compOldPrice: {
    fontSize: 11.5,
    color: colors.muted,
    textDecorationLine: 'line-through',
  },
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
  addPriceButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    paddingVertical: 14,
    marginBottom: spacing.lg,
  },
  addPriceButtonText: { color: colors.white, fontSize: 15.5, fontWeight: '800' },
  liveButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    backgroundColor: colors.primaryDark,
    borderRadius: radius.md,
    paddingVertical: 14,
    marginBottom: spacing.md,
  },
  priceFormCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: spacing.lg,
    marginBottom: spacing.lg,
  },
  priceFormTitle: { fontSize: 16, fontWeight: '800', color: colors.ink, marginBottom: spacing.md },
  priceFormLabel: { fontSize: 13.5, fontWeight: '700', color: colors.inkSoft, marginBottom: spacing.sm },
  priceFormLabelGap: { marginTop: spacing.md },
  marketChipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.md },
  marketChip: {
    paddingHorizontal: spacing.md,
    paddingVertical: 9,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceMuted,
    borderWidth: 1,
    borderColor: colors.border,
  },
  marketChipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  marketChipText: { fontSize: 13.5, fontWeight: '700' },
  priceInput: {
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    height: 50,
    paddingHorizontal: spacing.md,
    fontSize: 15.5,
    color: colors.ink,
  },
  formButtonsRow: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.lg },
  savePriceButton: {
    flex: 1,
    backgroundColor: colors.primary,
    borderRadius: radius.pill,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  savePriceButtonText: { color: colors.white, fontSize: 15, fontWeight: '800' },
  cancelPriceButton: {
    backgroundColor: colors.dangerSoft,
    borderRadius: radius.pill,
    height: 48,
    paddingHorizontal: spacing.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelPriceButtonText: { color: colors.danger, fontSize: 15, fontWeight: '800' },
  emptyCompareCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: spacing.xl,
    alignItems: 'center',
  },
  emptyCompareTitle: { fontSize: 16, fontWeight: '800', color: colors.ink, marginTop: spacing.md },
  emptyCompareDesc: {
    fontSize: 13.5,
    color: colors.mutedDark,
    marginTop: 4,
    textAlign: 'center',
    lineHeight: 19,
  },
  emptyAddButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.primary,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.lg,
    paddingVertical: 12,
    marginTop: spacing.lg,
  },
  emptyAddButtonText: { color: colors.white, fontSize: 15, fontWeight: '800' },
  rowActions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
  rowActionButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowActionDelete: { backgroundColor: colors.dangerSoft },
});