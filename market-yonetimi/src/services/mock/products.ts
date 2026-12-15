import type { PriceHistoryEntry, Product } from '../../types';
import { round2 } from '../../utils/money';

/**
 * Mock ürün verileri ve seed yardımcıları.
 * Backend hazır olunca bu dosya kullanılmaz;
 * servis katmanı API modunda apiClient üzerinden okur.
 */
function daysAgo(days: number, hours = 0): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  d.setHours(d.getHours() - hours);
  return d.toISOString();
}

const img = (id: string) =>
  `https://images.unsplash.com/${id}?auto=format&fit=crop&w=800&q=80`;

export const PRESET_IMAGES: { label: string; url: string }[] = [
  { label: 'İçecek', url: img('photo-1554866585-cd94860890b7') },
  { label: 'Süt', url: img('photo-1550583724-b2692b85b150') },
  { label: 'Peynir', url: img('photo-1486297678162-eb2a19b0a32d') },
  { label: 'Yumurta', url: img('photo-1582722872445-44dc5f7e3c8f') },
  { label: 'Ekmek', url: img('photo-1509440159596-0249088772ff') },
  { label: 'Yağ', url: img('photo-1474979266404-7eaacbcd87c5') },
  { label: 'Bal', url: img('photo-1587049352846-4a222e784d38') },
  { label: 'Kahve', url: img('photo-1447933601403-0c6688de566e') },
  { label: 'Pirinç', url: img('photo-1586201375761-83865001e31c') },
  { label: 'Makarna', url: img('photo-1621996346565-e3dbc646d9a9') },
  { label: 'Çikolata', url: img('photo-1549007994-cb92caebd54b') },
  { label: 'Domates', url: img('photo-1546094096-0df4bcaaa337') },
  { label: 'Muz', url: img('photo-1571771894821-ce9b6c11b08e') },
  { label: 'Bakım', url: img('photo-1556228720-195a672e8a03') },
  { label: 'Çay', url: img('photo-1544787219-7f47ccb76574') },
];

type Seed = Omit<Product, 'createdAt' | 'updatedAt'> & {
  createdDaysAgo: number;
  updatedDaysAgo: number;
};

