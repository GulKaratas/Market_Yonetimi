# Marketim Backend — ASP.NET Core Web API + SQL Server

Mobil uygulamanın (React Native / Expo) backend’i. .NET 8, EF Core 8 (Code-First),
SQL Server (LocalDB varsayılan). Açılışta migration uygulanır ve tablolar boşsa
16 örnek ürün + kategori + demo rakip fiyatları + fiyat geçmişi yüklenir.

## Çalıştırma

```powershell
cd C:\Users\glser\market-backend
dotnet run
```

- API: `http://localhost:5000/api`
- Swagger: `http://localhost:5000/swagger`
- İlk açılışta Windows Güvenlik Duvarı sorarsa **İzin ver** de
  (telefonun aynı ağdan bağlanabilmesi için gerekir).

Veritabanı (varsayılan): `Server=(localdb)\MSSQLLocalDB;Database=MarketDb;...`
(`appsettings.json` → `ConnectionStrings:DefaultConnection`).
Gerçek SQL Server kullanmak için örn.:
`Server=localhost;Database=MarketDb;Trusted_Connection=True;TrustServerCertificate=True`

Alternatif (Docker varsa): `docker compose up -d` SQL Server 2022 başlatır;
bağlantı dizesini `Server=localhost,1433;Database=MarketDb;User Id=sa;Password=Market!12345;TrustServerCertificate=True`
olarak değiştir.

## Mobil Uygulamayı Bağlama

`market-yonetimi/.env`:

```env
EXPO_PUBLIC_API_URL=http://192.168.1.121:5000/api
EXPO_PUBLIC_USE_MOCK_API=false
```

IP adresi bu makinenin Wi-Fi IPv4’üdür; ağ değişirse güncelle.
Android emülatörde `http://10.0.2.2:5000/api`, telefonda LAN IP’si kullanılır.
Sonra: `npx expo start -c`

## Uç Noktalar

| Metot | Uç nokta | Açıklama |
|---|---|---|
| GET | `/api/products` | Ürün listesi |
| GET | `/api/products/{id}` | Ürün detayı |
| GET | `/api/products/barcode/{code}` | Barkodla ara (404 → mobil null) |
| POST / PUT / DELETE | `/api/products[/{id}]` | CRUD (yinelenen barkod → 409) |
| GET | `/api/products/{id}/price-history` | Fiyat geçmişi |
| GET | `/api/products/{id}/market-prices` | Ürünün rakip fiyatları |
| GET | `/api/market-prices?barcode={code}` | Barkoda göre rakip fiyatları |
| POST | `/api/market-prices` | Yeni rakip fiyatı ekle |
| GET / POST | `/api/categories` | Kategoriler |
| GET / PUT | `/api/store/settings` | Market adı (PUT için giriş gerekli) |
| POST | `/api/auth/register`, `/api/auth/login` | JWT giriş/kayıt |

Fiyat değişimi içeren PUT isteklerinde fiyat geçmişine otomatik kayıt eklenir.
Yanıtlar ham DTO’dur (camelCase JSON); hata gövdesi `{ "message": "..." }`.

## Yapı

```text
Controllers/  Products · MarketPrices · Categories · StoreSettings
DTOs/         ProductDtos · MarketDtos (+ eşleme)
Models/       Product · Category · MarketPrice · PriceHistoryEntry · StoreSettings
Data/         MarketDbContext · SeedData
Migrations/   EF Core migration’ları (InitialCreate)
Program.cs    CORS, Swagger, Migrate + Seed
```

Testler: `dotnet test tests/MarketApi.Tests` (LocalDB üzerinde `MarketDbTests` veritabanıyla çalışır, 7 entegrasyon testi).

Yeni şema değişikliği: `dotnet dotnet-ef migrations add <Ad>` ardından `dotnet run`
(migration otomatik uygulanır).

## Notlar

- Geliştirme ayarları: CORS açık, HTTPS zorlaması kapalı. Üretimde TLS + dar CORS ekleyin.
- JWT kimlik doğrulama var: yazma uçları (POST/PUT/DELETE) `[Authorize]` ile korunur, okuma herkese açık. Demo kullanıcı tohumu: `demo@market.local` / `Demo123!`. Gizli anahtar `appsettings.json` içindeki `Jwt:Secret` — üretimde ortam değişkeni/user-secrets ile değiştirin.
- CORS: `Cors:AllowedOrigins` listesi (boşsa geliştirmede açık).
  koruması eklemek isterseniz bir sonraki adım: JWT + `[Authorize]`.