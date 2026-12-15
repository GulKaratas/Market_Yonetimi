# Market Projesi

Mobil uygulama (`market-yonetimi`) ve ASP.NET Core API (`market-backend`)
tek repoda toplanmis monorepo yapisidir.

## Yapı

```
market-projesi/
|-- market-yonetimi/   Expo / React Native mobil uygulama (Marketim)
|-- market-backend/    ASP.NET Core Web API (net8.0, SQL Server, EF Core, JWT)
|-- .gitignore
`-- README.md
```

## Gereksinimler

- Node.js (LTS) ve npm
- .NET 8 SDK
- SQL Server: yerel kurulum veya `market-backend/docker-compose.yml` ile Docker
- Fiziksel cihazda test icin Expo Go

## Backend (market-backend)

```bash
cd market-backend
docker compose up -d   # Yalnizca SQL Server servisi; kendi SQL Serveriniz varsa atlayin
dotnet restore
dotnet run             # Development: http://localhost:5000/swagger
```

Notlar:

- Acilista EF Core migration ve seed verisi otomatik calisir.
- Baglanti bilgisi: `appsettings.json` -> `ConnectionStrings:DefaultConnection`.
- JWT: `Jwt:*` anahtarlari (`Secret`, `Issuer`, `Audience`, `ExpiryMinutes`).
- Port: `Properties/launchSettings.json` -> 5000.
- Testler: `dotnet test` (`tests/MarketApi.Tests`).

## Mobil uygulama (market-yonetimi)

```bash
cd market-yonetimi
npm install
copy .env.example .env   # PowerShell: Copy-Item .env.example .env
npx expo start           # secenekler: --android / --ios / --web
```

Ortam degiskenleri (`.env`):

- `EXPO_PUBLIC_API_URL`: ornek `http://localhost:5000/api`. Fiziksel cihazda
  `localhost` yerine bilgisayarinizin yerel ag IP adresini yazin.
- `EXPO_PUBLIC_USE_MOCK_API`: `true` ise uygulama backend olmadan mock/local
  modda calisir (varsayilan); gercek API icin `false` yapin.
- `EXPO_PUBLIC_APP_ENV`: ornek `development`.

Not: Kamera ve SQLite gibi native moduller nedeniyle gerekirse Expo Go yerine
development build kullanin (`npx expo run:android` veya EAS).

Dogrulama: `npx tsc --noEmit`

## GitHub'a push etme

Repo kokunde `git init -b main` ile ilk commit hazirdir. Remote ekleyip gonderin:

```bash
git remote add origin <repo-url>
git push -u origin main
```

Uyari: Push oncesi `market-backend/appsettings.json` ve
`market-backend/docker-compose.yml` icindeki yerel gelistirme parolalari ve
secret degerleri gozden gecirilmelidir; gerekiyorsa placeholder veya
user-secrets ile degistirin. Gercek `.env` dosyalari `.gitignore` ile
repo disinda tutulur (`.env.example` haric).