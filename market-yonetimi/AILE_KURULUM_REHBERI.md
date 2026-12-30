# Marketim — Ailece Kurulum ve Kullanım Rehberi

Bu uygulama App Store veya Google Play'e çıkmadan aile içi tüm telefonlarda (Android + iPhone) ortak veritabanıyla çalışacak şekilde hazırlanmıştır.

---

## 1. Aile İçi Ortak Bulut Veritabanı (Ücretsiz — 5 Dakika)

Biri fiyat güncellediğinde veya Excel (`.xlsx`) yüklediğinde herkesin telefonunda anında görünmesi için:

1. [supabase.com](https://supabase.com) adresinden ücretsiz hesap açıp yeni bir proje oluşturun (ör. `marketim`).
2. Sol menüden **SQL Editor -> New Query** açın.
3. `market-yonetimi/supabase/schema.sql` dosyasının içeriğini yapıştırıp **Run** butonuna basın.
4. Sol menüden **Project Settings -> API** sayfasına gidin ve şu iki değeri kopyalayın:
   - **Project URL** (`https://xxxx.supabase.co`)
   - **anon public** key
5. İki şekilde bağlayabilirsiniz:
   - **Build almadan önce (önerilen):** `market-yonetimi/.env` dosyasına ekleyin:
     ```env
     EXPO_PUBLIC_SUPABASE_URL=https://xxxx.supabase.co
     EXPO_PUBLIC_SUPABASE_ANON_KEY=eyJ...
     ```
     Bu şekilde alınan her APK / build otomatik olarak ortak buluta bağlı açılır.
   - **Veya uygulama içinden:** Telefonda **Ayarlar -> Aile Ortak Bulut (Supabase)** kutusuna URL ve Anon Key'i yapıştırıp **Kaydet ve Bağlan** deyin.
6. İlk bağlanan telefonda **Buluta Aktar** butonuna bir kez basın; mevcut katalog buluta çıkar. Diğer aile telefonları açıldığında güncel fiyatları otomatik çeker.

---

## 2. Telefonlara Kurulum (App Store / Play Store Olmadan)

### Android Telefonlar (Kalıcı APK)
`market-yonetimi` klasöründe bir kez çalıştırın:
```bash
npx eas login
npx eas build -p android --profile preview
```
İşlem bitince verilen indirme linkini WhatsApp'tan aileye gönderin. Herkes linke tıklayıp APK'yı kurabilir (Play Store gerekmez, Mac kapalıyken de çalışır).

### iPhone Telefonlar
Apple, App Store dışında kalıcı kurulumu geliştirici imzasına bağlar. İki yolunuz var:
1. **Ücretsiz yol (Expo Go + EAS Update — Mac kapalıyken de çalışır):**
   ```bash
   npx eas update --branch preview --message "İlk sürüm"
   ```
   iPhone'lara **Expo Go** kurulur ve EAS Update linki/QR'ı açılır; artık Mac bilgisayara ihtiyaç duymadan her yerden çalışır.
2. **Ana ekranda bağımsız uygulama ikonu (Apple Developer hesabı varsa):**
   ```bash
   npx eas device:create          # Ailedeki iPhone'ların UDID'lerini ekler
   npx eas build -p ios --profile preview
   ```
   Oluşan linkten iPhone'lara doğrudan kurulur (App Store incelemesi gerekmez).

---

## 3. Günlük Kullanım Akışı

- **Tedarikçi Excel (`.xlsx`) gelince:** Ana Sayfa'daki **Fiyat Listesi Yükle (XLSX / PDF)** butonuna basın -> dosyayı seçin -> **Eski Marjı Koru** veya **Sabit % Marj** seçip **Fiyatları Güncelle** deyin. Zarar riski olan ürünler kırmızı uyarıyla gösterilir.
- **Diğer marketlerin fiyatları (BİM, A101, ŞOK, Migros, Tarım Kredi):** **Karşılaştırma** sekmesinde tek ürün için **Bu Ürünün Canlı Fiyatlarını Çek** veya katalog için **Toplu Canlı Güncelle** butonuna basın. Kendi fiyatınızı değiştirmek için sağ üstteki **Bizde (Düzenle)** tutarına dokunup anında kaydedin.
- **Şehir ayarı:** **Ayarlar -> Canlı Fiyat Konumu** altından kendi şehrinizi seçin.
