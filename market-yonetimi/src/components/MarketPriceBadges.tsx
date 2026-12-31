import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import {
  getMarketVisual,
  PRIORITY_MARKET_IDS,
  resolveMarketId,
  shortLabelForMarketName,
} from '../data/markets';
import { competitorRecordToMarketPrice } from '../services/marketPriceService';
import {
  fetchCloudCompetitorPrices,
  isCloudEnabled,
} from '../services/cloud/supabaseService';
import {
  sqliteLoadCompetitorPrices,
  sqliteSyncCloudCompetitorPrices,
} from '../services/storage/sqliteStorage';
import { colors, radius, spacing } from '../theme/theme';
import type { MarketPrice, Product } from '../types';
import { formatTL } from '../utils/money';

/**
 * Ürünün kayıtlı/çekilmiş rakip fiyatlarını öncelik sırasına göre döner:
 * BİM, A101, Tarım Kredi, Migros, sonra diğerleri (ŞOK, CarrefourSA...).
 */
export function priorityPrices(prices: MarketPrice[] | undefined | null): MarketPrice[] {
  if (!prices || prices.length === 0) return [];
  const priorityIndex = (price: MarketPrice): number => {
    const marketId = resolveMarketId({ marketId: price.marketId, marketName: price.marketName });
    const index = marketId ? PRIORITY_MARKET_IDS.indexOf(marketId) : -1;
    return index >= 0 ? index : PRIORITY_MARKET_IDS.length;
  };
  const deduped = new Map<string, MarketPrice>();
  for (const price of prices) {
    if (!Number.isFinite(price.price) || price.price <= 0) continue;
    const key =
      resolveMarketId({ marketId: price.marketId, marketName: price.marketName }) ??
      price.marketName.trim().toLocaleLowerCase('tr-TR');
    const prev = deduped.get(key);
    if (!prev || price.price < prev.price) {
      deduped.set(key, price);
    }
  }
  return Array.from(deduped.values())
    .sort((a, b) => {
      const diff = priorityIndex(a) - priorityIndex(b);
      return diff !== 0 ? diff : a.price - b.price;
    })
    .slice(0, 4);
}

/**
 * Kompakt karşılaştırma rozetleri: "BİM 45,00 ₺", "TK 43,90 ₺"...
 * Rakip bizden ucuzsa fiyat yeşil, pahalıysa kırmızı vurgulanır.
 * Kayıtlı fiyat yoksa hiçbir şey çizilmez (sahte fiyat gösterilmez).
 */
export function MarketPriceBadges({
  product,
  prices,
  maxItems = 4,
}: {
  product: Product;
  prices?: MarketPrice[] | null;
  maxItems?: number;
}) {
  const visible = priorityPrices(prices).slice(0, maxItems);
  if (visible.length === 0) return null;
  return (
    <View style={styles.wrap}>
      {visible.map((price) => {
        const visual = getMarketVisual(price.marketName);
        const cheaper = price.price < product.salePrice;
        const pricier = price.price > product.salePrice;
        return (
          <View
            key={`${price.marketId ?? price.marketName}-${price.id}`}
            style={[styles.badge, { backgroundColor: visual.softColor }]}
          >
            <Text style={[styles.label, { color: visual.color }]}>
              {shortLabelForMarketName(price.marketName)}
            </Text>
            <Text
              style={[
                styles.price,
                cheaper && styles.priceCheaper,
                pricier && styles.pricePricier,
              ]}
            >
              {formatTL(price.price)}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

export type CompetitorPricesByProduct = Map<string, MarketPrice[]>;

let lastCloudCompPullAt = 0;

/**
 * Tüm kayıtlı rakip fiyatlarını tek seferde yükleyip ürün kimliğine göre
 * gruplar. `refreshTick` değişince veya ekrana dönülünce yeniden yükler;
 * bulut aktifse rakip fiyatlarını da yerel önbellekle eşitler.
 */
export function useCompetitorPricesByProduct(
  refreshTick = 0,
): CompetitorPricesByProduct {
  const [byProduct, setByProduct] = useState<CompetitorPricesByProduct>(new Map());

  const loadLocal = useCallback(async (isAlive: () => boolean) => {
    const rows = await sqliteLoadCompetitorPrices().catch(() => []);
    if (!isAlive()) return;
    const map: CompetitorPricesByProduct = new Map();
    for (const row of rows) {
      const list = map.get(row.productId) ?? [];
      list.push(competitorRecordToMarketPrice(row));
      map.set(row.productId, list);
    }
    setByProduct(map);
  }, []);

  useEffect(() => {
    let alive = true;
    const isAlive = () => alive;
    void loadLocal(isAlive);

    // 2 dakikada bir buluttaki güncel rakip fiyatlarını yerel SQLite'a çek.
    if (Date.now() - lastCloudCompPullAt > 120_000) {
      lastCloudCompPullAt = Date.now();
      void isCloudEnabled()
        .then((enabled) => (enabled ? fetchCloudCompetitorPrices() : null))
        .then(async (cloudRows) => {
          if (!alive || !cloudRows || cloudRows.length === 0) return;
          await sqliteSyncCloudCompetitorPrices(
            cloudRows.map((r) => ({
              productId: r.productId,
              barcode: r.barcode,
              marketName: r.marketName,
              marketId: r.marketId,
              source: r.source,
              price: r.price,
              previousPrice: r.previousPrice,
              discount: r.discount,
              promotionText: r.promotionText,
              updatedAt: r.updatedAt,
            })),
          ).catch(() => undefined);
          await loadLocal(isAlive);
        })
        .catch(() => undefined);
    }
    return () => {
      alive = false;
    };
  }, [refreshTick, loadLocal]);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      void loadLocal(() => alive);
      return () => {
        alive = false;
      };
    }, [loadLocal]),
  );

  return byProduct;
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
    marginTop: spacing.sm,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: radius.pill,
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  label: { fontSize: 10.5, fontWeight: '800' },
  price: { fontSize: 10.5, fontWeight: '800', color: colors.ink },
  priceCheaper: { color: colors.success },
  pricePricier: { color: colors.danger },
});
