# Marketim — Market Yönetimi ve Fiyat Karşılaştırma

Kendi marketinin ürünlerini, alış/satış fiyatlarını ve kârını yönet; barkod okutarak
ürün bul; diğer marketlerin fiyatlarıyla karşılaştır.

> **Şu an mock (yerel) modda çalışır:** backend hazır olmadığı için veriler cihazda
> (AsyncStorage) saklanan örnek verilerdir. Fiyat karşılaştırma da **demo verisi**
> üretir ve ekranda böyle etiketlenir.

## Hızlı Başlangıç

Gereksinim: Node.js 18+ ve telefonunda Expo Go uygulaması.

```bash
npm install
npx expo start
```

- Telefonunda Expo Go ile QR kodu okut (aynı Wi-Fi gerekli).
- Barkod taraması için gerçek cihaz önerilir.
- Web için: `npx expo start --web`
- Windows’ta `node` PATH çakışması yaşarsan `C:\Program Files\nodejs` klasörünü
  PATH’in başına al.

## Özellikler

- **Ana Sayfa:** karşılama, toplam ürün/stok, ortalama kâr, son eklenenler, son fiyat
  değişiklikleri, rakip uyarısı ve bildirimler.
- **Ürünlerim:** Türkçe duyarlı arama, kategori/marka filtresi, sıralama, liste-izgara.
- **Ürün formu:** doğrulama, benzersiz barkod, canlı kâr önizlemesi, hazır görseller.
- **Ürün detay:** alış/satış/kâr, stok durumu, fiyat geçmişi grafiği.
- **Barkod:** kamera (EAN-13/EAN-8/UPC/Code128), manuel giriş, bulunamazsa ekleme akışı.
- **Karşılaştırma:** bizim fiyat vurgulu, en ucuz işareti, fark istatistikleri.
- **Hesap:** JWT giriş/kayıt (Ayarlar → Hesap); yazma işlemleri oturum ister, demo: `demo@market.local` / `Demo123!`.
  Alış fiyatı karşılaştırmada gösterilmez.

Deneme barkodları: `5449000000996` (Coca-Cola 1 L), `20200452` (Ekmek, EAN-8),
`8690525000117` (Süt 1 L). Barkod sekmesinde kısayol olarak da var.

## Mimari

Ekranlar (`app/`, Expo Router) veriye doğrudan dokunmaz; her şey servis katmanından
geçer. İki veri modu vardır ve tek yerden (`src/config/environment.ts`) seçilir:

| Mod | Kaynak | Ne zaman |
|---|---|---|
| `mock` (varsayılan) | AsyncStorage + `services/mock/` seed verisi | Backend yokken |
| `api` | ASP.NET Core Web API (`services/api/apiClient.ts`) | `.env` doldurulunca |

```text
app/                        Expo Router ekranları (değişmez)
src/
  config/environment.ts     EXPO_PUBLIC_* değişkenleri, mod seçimi
  types/                    product.ts · market.ts · api.ts (DTO sözleşmeleri)
  services/
    api/                    apiClient.ts · endpoints.ts · apiConfig.ts
    mock/                   products.ts · marketPrices.ts (demo verisi)
    productService.ts       getAll/getById/getByBarcode/create/update/delete
    marketPriceService.ts   fetchComparison + barkod/gramaj eşleştirme
    categoryService.ts
  store/                    StoreContext (önbellek) + persistence (AsyncStorage)
  hooks/                    useProducts · useBarcodeScanner
  components/ utils/ theme/ data/
```

## Backend’e Bağlanma (ASP.NET Core + SQL Server)

Mobil uygulama SQL Server’a **doğrudan bağlanmaz**; tüm istekler Web API üzerinden gider.

1. `.env` dosyası oluştur (bkz. `.env.example`):

   ```env
   EXPO_PUBLIC_API_URL=http://192.168.1.10:5000/api
   EXPO_PUBLIC_USE_MOCK_API=false
   ```

   Fiziksel cihazda `localhost` telefonu değil bilgisayarı gösterir; LAN IP’si kullan.
2. Uygulamayı yeniden başlat: `npx expo start -c`
3. Beklenen REST sözleşmesi (`src/services/api/endpoints.ts`):

   | Metot | Uç nokta | Not |
   |---|---|---|
   | GET | `/api/products` | liste |
   | GET | `/api/products/{id}` | detay (404 → null) |
   | GET | `/api/products/barcode/{code}` | barkodla ara |
   | POST / PUT / DELETE | `/api/products[/{id}]` | yazma işlemleri |
   | GET | `/api/products/{id}/price-history` | fiyat geçmişi |
   | GET | `/api/market-prices?barcode={code}` | rakip fiyatları |
   | GET / PUT | `/api/categories`, `/api/store/settings` | kategori + market adı |

   Yanıtlar ham DTO veya `{ success, data, message }` zarfıyla dönebilir; istemci
   ikisini de destekler. Hatalar `ApiError` (durum kodu + mesaj) olarak fırlatılır.

### DTO’lar

`Product`: id, name, barcode, brand, category, categoryId?, unit, purchasePrice,
salePrice, stockQuantity, imageUrl, createdAt, updatedAt.
`CreateProductDto` / `UpdateProductDto`, `MarketPrice`, `PriceHistoryEntry`,
`ApiResponse<T>`, `ApiError` — bkz. `src/types/`.

**Eşleştirme kuralı:** öncelik barkod. Barkodsuz ürünlerde marka + normalize ad +
gramaj anahtarı kullanılır (`matchKey`); farklı gramajlar asla eşleşmez.

## Tasarım Sistemi

Ana renk koyu zümrüt `#087F5B`; açık mint `#E8F5EF`, kırık beyaz `#F8FAF9`,
antrasit `#202923`. Para biçimi `tr-TR` (₺), ikonlar Lucide.

## Teknolojiler

React Native 0.88 · Expo SDK 58 · TypeScript · Expo Router · Expo Camera ·
AsyncStorage · Lucide · react-native-svg · expo-image