const SEEDS: Seed[] = [
  {
    id: 'p-coke-1l',
    name: 'Coca-Cola 1 L',
    barcode: '5449000000996',
    brand: 'Coca-Cola',
    category: 'İçecek',
    unit: 'L',
    purchasePrice: 32.4,
    salePrice: 45.0,
    stockQuantity: 48,
    imageUrl: PRESET_IMAGES[0].url,
    createdDaysAgo: 64,
    updatedDaysAgo: 2,
  },
  {
    id: 'p-sut-1l',
    name: 'Süt 1 L',
    barcode: '8690525000117',
    brand: 'Pınar',
    category: 'Süt & Kahvaltılık',
    unit: 'L',
    purchasePrice: 18.9,
    salePrice: 24.75,
    stockQuantity: 42,
    imageUrl: PRESET_IMAGES[1].url,
    createdDaysAgo: 58,
    updatedDaysAgo: 1,
  },
  {
    id: 'p-kasar-400',
    name: 'Kaşar Peyniri 400 g',
    barcode: '8690066104203',
    brand: 'Sütaş',
    category: 'Süt & Kahvaltılık',
    unit: 'Paket',
    purchasePrice: 96.5,
    salePrice: 129.9,
    stockQuantity: 18,
    imageUrl: PRESET_IMAGES[2].url,
    createdDaysAgo: 51,
    updatedDaysAgo: 4,
  },
  {
    id: 'p-yumurta-15',
    name: 'Gezen Tavuk Yumurtası 15 Adet',
    barcode: '8690631001528',
    brand: 'Anadolu Çiftliği',
    category: 'Süt & Kahvaltılık',
    unit: 'Paket',
    purchasePrice: 74.0,
    salePrice: 98.5,
    stockQuantity: 26,
    imageUrl: PRESET_IMAGES[3].url,
    createdDaysAgo: 44,
    updatedDaysAgo: 3,
  },
  {
    id: 'p-ekmek-400',
    name: 'Somun Ekmek 400 g',
    barcode: '20200452',
    brand: 'Usta Fırın',
    category: 'Fırın',
    unit: 'Adet',
    purchasePrice: 7.5,
    salePrice: 12.5,
    stockQuantity: 60,
    imageUrl: PRESET_IMAGES[4].url,
    createdDaysAgo: 40,
    updatedDaysAgo: 0,
  },
  {
    id: 'p-yag-1l',
    name: 'Ayçiçek Yağı 1 L',
    barcode: '8690504010241',
    brand: 'Yudum',
    category: 'Bakliyat & Makarna',
    unit: 'L',
    purchasePrice: 52.3,
    salePrice: 69.9,
    stockQuantity: 8,
    imageUrl: PRESET_IMAGES[5].url,
    createdDaysAgo: 38,
    updatedDaysAgo: 6,
  },
  {
    id: 'p-bal-460',
    name: 'Çiçek Balı 460 g',
    barcode: '8690708004602',
    brand: 'Balparmak',
    category: 'Süt & Kahvaltılık',
    unit: 'Adet',
    purchasePrice: 138.0,
    salePrice: 179.9,
    stockQuantity: 12,
    imageUrl: PRESET_IMAGES[6].url,
    createdDaysAgo: 35,
    updatedDaysAgo: 5,
  },
  {
    id: 'p-kahve-250',
    name: 'Filtre Kahve 250 g',
    barcode: '8690523002506',
    brand: 'Tchibo',
    category: 'İçecek',
    unit: 'Paket',
    purchasePrice: 84.6,
    salePrice: 119.9,
    stockQuantity: 21,
    imageUrl: PRESET_IMAGES[7].url,
    createdDaysAgo: 30,
    updatedDaysAgo: 2,
  },
  {
    id: 'p-pirinc-1kg',
    name: 'Baldo Pirinç 1 kg',
    barcode: '8690703001008',
    brand: 'Duru',
    category: 'Bakliyat & Makarna',
    unit: 'kg',
    purchasePrice: 61.2,
    salePrice: 84.9,
    stockQuantity: 34,
    imageUrl: PRESET_IMAGES[8].url,
    createdDaysAgo: 27,
    updatedDaysAgo: 3,
  },
  {
    id: 'p-makarna-500',
    name: 'Spagetti Makarna 500 g',
    barcode: '8076809510349',
    brand: 'Barilla',
    category: 'Bakliyat & Makarna',
    unit: 'Paket',
    purchasePrice: 28.4,
    salePrice: 39.9,
    stockQuantity: 57,
    imageUrl: PRESET_IMAGES[9].url,
    createdDaysAgo: 24,
    updatedDaysAgo: 7,
  },
  {
    id: 'p-cikolata-80',
    name: 'Sütlü Çikolata 80 g',
    barcode: '8690504000808',
    brand: 'Ülker',
    category: 'Atıştırmalık',
    unit: 'Adet',
    purchasePrice: 19.8,
    salePrice: 29.9,
    stockQuantity: 89,
    imageUrl: PRESET_IMAGES[10].url,
    createdDaysAgo: 21,
    updatedDaysAgo: 1,
  },
  {
    id: 'p-domates-1kg',
    name: 'Domates (Yerli) 1 kg',
    barcode: '8697001000013',
    brand: 'Halde',
    category: 'Meyve & Sebze',
    unit: 'kg',
    purchasePrice: 14.6,
    salePrice: 24.9,
    stockQuantity: 37,
    imageUrl: PRESET_IMAGES[11].url,
    createdDaysAgo: 14,
    updatedDaysAgo: 0,
  },
  {
    id: 'p-muz-1kg',
    name: 'Muz 1 kg',
    barcode: '8697001000020',
    brand: 'Halde',
    category: 'Meyve & Sebze',
    unit: 'kg',
    purchasePrice: 31.5,
    salePrice: 47.9,
    stockQuantity: 4,
    imageUrl: PRESET_IMAGES[12].url,
    createdDaysAgo: 11,
    updatedDaysAgo: 1,
  },
  {
    id: 'p-sampuan-500',
    name: 'Şampuan 500 ml',
    barcode: '8690527085004',
    brand: 'Elidor',
    category: 'Temizlik & Bakım',
    unit: 'Adet',
    purchasePrice: 57.9,
    salePrice: 84.9,
    stockQuantity: 16,
    imageUrl: PRESET_IMAGES[13].url,
    createdDaysAgo: 8,
    updatedDaysAgo: 4,
  },
  {
    id: 'p-cay-500',
    name: 'Rize Çayı 500 g',
    barcode: '8690702005006',
    brand: 'Çaykur',
    category: 'İçecek',
    unit: 'Paket',
    purchasePrice: 88.0,
    salePrice: 124.9,
    stockQuantity: 29,
    imageUrl: PRESET_IMAGES[14].url,
    createdDaysAgo: 3,
    updatedDaysAgo: 0,
  },
  {
    id: 'p-su-15l',
    name: 'İçme Suyu 1,5 L',
    barcode: '8690507001506',
    brand: 'Pınar',
    category: 'İçecek',
    unit: 'L',
    purchasePrice: 6.2,
    salePrice: 9.5,
    stockQuantity: 120,
    imageUrl: PRESET_IMAGES[0].url,
    createdDaysAgo: 1,
    updatedDaysAgo: 1,
  },
];

function hashString(input: string): number {
  let hash = 5381;
  for (let i = 0; i < input.length; i += 1) {
    hash = ((hash << 5) + hash + input.charCodeAt(i)) >>> 0;
  }
  return hash;
}

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seedProducts(): Product[] {
  return SEEDS.map(({ createdDaysAgo, updatedDaysAgo, ...rest }) => ({
    ...rest,
    createdAt: daysAgo(createdDaysAgo),
    updatedAt: daysAgo(updatedDaysAgo),
  }));
}

export function seedHistoryForProduct(product: Product): PriceHistoryEntry[] {
  const rand = mulberry32(hashString(product.barcode || product.id));
  const anchors = [
    { daysAgo: 84 },
    { daysAgo: 56 },
    { daysAgo: 28 },
    { daysAgo: 10 },
  ];
  let sale = round2(product.salePrice * (0.84 + rand() * 0.06));
  let purchase = round2(product.purchasePrice * (0.86 + rand() * 0.06));
  const entries: PriceHistoryEntry[] = anchors.map((anchor, index) => {
    const entry: PriceHistoryEntry = {
      id: `${product.id}-h${index}`,
      productId: product.id,
      purchasePrice: purchase,
      salePrice: sale,
      changedAt: daysAgo(anchor.daysAgo, Math.floor(rand() * 10)),
    };
    sale = round2(sale * (0.95 + rand() * 0.11));
    purchase = round2(purchase * (0.96 + rand() * 0.09));
    return entry;
  });
  entries.push({
    id: `${product.id}-h-final`,
    productId: product.id,
    purchasePrice: product.purchasePrice,
    salePrice: product.salePrice,
    changedAt: product.updatedAt,
    note: 'Güncel fiyat',
  });
  return entries;
}

export function seedAllHistory(products: Product[]): PriceHistoryEntry[] {
  return products.flatMap(seedHistoryForProduct);
}