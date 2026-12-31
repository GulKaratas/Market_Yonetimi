import { router, useFocusEffect } from 'expo-router';
import {
  Bell,
  Check,
  ChevronRight,
  Cloud,
  Download,
  FileUp,
  Info,
  LifeBuoy,
  Mail,
  MapPin,
  Palette,
  RefreshCw,
  RotateCcw,
  Server,
  ShieldAlert,
  Store,
  Upload,
  X,
} from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  useColorScheme,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ConfirmModal } from '../src/components/ConfirmModal';
import { BackButton, SectionHeader, type IconComponent } from '../src/components/primitives';
import { useToast } from '../src/components/Toast';
import { isApiMode, isMockMode, isSupabaseMode } from '../src/config/environment';
import { apiConfig } from '../src/services/api/apiConfig';
import {
  clearRuntimeCloudConfig,
  getCloudConfig,
  getLastCloudSyncAt,
  pushLocalStateToCloud,
  saveRuntimeCloudConfig,
  testCloudConnection,
  type CloudConfig,
} from '../src/services/cloud/supabaseService';
import { formatDateTime } from '../src/utils/date';
import {
  DEFAULT_LIVE_LOCATION,
  loadPreferences,
  savePreferences,
  type AppPreferences,
  type LivePriceLocation,
  type NotificationPreferences,
  type ThemePreference,
} from '../src/services/preferencesService';
import {
  exportBackupToJson,
  getBackupReminderState,
  pickBackupFile,
  type ValidatedBackup,
} from '../src/services/storage/backupService';
import { useStore } from '../src/store/StoreContext';
import { colors, radius, shadowCard, spacing } from '../src/theme/theme';
import { initialsOf } from '../src/utils/text';

const CITY_PRESETS: { label: string; location: LivePriceLocation }[] = [
  { label: 'Uşak', location: { latitude: 38.6823, longitude: 29.4082, distance: 15 } },
  { label: 'İstanbul', location: { latitude: 41.0082, longitude: 28.9784, distance: 15 } },
  { label: 'Ankara', location: { latitude: 39.9334, longitude: 32.8597, distance: 15 } },
  { label: 'İzmir', location: { latitude: 38.4237, longitude: 27.1428, distance: 15 } },
  { label: 'Bursa', location: { latitude: 40.195, longitude: 29.0601, distance: 15 } },
  { label: 'Antalya', location: { latitude: 36.8841, longitude: 30.7056, distance: 15 } },
];

function parseCoordinate(text: string): number {
  return Number(text.trim().replace(/\s/g, '').replace(',', '.'));
}

