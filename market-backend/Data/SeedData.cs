using MarketApi.Models;
using Microsoft.EntityFrameworkCore;

namespace MarketApi.Data;

/// <summary>
/// Açılış verisi: mobil uygulamadaki demo ürünlerle aynı kayıtlar.
/// Tablolar boşsa bir kez çalışır.
/// </summary>
public static class SeedData
{
    private static string Img(string id) =>
        $"https://images.unsplash.com/{id}?auto=format&fit=crop&w=800&q=80";

    private static uint Hash(string value)
    {
        uint hash = 5381;
        foreach (var ch in value)
        {
            hash = ((hash << 5) + hash + ch);
        }
        return hash;
    }

    private static double NextRandom(ref uint state)
    {
        state = state * 1664525u + 1013904223u;
        return ((state >> 8) & 0xFFFFFF) / 16777216.0;
    }

    private static decimal Round2(decimal value) =>
        Math.Round(value, 2, MidpointRounding.AwayFromZero);

    public static async Task SeedAsync(MarketDbContext db)
    {
        var seededUser = false;
        if (!await db.Users.AnyAsync(u => u.Email == "demo@market.local"))
        {
            db.Users.Add(new User
            {
                Email = "demo@market.local",
                PasswordHash = BCrypt.Net.BCrypt.HashPassword("Demo123!"),
                DisplayName = "Demo Kullanıcı",
            });
            seededUser = true;
        }

        if (await db.Products.AnyAsync())
        {
            if (seededUser)
            {
                await db.SaveChangesAsync();
            }
            return;
        }

        var categoryNames = new[]
        {
            "İçecek",
            "Süt & Kahvaltılık",
            "Fırın",
            "Bakliyat & Makarna",
            "Atıştırmalık",
            "Temizlik & Bakım",
            "Meyve & Sebze",
            "Diğer",
        };
        var categories = categoryNames.ToDictionary(
            name => name,
            name => new Category { Name = name });
        db.Categories.AddRange(categories.Values);

        var seeds = new (string Name, string Barcode, string Brand, string Category, string Unit, decimal Purchase, decimal Sale, decimal Stock, string Image, int CreatedDays, int UpdatedDays)[]
        {
            ("Coca-Cola 1 L", "5449000000996", "Coca-Cola", "İçecek", "L", 32.40m, 45.00m, 48m, Img("photo-1554866585-cd94860890b7"), 64, 2),
            ("Süt 1 L", "8690525000117", "Pınar", "Süt & Kahvaltılık", "L", 18.90m, 24.75m, 42m, Img("photo-1550583724-b2692b85b150"), 58, 1),
            ("Kaşar Peyniri 400 g", "8690066104203", "Sütaş", "Süt & Kahvaltılık", "Paket", 96.50m, 129.90m, 18m, Img("photo-1486297678162-eb2a19b0a32d"), 51, 4),
            ("Gezen Tavuk Yumurtası 15 Adet", "8690631001528", "Anadolu Çiftliği", "Süt & Kahvaltılık", "Paket", 74.00m, 98.50m, 26m, Img("photo-1582722872445-44dc5f7e3c8f"), 44, 3),
            ("Somun Ekmek 400 g", "20200452", "Usta Fırın", "Fırın", "Adet", 7.50m, 12.50m, 60m, Img("photo-1509440159596-0249088772ff"), 40, 0),
            ("Ayçiçek Yağı 1 L", "8690504010241", "Yudum", "Bakliyat & Makarna", "L", 52.30m, 69.90m, 8m, Img("photo-1474979266404-7eaacbcd87c5"), 38, 6),
            ("Çiçek Balı 460 g", "8690708004602", "Balparmak", "Süt & Kahvaltılık", "Adet", 138.00m, 179.90m, 12m, Img("photo-1587049352846-4a222e784d38"), 35, 5),
            ("Filtre Kahve 250 g", "8690523002506", "Tchibo", "İçecek", "Paket", 84.60m, 119.90m, 21m, Img("photo-1447933601403-0c6688de566e"), 30, 2),
            ("Baldo Pirinç 1 kg", "8690703001008", "Duru", "Bakliyat & Makarna", "kg", 61.20m, 84.90m, 34m, Img("photo-1586201375761-83865001e31c"), 27, 3),
            ("Spagetti Makarna 500 g", "8076809510349", "Barilla", "Bakliyat & Makarna", "Paket", 28.40m, 39.90m, 57m, Img("photo-1621996346565-e3dbc646d9a9"), 24, 7),
            ("Sütlü Çikolata 80 g", "8690504000808", "Ülker", "Atıştırmalık", "Adet", 19.80m, 29.90m, 89m, Img("photo-1549007994-cb92caebd54b"), 21, 1),
            ("Domates (Yerli) 1 kg", "8697001000013", "Halde", "Meyve & Sebze", "kg", 14.60m, 24.90m, 37m, Img("photo-1546094096-0df4bcaaa337"), 14, 0),
            ("Muz 1 kg", "8697001000020", "Halde", "Meyve & Sebze", "kg", 31.50m, 47.90m, 4m, Img("photo-1571771894821-ce9b6c11b08e"), 11, 1),
            ("Şampuan 500 ml", "8690527085004", "Elidor", "Temizlik & Bakım", "Adet", 57.90m, 84.90m, 16m, Img("photo-1556228720-195a672e8a03"), 8, 4),
            ("Rize Çayı 500 g", "8690702005006", "Çaykur", "İçecek", "Paket", 88.00m, 124.90m, 29m, Img("photo-1544787219-7f47ccb76574"), 3, 0),
            ("İçme Suyu 1,5 L", "8690507001506", "Pınar", "İçecek", "L", 6.20m, 9.50m, 120m, Img("photo-1554866585-cd94860890b7"), 1, 1),
        };

        var marketNames = new[] { "A101", "BİM", "ŞOK", "Migros", "CarrefourSA" };
        var products = new List<Product>();
        var history = new List<PriceHistoryEntry>();
        var marketPrices = new List<MarketPrice>();

        foreach (var seed in seeds)
        {
            var now = DateTime.UtcNow;
            var product = new Product
            {
                Name = seed.Name,
                Barcode = seed.Barcode,
                Brand = seed.Brand,
                Category = categories[seed.Category],
                Unit = seed.Unit,
                PurchasePrice = seed.Purchase,
                SalePrice = seed.Sale,
                StockQuantity = seed.Stock,
                ImageUrl = seed.Image,
                CreatedAt = now.AddDays(-seed.CreatedDays),
                UpdatedAt = now.AddDays(-seed.UpdatedDays),
            };
            product.CategoryId = product.Category.Id;
            products.Add(product);

            // Fiyat geçmişi (deterministik yürüyüş, mobil seed ile aynı mantık)
            var state = Hash(seed.Barcode);
            var sale = Round2(product.SalePrice * (decimal)(0.84 + NextRandom(ref state) * 0.06));
            var purchase = Round2(product.PurchasePrice * (decimal)(0.86 + NextRandom(ref state) * 0.06));
            foreach (var daysAgo in new[] { 84, 56, 28, 10 })
            {
                history.Add(new PriceHistoryEntry
                {
                    ProductId = product.Id,
                    PurchasePrice = purchase,
                    SalePrice = sale,
                    ChangedAt = now.AddDays(-daysAgo).AddHours(-NextRandom(ref state) * 10),
                });
                sale = Round2(sale * (decimal)(0.95 + NextRandom(ref state) * 0.11));
                purchase = Round2(purchase * (decimal)(0.96 + NextRandom(ref state) * 0.09));
            }
            history.Add(new PriceHistoryEntry
            {
                ProductId = product.Id,
                PurchasePrice = product.PurchasePrice,
                SalePrice = product.SalePrice,
                ChangedAt = product.UpdatedAt,
                Note = "Güncel fiyat",
            });

            // Rakip market fiyatları (demo amaçlı tohum verisi)
            foreach (var marketName in marketNames)
            {
                var marketState = Hash($"{seed.Barcode}|{marketName}");
                var factor = 0.86 + (marketState % 260) / 1000.0;
                var price = Math.Round(product.SalePrice * (decimal)factor * 10m) / 10m;
                if (price < 0.5m)
                {
                    price = 0.5m;
                }
                var minutesAgo = 20 + (int)(NextRandom(ref marketState) * 1400);
                marketPrices.Add(new MarketPrice
                {
                    ProductId = product.Id,
                    Barcode = seed.Barcode,
                    MarketName = marketName,
                    Price = price,
                    Currency = "TRY",
                    LastUpdated = now.AddMinutes(-minutesAgo),
                    Source = "seed",
                });
            }
        }

        db.Products.AddRange(products);
        db.PriceHistory.AddRange(history);
        db.MarketPrices.AddRange(marketPrices);

        if (!await db.StoreSettings.AnyAsync())
        {
            db.StoreSettings.Add(new StoreSettings
            {
                MarketName = "Bizim Market",
            });
        }

        await db.SaveChangesAsync();
    }
}