export default function SettingsScreen() {
  const insets = useSafeAreaInsets();
  const { marketName, setMarketName, products, favoriteIds, resetDemoData, restoreBackup, refresh } =
    useStore();
  const toast = useToast();
  const [nameInput, setNameInput] = useState(marketName);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [backupBusy, setBackupBusy] = useState<'export' | 'restore' | null>(null);
  const [pendingBackup, setPendingBackup] = useState<ValidatedBackup | null>(null);

  const [prefs, setPrefs] = useState<AppPreferences | null>(null);
  const [backupReminder, setBackupReminder] = useState(false);
  const [sheet, setSheet] = useState<
    'notifications' | 'theme' | 'about' | 'help' | 'profile' | null
  >(null);
  const [profileNameInput, setProfileNameInput] = useState('');
  const [profilePhoneInput, setProfilePhoneInput] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [latInput, setLatInput] = useState(String(DEFAULT_LIVE_LOCATION.latitude));
  const [lonInput, setLonInput] = useState(String(DEFAULT_LIVE_LOCATION.longitude));
  const [distanceInput, setDistanceInput] = useState(String(DEFAULT_LIVE_LOCATION.distance));
  const [savingLocation, setSavingLocation] = useState(false);
  const [cloudConfig, setCloudConfig] = useState<CloudConfig | null>(null);
  const [cloudUrlInput, setCloudUrlInput] = useState('');
  const [cloudKeyInput, setCloudKeyInput] = useState('');
  const [cloudLastSync, setCloudLastSync] = useState<string | null>(null);
  const [cloudBusy, setCloudBusy] = useState<'save' | 'sync' | 'push' | 'disconnect' | null>(null);
  const [helpOpenIndex, setHelpOpenIndex] = useState<number | null>(0);
  const colorScheme = useColorScheme();
  const isDark =
    prefs?.theme === 'dark' || (prefs?.theme === 'system' && colorScheme === 'dark');

  // Market adı dışarıdan (yükleme/sıfırlama) değişince kutuyu güncelle.
  useEffect(() => {
    setNameInput(marketName);
  }, [marketName]);

  // Kayıtlı canlı fiyat konumu kutulara yansıtılır.
  useEffect(() => {
    if (!prefs) return;
    setLatInput(String(prefs.livePrices.latitude));
    setLonInput(String(prefs.livePrices.longitude));
    setDistanceInput(String(prefs.livePrices.distance));
  }, [prefs?.livePrices.latitude, prefs?.livePrices.longitude, prefs?.livePrices.distance]);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      getBackupReminderState()
        .then((state) => {
          if (alive) setBackupReminder(state.needsReminder);
        })
        .catch(() => undefined);
      loadPreferences()
        .then((value) => {
          if (!alive) return;
          setPrefs(value);
          setProfileNameInput(value.profile.displayName);
          setProfilePhoneInput(value.profile.phone);
        })
        .catch(() => undefined);
      getCloudConfig()
        .then((cfg) => {
          if (!alive) return;
          setCloudConfig(cfg);
          if (cfg) {
            setCloudUrlInput(cfg.url);
            setCloudKeyInput(cfg.anonKey);
          }
        })
        .catch(() => undefined);
      getLastCloudSyncAt()
        .then((ts) => {
          if (alive) setCloudLastSync(ts);
        })
        .catch(() => undefined);
      return () => {
        alive = false;
      };
    }, []),
  );

  const persistPrefs = async (patch: Partial<AppPreferences>) => {
    try {
      const next = await savePreferences(patch);
      setPrefs(next);
      return next;
    } catch (error) {
      console.warn('Tercih kaydedilemedi:', error);
      toast('Kaydedilemedi. Tekrar dene.', 'error');
      return null;
    }
  };

  const updateNotifications = (patch: Partial<NotificationPreferences>) => {
    if (!prefs) return;
    const nextNotifications = { ...prefs.notifications, ...patch };
    setPrefs({ ...prefs, notifications: nextNotifications });
    void persistPrefs({ notifications: nextNotifications }).then((saved) => {
      if (!saved) loadPreferences().then(setPrefs).catch(() => undefined);
    });
  };

  const chooseTheme = async (theme: ThemePreference) => {
    const saved = await persistPrefs({ theme });
    if (saved) {
      setSheet(null);
      toast('Tema kaydedildi');
    }
  };

  const openProfileSheet = () => {
    setProfileNameInput(prefs?.profile.displayName ?? '');
    setProfilePhoneInput(prefs?.profile.phone ?? '');
    setSheet('profile');
  };

  const saveProfile = async () => {
    const name = profileNameInput.trim();
    if (!name) {
      toast('Ad boş olamaz', 'warning');
      return;
    }
    setSavingProfile(true);
    try {
      const saved = await persistPrefs({
        profile: { displayName: name, phone: profilePhoneInput.trim() },
      });
      if (!saved) return;
      setSheet(null);
      toast('Profil kaydedildi');
    } catch (error) {
      console.warn('Profil kaydedilemedi:', error);
      toast('Kaydedilemedi. Tekrar dene.', 'error');
    } finally {
      setSavingProfile(false);
    }
  };

  const openSupportMail = async () => {
    try {
      await Linking.openURL('mailto:destek@marketim.local?subject=Marketim%20Destek');
    } catch {
      toast('E-posta uygulaması açılamadı', 'error');
    }
  };

  const saveName = async () => {
    const trimmed = nameInput.trim();
    if (!trimmed) {
      toast('Market adı boş olamaz', 'warning');
      return;
    }
    try {
      await setMarketName(trimmed);
      toast('Market adı kaydedildi');
    } catch (error) {
      console.warn('Market adi kaydedilemedi:', error);
      toast('Kaydedilemedi. Tekrar dene.', 'error');
    }
  };

  const saveLiveLocation = async (location: LivePriceLocation) => {
    if (savingLocation) return;
    const latitude = parseCoordinate(String(location.latitude));
    const longitude = parseCoordinate(String(location.longitude));
    const distance = Math.round(parseCoordinate(String(location.distance)));
    if (
      !Number.isFinite(latitude) ||
      latitude < -90 ||
      latitude > 90 ||
      !Number.isFinite(longitude) ||
      longitude < -180 ||
      longitude > 180 ||
      !Number.isFinite(distance) ||
      distance < 1 ||
      distance > 100
    ) {
      toast('Konumu kontrol et: enlem -90/90, boylam -180/180, mesafe 1-100 km olmalı.', 'warning');
      return;
    }
    setSavingLocation(true);
    try {
      const saved = await persistPrefs({ livePrices: { latitude, longitude, distance } });
      if (saved) {
        setLatInput(String(saved.livePrices.latitude));
        setLonInput(String(saved.livePrices.longitude));
        setDistanceInput(String(saved.livePrices.distance));
        toast('Canlı fiyat konumu kaydedildi');
      }
    } finally {
      setSavingLocation(false);
    }
  };

  const handleSaveLiveLocation = () => {
    void saveLiveLocation({
      latitude: parseCoordinate(latInput),
      longitude: parseCoordinate(lonInput),
      distance: parseCoordinate(distanceInput),
    });
  };

  const handleSaveCloud = async () => {
    if (cloudBusy) return;
    setCloudBusy('save');
    try {
      const check = await testCloudConnection({ url: cloudUrlInput, anonKey: cloudKeyInput });
      const saved = await saveRuntimeCloudConfig(cloudUrlInput, cloudKeyInput);
      setCloudConfig(saved);
      await refresh();
      setCloudLastSync(await getLastCloudSyncAt());
      toast(`Bulut bağlandı (${check.productCount} ürün)`, 'success');
    } catch (error) {
      console.warn('Bulut bağlantısı kurulamadı:', error);
      toast(
        error instanceof Error ? error.message : 'Bulut bağlantısı kurulamadı.',
        'error',
      );
    } finally {
      setCloudBusy(null);
    }
  };

  const handleSyncCloud = async () => {
    if (cloudBusy) return;
    setCloudBusy('sync');
    try {
      await refresh();
      setCloudLastSync(await getLastCloudSyncAt());
      toast('Ortak buluttan güncel fiyatlar çekildi', 'success');
    } catch (error) {
      console.warn('Buluttan eşitlenemedi:', error);
      toast('Buluttan eşitlenemedi. İnterneti kontrol et.', 'error');
    } finally {
      setCloudBusy(null);
    }
  };

  const handlePushLocalToCloud = async () => {
    if (cloudBusy) return;
    setCloudBusy('push');
    try {
      const summary = await pushLocalStateToCloud();
      setCloudLastSync(await getLastCloudSyncAt());
      toast(
        `Buluta aktarıldı: ${summary.products} ürün, ${summary.competitorPrices} rakip fiyatı`,
        'success',
      );
    } catch (error) {
      console.warn('Buluta aktarılamadı:', error);
      toast(
        error instanceof Error ? error.message : 'Veriler buluta aktarılamadı.',
        'error',
      );
    } finally {
      setCloudBusy(null);
    }
  };

  const handleDisconnectCloud = async () => {
    if (cloudBusy) return;
    setCloudBusy('disconnect');
    try {
      await clearRuntimeCloudConfig();
      setCloudConfig(null);
      setCloudUrlInput('');
      setCloudKeyInput('');
      toast('Bulut bağlantısı kesildi (yerel moda geçildi)', 'info');
    } finally {
      setCloudBusy(null);
    }
  };

  const handleReset = async () => {
    try {
      await resetDemoData();
      setConfirmOpen(false);
      toast('Katalog yenilendi (SEHER GIDA)', 'info');
    } catch (error) {
      console.warn('Demo verileri sifirlanamadi:', error);
      setConfirmOpen(false);
      toast('Sıfırlanmadı. Tekrar dene.', 'error');
    }
  };

  const handleExportBackup = async () => {
    if (backupBusy) return;
    setBackupBusy('export');
    try {
      const result = await exportBackupToJson();
      setBackupReminder(false);
      toast(
        result.shared
          ? 'Yedek hazır, paylaşım menüsü açıldı'
          : `Yedek hazır: ${result.fileName}`,
        result.shared ? 'success' : 'info',
      );
    } catch (error) {
      console.warn('Yedek oluşturulamadı:', error);
      toast('Yedek oluşturulamadı. Tekrar dene.', 'error');
    } finally {
      setBackupBusy(null);
    }
  };

  const handlePickBackup = async () => {
    if (backupBusy) return;
    setBackupBusy('restore');
    try {
      const picked = await pickBackupFile();
      if (picked) setPendingBackup(picked);
    } catch (error) {
      console.warn('Yedek dosyası seçilemedi:', error);
      toast(error instanceof Error ? error.message : 'Yedek dosyası okunamadı.', 'error');
    } finally {
      setBackupBusy(null);
    }
  };

  const handleRestoreBackup = async () => {
    if (!pendingBackup || backupBusy === 'restore') return;
    setBackupBusy('restore');
    try {
      const result = await restoreBackup(pendingBackup);
      setPendingBackup(null);
      const restoredPrefs = await loadPreferences();
      setPrefs(restoredPrefs);
      setProfileNameInput(restoredPrefs.profile.displayName);
      setProfilePhoneInput(restoredPrefs.profile.phone);
      toast(
        `Yedek geri yüklendi: ${result.products} ürün, ${result.favorites} favori`,
        'success',
      );
    } catch (error) {
      console.warn('Yedek geri yüklenemedi:', error);
      setPendingBackup(null);
      toast('Yedek geri yüklenemedi. Tekrar dene.', 'error');
    } finally {
      setBackupBusy(null);
    }
  };

  const menuRows: {
    icon: IconComponent;
    label: string;
    value?: string;
    danger?: boolean;
    onPress: () => void;
  }[] = [
    {
      icon: FileUp,
      label: 'Fiyat Listesi Yükle',
      value: 'PDF • XLSX • CSV',
      onPress: () => router.push('/import-prices'),
    },
    {
      icon: Bell,
      label: 'Bildirim Ayarları',
      value: prefs ? (prefs.notifications.enabled ? 'Açık' : 'Kapalı') : '…',
      onPress: () => setSheet('notifications'),
    },
    {
      icon: Palette,
      label: 'Tema Seçimi',
      value:
        prefs?.theme === 'dark'
          ? 'Koyu'
          : prefs?.theme === 'light'
            ? 'Açık'
            : 'Sistem',
      onPress: () => setSheet('theme'),
    },
    {
      icon: Info,
      label: 'Uygulama Hakkında',
      onPress: () => setSheet('about'),
    },
    {
      icon: LifeBuoy,
      label: 'Yardım ve Destek',
      onPress: () => setSheet('help'),
    },
  ];

  const infoRows: { label: string; value: string }[] = [
    { label: 'Para Birimi', value: 'Türk Lirası (₺)' },
    { label: 'Kayıtlı Ürün', value: `${products.length} ürün` },
    {
      label: 'Veri Kaynağı',
      value: isSupabaseMode
        ? 'Aile Ortak Bulutu (Supabase)'
        : isMockMode
          ? 'Yerel (SQLite)'
          : 'ASP.NET Core API',
    },
    {
      label: 'Fiyat Karşılaştırma',
      value: 'BİM • A101 • Tarım Kredi • Migros (canlı API + elle)',
    },
  ];

  const ui = isDark
    ? {
        sheet: '#1C261E',
        text: '#F2F7F3',
        sub: '#A9BFAE',
        border: '#2C3A2F',
        row: '#243128',
        inputBg: '#243128',
      }
    : {
        sheet: colors.surface,
        text: colors.ink,
        sub: colors.mutedDark,
        border: colors.border,
        row: colors.surfaceMuted,
        inputBg: colors.bg,
      };

  const sheetTitle =
    sheet === 'notifications'
      ? 'Bildirim Ayarları'
      : sheet === 'theme'
        ? 'Tema Seçimi'
        : sheet === 'about'
          ? 'Uygulama Hakkında'
          : sheet === 'help'
            ? 'Yardım ve Destek'
            : 'Profil';

  const faqItems: { question: string; answer: string }[] = [
    {
      question: 'Ürün nasıl eklerim?',
      answer:
        'Ürünlerim sekmesindeki + butonunu kullan. Barkodu elle yazabilir veya kamerayla okutabilirsin. Fotoğrafı galeriden seçebilir ya da hazır görsellerden birini kullanabilirsin.',
    },
    {
      question: 'Fiyat listesini nasıl yüklerim?',
      answer:
        'Ayarlar veya Ürünlerim ekranındaki yükle simgesinden PDF, Word, Excel (XLSX/XLS), CSV ya da TXT dosyanı seç. Önizlemede değişiklikleri onayla; fiyatlar ürünlere uygulanır.',
    },
    {
      question: 'Bildirimleri nasıl kontrol ederim?',
      answer:
        'Bildirim Ayarları ekranından bildirimleri tamamen kapatabilir ya da yalnızca kritik stok ve rakip fiyat uyarılarını açık tutabilirsin. Tercihlerin cihazda saklanır.',
    },
    {
      question: 'Rakip fiyatları nereden geliyor?',
      answer:
        'BİM, A101, Tarım Kredi, Migros, ŞOK, CarrefourSA ve Hakmar fiyatları marketfiyati.org.tr üzerinden otomatik canlı çekilir ve aile bulutuyla paylaşılır. İstersen Karşılaştırma ekranından elle de fiyat girebilirsin; sahte fiyat gösterilmez.',
    },
  ];

  return (
    <View
      style={[
        styles.screen,
        { paddingTop: insets.top + spacing.sm },
        isDark ? styles.screenDark : null,
      ]}
    >
      <View style={styles.header}>
        <BackButton
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)'))}
        />
        <Text style={[styles.headerTitle, isDark ? styles.headerTitleDark : null]}>
          Ayarlar
        </Text>
        <View style={styles.headerSpacer} />
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Pressable
          onPress={openProfileSheet}
          style={({ pressed }) => [
            styles.profileCard,
            shadowCard,
            { opacity: pressed ? 0.92 : 1 },
          ]}
          accessibilityRole="button"
          accessibilityLabel="Profil"
        >
          <View style={styles.profileAvatar}>
            <Text style={styles.profileAvatarText}>
              {initialsOf(prefs?.profile.displayName || marketName)}
            </Text>
          </View>
          <View style={styles.flex1}>
            <Text style={styles.profileName} numberOfLines={1}>
              {prefs?.profile.displayName || marketName}
            </Text>
            <Text style={styles.profileSub} numberOfLines={1}>
              {prefs?.profile.phone || 'Market Yöneticisi'}
            </Text>
          </View>
          <ChevronRight size={19} color={colors.muted} strokeWidth={2.2} />
        </Pressable>

        {backupReminder ? (
          <Pressable
            onPress={() => void handleExportBackup()}
            disabled={backupBusy !== null}
            style={({ pressed }) => [styles.backupBanner, { opacity: pressed ? 0.9 : 1 }]}
            accessibilityRole="button"
            accessibilityLabel="Yedek alın, verilerinizi korumak için yedek alın"
          >
            <View style={styles.backupBannerIconWrap}>
              <ShieldAlert size={19} color={colors.warning} strokeWidth={2.1} />
            </View>
            <View style={styles.flex1}>
              <Text style={styles.backupBannerTitle}>Verilerinizi korumak için yedek alın</Text>
              <Text style={styles.backupBannerDesc}>
                Son yedeğiniz 7 günden eski veya hiç alınmamış. Dokunun, yedeğiniz hazırlansın.
              </Text>
            </View>
            <Text style={styles.backupBannerAction}>Yedekle</Text>
          </Pressable>
        ) : null}

        <View style={[styles.menuCard, shadowCard]}>
          {menuRows.map((row, index) => {
            const Icon = row.icon;
            return (
              <Pressable
                key={row.label}
                onPress={row.onPress}
                style={({ pressed }) => [
                  styles.menuRow,
                  index > 0 && styles.menuRowBorder,
                  { opacity: pressed ? 0.85 : 1 },
                ]}
                accessibilityRole="button"
                accessibilityLabel={row.label}
              >
                <View
                  style={[
                    styles.menuIconWrap,
                    row.danger ? styles.menuIconWrapDanger : styles.menuIconWrapDefault,
                  ]}
                >
                  <Icon
                    size={18}
                    color={row.danger ? colors.danger : colors.primaryDark}
                    strokeWidth={2.1}
                  />
                </View>
                <Text
                  style={[styles.menuLabel, row.danger && styles.menuLabelDanger]}
                  numberOfLines={1}
                >
                  {row.label}
                </Text>
                {row.value ? (
                  <Text style={styles.menuValue} numberOfLines={1}>
                    {row.value}
                  </Text>
                ) : null}
                {!row.danger ? (
                  <ChevronRight size={17} color={colors.muted} strokeWidth={2.2} />
                ) : null}
              </Pressable>
            );
          })}
        </View>

        <View style={styles.sectionGap}>
          <SectionHeader
            title="Aile Ortak Bulut (Supabase)"
            subtitle="Biri fiyat güncelleyince tüm aile telefonlarında anında görünür"
          />
          <View style={[styles.card, shadowCard]}>
            <View style={styles.fieldIconRow}>
              <View style={styles.fieldIconWrap}>
                <Cloud size={18} color={colors.primary} strokeWidth={2.1} />
              </View>
              <View style={styles.flex1}>
                <Text style={styles.fieldLabel}>
                  {cloudConfig ? 'Bağlı — Ortak Bulut Aktif' : 'Yerel Mod (Henüz Buluta Bağlı Değil)'}
                </Text>
                {cloudLastSync ? (
                  <Text style={styles.cloudMeta}>
                    Son eşitleme: {formatDateTime(cloudLastSync)}
                  </Text>
                ) : null}
              </View>
            </View>

            {cloudConfig?.source === 'env' ? (
              <Text style={styles.cloudHint}>
                Bulut bağlantısı uygulama yapılandırmasından (.env) otomatik aktif.
              </Text>
            ) : (
              <>
                <TextInput
                  value={cloudUrlInput}
                  onChangeText={setCloudUrlInput}
                  placeholder="https://PROJE-ID.supabase.co"
                  placeholderTextColor={colors.muted}
                  autoCapitalize="none"
                  autoCorrect={false}
                  style={styles.input}
                />
                <TextInput
                  value={cloudKeyInput}
                  onChangeText={setCloudKeyInput}
                  placeholder="Supabase Anon Public Key"
                  placeholderTextColor={colors.muted}
                  autoCapitalize="none"
                  autoCorrect={false}
                  style={[styles.input, { marginTop: spacing.sm }]}
                />
                <Pressable
                  onPress={() => void handleSaveCloud()}
                  disabled={cloudBusy !== null}
                  style={({ pressed }) => [
                    styles.saveButton,
                    { opacity: cloudBusy !== null ? 0.6 : pressed ? 0.9 : 1 },
                  ]}
                >
                  <Text style={styles.saveButtonText}>
                    {cloudBusy === 'save' ? 'Bağlanıyor…' : 'Kaydet ve Bağlan'}
                  </Text>
                </Pressable>
              </>
            )}

            {cloudConfig ? (
              <View style={styles.cloudActionsRow}>
                <Pressable
                  onPress={() => void handleSyncCloud()}
                  disabled={cloudBusy !== null}
                  style={({ pressed }) => [
                    styles.cloudActionBtn,
                    { opacity: cloudBusy !== null ? 0.6 : pressed ? 0.88 : 1 },
                  ]}
                >
                  <RefreshCw size={15} color={colors.primaryDark} strokeWidth={2.2} />
                  <Text style={styles.cloudActionText}>
                    {cloudBusy === 'sync' ? 'Çekiliyor…' : 'Buluttan Çek'}
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => void handlePushLocalToCloud()}
                  disabled={cloudBusy !== null}
                  style={({ pressed }) => [
                    styles.cloudActionBtn,
                    { opacity: cloudBusy !== null ? 0.6 : pressed ? 0.88 : 1 },
                  ]}
                >
                  <Upload size={15} color={colors.primaryDark} strokeWidth={2.2} />
                  <Text style={styles.cloudActionText}>
                    {cloudBusy === 'push' ? 'Aktarılıyor…' : 'Buluta Aktar'}
                  </Text>
                </Pressable>
              </View>
            ) : null}

            {cloudConfig && cloudConfig.source === 'settings' ? (
              <Pressable
                onPress={() => void handleDisconnectCloud()}
                disabled={cloudBusy !== null}
                style={styles.cloudDisconnectBtn}
              >
                <Text style={styles.cloudDisconnectText}>Bağlantıyı Kes</Text>
              </Pressable>
            ) : null}
          </View>
        </View>

        <View style={styles.sectionGap}>
          <SectionHeader title="Market Bilgileri" subtitle="Adın karşılaştırmada görünür" />
        <View style={[styles.card, shadowCard]}>
          <View style={styles.fieldIconRow}>
            <View style={styles.fieldIconWrap}>
              <Store size={18} color={colors.primary} strokeWidth={2.1} />
            </View>
            <Text style={styles.fieldLabel}>Market Adı</Text>
          </View>
          <TextInput
            value={nameInput}
            onChangeText={setNameInput}
            placeholder="Örn. Bizim Market"
            placeholderTextColor={colors.muted}
            style={styles.input}
          />
          <Pressable
            onPress={saveName}
            style={({ pressed }) => [
              styles.saveButton,
              { opacity: pressed ? 0.9 : 1, transform: [{ scale: pressed ? 0.985 : 1 }] },
            ]}
            accessibilityRole="button"
          >
            <Text style={styles.saveButtonText}>Kaydet</Text>
          </Pressable>
          </View>
        </View>

        <View style={styles.sectionGap}>
          <SectionHeader
            title="Canlı Fiyat Konumu"
            subtitle="BİM, A101, Tarım Kredi ve Migros fiyatları bu konuma göre çekilir"
          />
          <View style={[styles.card, shadowCard]}>
            <View style={styles.fieldIconRow}>
              <View style={styles.fieldIconWrap}>
                <MapPin size={18} color={colors.primary} strokeWidth={2.1} />
              </View>
              <Text style={styles.fieldLabel}>Şehir Seç veya Koordinat Gir</Text>
            </View>
            <View style={styles.cityChipsWrap}>
              {CITY_PRESETS.map((preset) => {
                const active =
                  prefs?.livePrices.latitude === preset.location.latitude &&
                  prefs?.livePrices.longitude === preset.location.longitude;
                return (
                  <Pressable
                    key={preset.label}
                    onPress={() => void saveLiveLocation(preset.location)}
                    disabled={savingLocation}
                    style={[
                      styles.cityChip,
                      active && styles.cityChipActive,
                      { opacity: savingLocation ? 0.65 : 1 },
                    ]}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    accessibilityLabel={`${preset.label} konumunu kullan`}
                  >
                    <Text
                      style={[
                        styles.cityChipText,
                        { color: active ? colors.white : colors.inkSoft },
                      ]}
                    >
                      {preset.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <Text style={styles.fieldLabel}>Enlem</Text>
            <TextInput
              value={latInput}
              onChangeText={setLatInput}
              placeholder={String(DEFAULT_LIVE_LOCATION.latitude)}
              placeholderTextColor={colors.muted}
              style={[styles.input, styles.coordInput]}
              keyboardType="decimal-pad"
              returnKeyType="next"
              accessibilityLabel="Enlem"
            />
            <Text style={[styles.fieldLabel, styles.coordLabelGap]}>Boylam</Text>
            <TextInput
              value={lonInput}
              onChangeText={setLonInput}
              placeholder={String(DEFAULT_LIVE_LOCATION.longitude)}
              placeholderTextColor={colors.muted}
              style={[styles.input, styles.coordInput]}
              keyboardType="decimal-pad"
              returnKeyType="next"
              accessibilityLabel="Boylam"
            />
            <Text style={[styles.fieldLabel, styles.coordLabelGap]}>
              Arama yarıçapı (km)
            </Text>
            <TextInput
              value={distanceInput}
              onChangeText={setDistanceInput}
              placeholder={String(DEFAULT_LIVE_LOCATION.distance)}
              placeholderTextColor={colors.muted}
              style={[styles.input, styles.coordInput]}
              keyboardType="number-pad"
              returnKeyType="done"
              onSubmitEditing={handleSaveLiveLocation}
              accessibilityLabel="Arama yarıçapı kilometre"
            />
            <Pressable
              onPress={handleSaveLiveLocation}
              disabled={savingLocation}
              style={({ pressed }) => [
                styles.saveButton,
                { opacity: savingLocation ? 0.7 : pressed ? 0.9 : 1 },
              ]}
              accessibilityRole="button"
            >
              <Text style={styles.saveButtonText}>
                {savingLocation ? 'Kaydediliyor…' : 'Konumu Kaydet'}
              </Text>
            </Pressable>
            <Text style={styles.coordHint}>
              Varsayılan: Uşak (38,6823 / 29,4082, 15 km). Konum yalnızca
              canlı fiyat aramasında kullanılır.
            </Text>
          </View>
        </View>

        <View style={styles.sectionGap}>
          <SectionHeader title="Veri Durumu" subtitle="Bu cihazda saklanır" />
          <View style={[styles.card, shadowCard]}>
            <View style={styles.cloudHeader}>
              <View style={styles.fieldIconWrap}>
                <Server size={18} color={colors.primary} strokeWidth={2.1} />
              </View>
              <Text style={[styles.fieldLabel, styles.flex1]}>API Bağlantısı</Text>
              <View
                style={[
                  styles.statusPill,
                  {
                    backgroundColor: isMockMode
                      ? colors.warningSoft
                      : colors.successSoft,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.statusPillText,
                    { color: isMockMode ? colors.warning : colors.success },
                  ]}
                >
                  {isSupabaseMode
                    ? 'Bulut Aktif'
                    : isMockMode
                      ? 'Yerel Mod'
                      : 'API Modu'}
                </Text>
              </View>
            </View>
            <Text style={styles.cloudDesc}>
              {isSupabaseMode
                ? 'Tüm ürünler ve canlı market fiyatları aile ortak bulutunda (Supabase) eşitlenir ve çevrimdışı için bu telefonda önbelleklenir.'
                : isMockMode
                  ? 'Veriler bu telefonda SQLite ile saklanır. Giriş gerekmez; uygulamayı açıp hemen çalışmaya başlarsın.'
                  : `Uygulama şu adrese bağlı: ${apiConfig.baseUrl}`}
            </Text>
          </View>
        </View>

        <View style={styles.sectionGap}>
          <SectionHeader title="Genel" />
          <View style={[styles.card, shadowCard, styles.infoCard]}>
            {infoRows.map((row, index) => (
              <View
                key={row.label}
                style={[styles.infoRow, index > 0 && styles.infoRowBorder]}
              >
                <Text style={styles.infoLabel}>{row.label}</Text>
                <Text style={styles.infoValue}>{row.value}</Text>
              </View>
            ))}
          </View>
        </View>

        <View style={styles.sectionGap}>
          <SectionHeader title="Veri Yönetimi" />
          <View style={[styles.card, shadowCard]}>
            <Text style={styles.dangerTitle}>Kataloğu yenile</Text>
            <Text style={styles.dangerDesc}>
              {!isApiMode
                ? 'SEHER GIDA başlangıç kataloğu geri yüklenir ve ortak bulutla eşitlenir.'
                : 'Katalog yenileme harici ASP.NET Core API modunda devre dışıdır.'}
            </Text>
            {!isApiMode ? (
              <Pressable
                onPress={() => setConfirmOpen(true)}
                style={({ pressed }) => [
                  styles.resetButton,
                  { opacity: pressed ? 0.9 : 1 },
                ]}
                accessibilityRole="button"
              >
                <RotateCcw size={17} color={colors.danger} strokeWidth={2.2} />
                <Text style={styles.resetButtonText}>Kataloğu Yenile (SEHER GIDA)</Text>
              </Pressable>
            ) : null}
          </View>
        </View>

        <View style={styles.sectionGap}>
          <SectionHeader title="Yedekleme ve Geri Yükleme" subtitle="Verilerin JSON yedeği" />
          <View style={[styles.card, shadowCard]}>
            <Text style={styles.dangerTitle}>Cihaz verilerini yedekle</Text>
            <Text style={styles.dangerDesc}>
              Ürünler, fiyat geçmişi, favoriler ve tercihler tek .json dosyasında saklanır.
              Geri yükleme mevcut verilerin üzerine yazar.
            </Text>
            <Pressable
              onPress={() => void handleExportBackup()}
              disabled={backupBusy !== null}
              style={({ pressed }) => [
                styles.backupButton,
                { opacity: backupBusy !== null ? 0.7 : pressed ? 0.9 : 1 },
              ]}
              accessibilityRole="button"
              accessibilityLabel="Yedeği dışa aktar"
            >
              {backupBusy === 'export' ? (
                <ActivityIndicator size="small" color={colors.white} />
              ) : (
                <Download size={17} color={colors.white} strokeWidth={2.2} />
              )}
              <Text style={styles.saveButtonText}>
                {backupBusy === 'export' ? 'Yedek hazırlanıyor…' : 'Yedeği Dışa Aktar (.json)'}
              </Text>
            </Pressable>
            <Pressable
              onPress={() => void handlePickBackup()}
              disabled={backupBusy !== null}
              style={({ pressed }) => [
                styles.backupButtonOutline,
                { opacity: backupBusy !== null ? 0.7 : pressed ? 0.9 : 1 },
              ]}
              accessibilityRole="button"
              accessibilityLabel="Yedekten geri yükle"
            >
              {backupBusy === 'restore' ? (
                <ActivityIndicator size="small" color={colors.primaryDark} />
              ) : (
                <Upload size={17} color={colors.primaryDark} strokeWidth={2.2} />
              )}
              <Text style={styles.backupButtonOutlineText}>Yedekten Geri Yükle (.json)</Text>
            </Pressable>
          </View>
        </View>

        <View style={styles.sectionGap}>
          <SectionHeader title="Uygulama" subtitle="Marketim v1.0.0" />
          <View style={[styles.card, shadowCard]}>
            <Text style={styles.aboutText}>
              Marketim; ürünlerini, alış ve satış fiyatlarını tek yerden yönetmeni ve
              diğer market fiyatlarıyla karşılaştırmanı sağlar.
            </Text>
            <Text style={[styles.aboutText, styles.aboutSecond]}>
              Veriler bu telefonda saklanır. Rakip fiyatları marketfiyati.org.tr
              üzerinden canlı çekilir ya da Karşılaştırma ekranından elle girilir;
              sahte fiyat gösterilmez.
            </Text>
          </View>
        </View>

        <Text
          style={[styles.footerNote, isDark ? styles.footerNoteDark : null]}
        >
          Marketim • Stok ve fiyat yönetimi
        </Text>
      </ScrollView>

      <Modal
        visible={sheet !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setSheet(null)}
      >
        <Pressable style={styles.modalBackdrop} onPress={() => setSheet(null)}>
          <Pressable
            style={[styles.sheet, { backgroundColor: ui.sheet }]}
            onPress={(e) => e.stopPropagation()}
          >
            <View style={styles.sheetHandle} />
            <View style={styles.sheetHeader}>
              <Text style={[styles.sheetTitle, { color: ui.text }]}>{sheetTitle}</Text>
              <Pressable onPress={() => setSheet(null)} hitSlop={8} accessibilityLabel="Kapat">
                <X size={20} color={ui.sub} strokeWidth={2.2} />
              </Pressable>
            </View>
            <ScrollView showsVerticalScrollIndicator={false}>
              {sheet === 'notifications' ? (
                prefs ? (
                  <View>
                    <Text style={[styles.sheetDesc, { color: ui.sub }]}>
                      Tercihlerin cihazda saklanır ve ana sayfa bildirimlerinde uygulanır.
                    </Text>
                    {(
                      [
                        {
                          key: 'enabled' as const,
                          label: 'Bildirimler',
                          desc: 'Tüm bildirimleri açar veya kapatır',
                        },
                        {
                          key: 'stockAlerts' as const,
                          label: 'Kritik stok uyarıları',
                          desc: 'Stok 5 ve altına düşünce haber ver',
                        },
                        {
                          key: 'priceAlerts' as const,
                          label: 'Rakip fiyat uyarıları',
                          desc: 'Rakip daha ucuzsa haber ver',
                        },
                      ]
                    ).map((row) => {
                      const disabled = row.key !== 'enabled' && !prefs.notifications.enabled;
                      return (
                        <View
                          key={row.key}
                          style={[
                            styles.switchRow,
                            { borderColor: ui.border, opacity: disabled ? 0.45 : 1 },
                          ]}
                        >
                          <View style={styles.flex1}>
                            <Text style={[styles.switchLabel, { color: ui.text }]}>
                              {row.label}
                            </Text>
                            <Text style={[styles.switchDesc, { color: ui.sub }]}>
                              {row.desc}
                            </Text>
                          </View>
                          <Switch
                            value={prefs.notifications[row.key]}
                            disabled={disabled}
                            onValueChange={(value) =>
                              updateNotifications(
                                row.key === 'enabled'
                                  ? { enabled: value }
                                  : row.key === 'stockAlerts'
                                    ? { stockAlerts: value }
                                    : { priceAlerts: value },
                              )
                            }
                            trackColor={{ false: colors.borderStrong, true: colors.primary }}
                            accessibilityLabel={row.label}
                          />
                        </View>
                      );
                    })}
                  </View>
                ) : (
                  <Text style={[styles.sheetDesc, { color: ui.sub }]}>Yükleniyor…</Text>
                )
              ) : sheet === 'theme' ? (
                <View>
                  <Text style={[styles.sheetDesc, { color: ui.sub }]}>
                    Seçimin kaydedilir. Sistem, cihazının temasını takip eder.
                  </Text>
                  {(
                    [
                      { value: 'system' as ThemePreference, label: 'Sistem', desc: 'Cihaz temasını kullan' },
                      { value: 'light' as ThemePreference, label: 'Açık', desc: 'Her zaman açık tema' },
                      { value: 'dark' as ThemePreference, label: 'Koyu', desc: 'Her zaman koyu tema' },
                    ]
                  ).map((option) => {
                    const selected = prefs?.theme === option.value;
                    return (
                      <Pressable
                        key={option.value}
                        onPress={() => void chooseTheme(option.value)}
                        style={({ pressed }) => [
                          styles.optionRow,
                          { borderColor: ui.border, backgroundColor: ui.row },
                          pressed && { opacity: 0.85 },
                        ]}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                      >
                        <View style={styles.flex1}>
                          <Text style={[styles.switchLabel, { color: ui.text }]}>
                            {option.label}
                          </Text>
                          <Text style={[styles.switchDesc, { color: ui.sub }]}>
                            {option.desc}
                          </Text>
                        </View>
                        {selected ? <Check size={19} color={colors.primary} strokeWidth={2.6} /> : null}
                      </Pressable>
                    );
                  })}
                </View>
              ) : sheet === 'about' ? (
                <View>
                  <Text style={[styles.sheetDesc, { color: ui.sub }]}>
                    Marketim; ürünlerini, alış ve satış fiyatlarını tek yerden
                    yönetmeni ve diğer market fiyatlarıyla karşılaştırmanı sağlar.
                  </Text>
                  {(
                    [
                      { label: 'Uygulama', value: 'Marketim' },
                      { label: 'Sürüm', value: '1.0.0' },
                      { label: 'Kayıtlı Ürün', value: `${products.length} ürün` },
                      { label: 'Favori Ürün', value: `${favoriteIds.length} ürün` },
                      {
                        label: 'Veri Kaynağı',
                        value: isSupabaseMode
                          ? 'Aile Ortak Bulutu (Supabase)'
                          : isMockMode
                            ? 'Yerel (SQLite)'
                            : 'ASP.NET Core API',
                      },
                    ]
                  ).map((row, index) => (
                    <View
                      key={row.label}
                      style={[
                        styles.aboutRow,
                        { borderColor: ui.border },
                        index > 0 && { borderTopWidth: 1 },
                      ]}
                    >
                      <Text style={[styles.switchDesc, { color: ui.sub }]}>{row.label}</Text>
                      <Text style={[styles.switchLabel, { color: ui.text }]}>{row.value}</Text>
                    </View>
                  ))}
                </View>
              ) : sheet === 'help' ? (
                <View>
                  {faqItems.map((item, index) => {
                    const open = helpOpenIndex === index;
                    return (
                      <View
                        key={item.question}
                        style={[styles.faqItem, { borderColor: ui.border }]}
                      >
                        <Pressable
                          onPress={() => setHelpOpenIndex(open ? null : index)}
                          style={styles.faqHeader}
                          accessibilityRole="button"
                          accessibilityState={{ expanded: open }}
                        >
                          <Text style={[styles.switchLabel, styles.flex1, { color: ui.text }]}>
                            {item.question}
                          </Text>
                          <ChevronRight
                            size={17}
                            color={ui.sub}
                            strokeWidth={2.2}
                            style={{ transform: [{ rotate: open ? '90deg' : '0deg' }] }}
                          />
                        </Pressable>
                        {open ? (
                          <Text style={[styles.faqAnswer, { color: ui.sub }]}>{item.answer}</Text>
                        ) : null}
                      </View>
                    );
                  })}
                  <Pressable
                    onPress={() => void openSupportMail()}
                    style={({ pressed }) => [
                      styles.supportButton,
                      pressed && { opacity: 0.85 },
                    ]}
                    accessibilityRole="button"
                    accessibilityLabel="Destek e-postası gönder"
                  >
                    <Mail size={18} color={colors.primaryDark} strokeWidth={2.1} />
                    <Text style={styles.supportButtonText}>Bize yazın: destek@marketim.local</Text>
                  </Pressable>
                </View>
              ) : sheet === 'profile' ? (
                <View>
                  <View style={styles.profileSheetHead}>
                    <View style={styles.profileAvatar}>
                      <Text style={styles.profileAvatarText}>
                        {initialsOf(profileNameInput || prefs?.profile.displayName || marketName)}
                      </Text>
                    </View>
                    <View style={styles.flex1}>
                      <Text style={[styles.switchLabel, { color: ui.text }]}>
                        Yerel Profil
                      </Text>
                      <Text style={[styles.switchDesc, { color: ui.sub }]}>
                        Adın bu cihazda saklanır; giriş gerekmez.
                      </Text>
                    </View>
                  </View>
                  <Text style={[styles.fieldLabel, { color: ui.text }]}>Ad Soyad</Text>
                  <TextInput
                    value={profileNameInput}
                    onChangeText={setProfileNameInput}
                    placeholder="Adın"
                    placeholderTextColor={ui.sub}
                    style={[
                      styles.sheetInput,
                      { backgroundColor: ui.inputBg, color: ui.text, borderColor: ui.border },
                    ]}
                    returnKeyType="next"
                  />
                  <Text style={[styles.fieldLabel, styles.sheetFieldGap, { color: ui.text }]}>
                    Telefon (isteğe bağlı)
                  </Text>
                  <TextInput
                    value={profilePhoneInput}
                    onChangeText={setProfilePhoneInput}
                    placeholder="05xx xxx xx xx"
                    placeholderTextColor={ui.sub}
                    style={[
                      styles.sheetInput,
                      { backgroundColor: ui.inputBg, color: ui.text, borderColor: ui.border },
                    ]}
                    keyboardType="phone-pad"
                    returnKeyType="done"
                  />
                  <Pressable
                    onPress={() => void saveProfile()}
                    disabled={savingProfile}
                    style={({ pressed }) => [
                      styles.saveButton,
                      { opacity: savingProfile ? 0.7 : pressed ? 0.9 : 1 },
                    ]}
                    accessibilityRole="button"
                  >
                    <Text style={styles.saveButtonText}>
                      {savingProfile ? 'Kaydediliyor…' : 'Profili Kaydet'}
                    </Text>
                  </Pressable>
                </View>
              ) : null}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      <ConfirmModal
        visible={pendingBackup !== null}
        title="Yedek geri yüklensin mi?"
        message={
          pendingBackup
            ? `${pendingBackup.fileName}: ${pendingBackup.state.products.length} ürün, ${pendingBackup.state.history.length} fiyat kaydı ve ${pendingBackup.favoriteIds.length} favori geri yüklenecek. Tercihler de yedekteki hâline döner; mevcut verilerin üzerine yazılır.`
            : ''
        }
        confirmLabel="Geri Yükle"
        tone="primary"
        onConfirm={handleRestoreBackup}
        onCancel={() => setPendingBackup(null)}
      />

      <ConfirmModal
        visible={confirmOpen}
        title="Demo verileri sıfırlansın mı?"
        message="Tüm ürünlerin silinip örnek verinin yüklenmesini onaylıyor musun?"
        confirmLabel="Sıfırla"
        tone="danger"
        onConfirm={handleReset}
        onCancel={() => setConfirmOpen(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  flex1: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
  },
  headerTitle: { fontSize: 19, fontWeight: '800', color: colors.ink, letterSpacing: -0.2 },
  profileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.xl,
    padding: spacing.lg,
    marginBottom: spacing.lg,
  },
  profileAvatar: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.primary,
    borderWidth: 2,
    borderColor: colors.primaryTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileAvatarText: { color: colors.white, fontSize: 18, fontWeight: '800' },
  profileName: { fontSize: 17, fontWeight: '800', color: colors.ink, letterSpacing: -0.2 },
  profileSub: { fontSize: 13, color: colors.mutedDark, marginTop: 2 },
  menuCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.xl,
    paddingHorizontal: spacing.lg,
    overflow: 'hidden',
  },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md + 2,
  },
  menuRowBorder: { borderTopWidth: 1, borderTopColor: colors.border },
  menuIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuIconWrapDefault: { backgroundColor: colors.primarySoft },
  menuIconWrapDanger: { backgroundColor: colors.dangerSoft },
  menuLabel: { flex: 1, fontSize: 15, fontWeight: '600', color: colors.ink },
  menuLabelDanger: { color: colors.danger, fontWeight: '700' },
  menuValue: { fontSize: 13.5, color: colors.mutedDark, fontWeight: '600' },
  headerSpacer: { width: 40 },
  content: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xxxl },
  sectionGap: { marginTop: spacing.xxl },
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: spacing.lg,
  },
  fieldIconRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.md },
  fieldIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fieldLabel: { fontSize: 14.5, fontWeight: '700', color: colors.ink },
  cloudHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.md },
  statusPill: {
    borderRadius: radius.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: 5,
  },
  statusPillText: { fontSize: 12, fontWeight: '800' },
  cloudDesc: { fontSize: 13.5, color: colors.mutedDark, lineHeight: 19 },
  input: {
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    height: 50,
    paddingHorizontal: spacing.md,
    fontSize: 15.5,
    color: colors.ink,
  },
  saveButton: {
    backgroundColor: colors.primary,
    borderRadius: radius.pill,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: spacing.md,
  },
  saveButtonText: { color: colors.white, fontSize: 15, fontWeight: '800' },
  cloudMeta: { fontSize: 12, color: colors.mutedDark, marginTop: 2 },
  cloudHint: { fontSize: 12.5, color: colors.mutedDark, lineHeight: 18, marginBottom: spacing.sm },
  cloudActionsRow: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md },
  cloudActionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.primary,
    borderRadius: radius.md,
    paddingVertical: 10,
  },
  cloudActionText: { fontSize: 13, fontWeight: '800', color: colors.primaryDark },
  cloudDisconnectBtn: { marginTop: spacing.md, alignItems: 'center', paddingVertical: 6 },
  cloudDisconnectText: { fontSize: 12.5, fontWeight: '700', color: colors.danger },
  infoCard: { paddingVertical: spacing.sm },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.md,
  },
  infoRowBorder: { borderTopWidth: 1, borderTopColor: colors.border },
  infoLabel: { fontSize: 14, color: colors.mutedDark },
  infoValue: { fontSize: 14.5, fontWeight: '700', color: colors.ink },
  dangerTitle: { fontSize: 16, fontWeight: '800', color: colors.ink },
  dangerDesc: { fontSize: 13.5, color: colors.mutedDark, marginTop: spacing.xs, lineHeight: 19 },
  resetButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    backgroundColor: colors.dangerSoft,
    borderRadius: radius.pill,
    height: 48,
    marginTop: spacing.lg,
  },
  resetButtonText: { color: colors.danger, fontSize: 15, fontWeight: '800' },
  backupButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    backgroundColor: colors.primary,
    borderRadius: radius.pill,
    height: 48,
    marginTop: spacing.lg,
  },
  backupButtonOutline: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    backgroundColor: colors.surfaceMuted,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.pill,
    height: 48,
    marginTop: spacing.md,
  },
  backupButtonOutlineText: { color: colors.primaryDark, fontSize: 15, fontWeight: '800' },
  aboutText: { fontSize: 14, color: colors.inkSoft, lineHeight: 20 },
  aboutSecond: { marginTop: spacing.md },
  footerNote: {
    fontSize: 12,
    color: colors.muted,
    textAlign: 'center',
    marginTop: spacing.xxl,
  },
  screenDark: { backgroundColor: '#131B15' },
  headerTitleDark: { color: colors.white },
  footerNoteDark: { color: '#8FA695' },
  modalBackdrop: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end' },
  sheet: {
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xxl,
    maxHeight: '82%',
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
  sheetTitle: { fontSize: 18, fontWeight: '800' },
  sheetDesc: { fontSize: 13.5, lineHeight: 19, marginBottom: spacing.md },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
    borderTopWidth: 1,
  },
  switchLabel: { fontSize: 15, fontWeight: '700' },
  switchDesc: { fontSize: 12.5, marginTop: 2 },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderWidth: 1,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    marginBottom: spacing.sm,
  },
  aboutRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.md,
  },
  faqItem: { borderTopWidth: 1, paddingVertical: spacing.sm },
  faqHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.sm },
  faqAnswer: { fontSize: 13.5, lineHeight: 19, paddingBottom: spacing.sm },
  supportButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    backgroundColor: colors.primarySoft,
    borderRadius: radius.pill,
    height: 48,
    marginTop: spacing.lg,
  },
  supportButtonText: { color: colors.primaryDark, fontSize: 14.5, fontWeight: '800' },
  profileSheetHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginBottom: spacing.lg },
  sheetInput: {
    borderWidth: 1,
    borderRadius: radius.md,
    height: 50,
    paddingHorizontal: spacing.md,
    fontSize: 15.5,
    marginBottom: spacing.md,
  },
  sheetFieldGap: { marginTop: spacing.sm },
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
  cityChipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.md },
  cityChip: {
    paddingHorizontal: spacing.md,
    paddingVertical: 9,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceMuted,
    borderWidth: 1,
    borderColor: colors.border,
  },
  cityChipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  cityChipText: { fontSize: 13.5, fontWeight: '700' },
  coordInput: { marginTop: spacing.sm },
  coordLabelGap: { marginTop: spacing.md },
  coordHint: { fontSize: 12.5, color: colors.mutedDark, lineHeight: 18, marginTop: spacing.md },
});
