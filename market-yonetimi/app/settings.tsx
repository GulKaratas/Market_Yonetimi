import { router, useFocusEffect } from 'expo-router';
import {
  Bell,
  Check,
  ChevronRight,
  Download,
  FileUp,
  Globe,
  Info,
  LifeBuoy,
  LogIn,
  LogOut,
  Mail,
  Palette,
  RotateCcw,
  Server,
  Store,
  Upload,
  User,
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
import { isMockMode } from '../src/config/environment';
import { apiConfig } from '../src/services/api/apiConfig';
import { saveAuthSession } from '../src/services/authStorage';
import { authService, type AuthSession } from '../src/services/authService';
import {
  loadPreferences,
  savePreferences,
  type AppPreferences,
  type LanguagePreference,
  type NotificationPreferences,
  type ThemePreference,
} from '../src/services/preferencesService';
import {
  exportBackupToJson,
  pickBackupFile,
  type ValidatedBackup,
} from '../src/services/storage/backupService';
import { ApiError } from '../src/types/api';
import { useStore } from '../src/store/StoreContext';
import { colors, radius, shadowCard, spacing } from '../src/theme/theme';
import { initialsOf } from '../src/utils/text';

export default function SettingsScreen() {
  const insets = useSafeAreaInsets();
  const { marketName, setMarketName, products, favoriteIds, resetDemoData, restoreBackup } =
    useStore();
  const toast = useToast();
  const [nameInput, setNameInput] = useState(marketName);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [backupBusy, setBackupBusy] = useState<'export' | 'restore' | null>(null);
  const [pendingBackup, setPendingBackup] = useState<ValidatedBackup | null>(null);

  const [session, setSession] = useState<AuthSession | null>(null);
  const [prefs, setPrefs] = useState<AppPreferences | null>(null);
  const [sheet, setSheet] = useState<
    'notifications' | 'theme' | 'language' | 'about' | 'help' | 'profile' | null
  >(null);
  const [profileNameInput, setProfileNameInput] = useState('');
  const [profilePhoneInput, setProfilePhoneInput] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [helpOpenIndex, setHelpOpenIndex] = useState<number | null>(0);
  const colorScheme = useColorScheme();
  const isDark =
    prefs?.theme === 'dark' || (prefs?.theme === 'system' && colorScheme === 'dark');

  // Market adı dışarıdan (yükleme/sıfırlama) değişince kutuyu güncelle.
  useEffect(() => {
    setNameInput(marketName);
  }, [marketName]);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      authService
        .getSession()
        .then((value) => {
          if (alive) setSession(value);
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

  const chooseLanguage = async (language: LanguagePreference) => {
    const saved = await persistPrefs({ language });
    if (saved) {
      setSheet(null);
      toast('Dil kaydedildi');
    }
  };

  const openProfileSheet = () => {
    setProfileNameInput(prefs?.profile.displayName ?? session?.displayName ?? '');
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
      if (session) {
        const updatedSession: AuthSession = { ...session, displayName: name };
        await saveAuthSession(updatedSession);
        setSession(updatedSession);
      }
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

  const handleLogout = async () => {
    await authService.logout();
    setSession(null);
    toast('Çıkış yapıldı', 'info');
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
      if (error instanceof ApiError && error.status === 401) {
        toast('İşlem için giriş gerekli', 'warning');
        router.push('/login');
      } else {
        toast('Kaydedilemedi. Tekrar dene.', 'error');
      }
    }
  };

  const handleReset = async () => {
    try {
      await resetDemoData();
      setConfirmOpen(false);
      toast('Demo verileri sıfırlandı', 'info');
    } catch (error) {
      console.warn('Demo verileri sifirlanamadi:', error);
      setConfirmOpen(false);
      if (error instanceof ApiError && error.status === 401) {
        toast('İşlem için giriş gerekli', 'warning');
        router.push('/login');
      } else {
        toast('Sıfırlanmadı. Tekrar dene.', 'error');
      }
    }
  };

  const handleExportBackup = async () => {
    if (backupBusy) return;
    setBackupBusy('export');
    try {
      const result = await exportBackupToJson();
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
      value: 'PDF • DOCX • CSV',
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
      icon: Globe,
      label: 'Dil Seçimi',
      value: prefs?.language === 'en' ? 'English' : 'Türkçe',
      onPress: () => setSheet('language'),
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
    session
      ? {
          icon: LogOut,
          label: 'Çıkış Yap',
          danger: true,
          onPress: () => void handleLogout(),
        }
      : {
          icon: LogIn,
          label: 'Giriş Yap',
          onPress: () => router.push('/login'),
        },
  ];

  const infoRows: { label: string; value: string }[] = [
    { label: 'Para Birimi', value: 'Türk Lirası (₺)' },
    { label: 'Kayıtlı Ürün', value: `${products.length} ürün` },
    {
      label: 'Veri Kaynağı',
      value: isMockMode ? 'Yerel (SQLite)' : 'ASP.NET Core API',
    },
    {
      label: 'Fiyat Karşılaştırma',
      value: isMockMode ? 'Demo verisi' : 'API verisi',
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
        : sheet === 'language'
          ? 'Dil Seçimi'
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
        'Ayarlar veya Ürünlerim ekranındaki yükle simgesinden PDF, DOCX, CSV ya da TXT dosyanı seç. Önizlemede değişiklikleri onayla; fiyatlar ürünlere uygulanır.',
    },
    {
      question: 'Bildirimleri nasıl kontrol ederim?',
      answer:
        'Bildirim Ayarları ekranından bildirimleri tamamen kapatabilir ya da yalnızca kritik stok ve rakip fiyat uyarılarını açık tutabilirsin. Tercihlerin cihazda saklanır.',
    },
    {
      question: 'Rakip fiyatları nereden geliyor?',
      answer: isMockMode
        ? 'Şu an demo verisi kullanılıyor. Gerçek API bağlandığında fiyatlar sunucudan gelir ve bu durum Karşılaştırma ekranında belirtilir.'
        : 'Fiyatlar ASP.NET Core API üzerinden gelir. Karşılaştırma ekranında son güncelleme zamanı görünür.',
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
              {initialsOf(prefs?.profile.displayName || session?.displayName || marketName)}
            </Text>
          </View>
          <View style={styles.flex1}>
            <Text style={styles.profileName} numberOfLines={1}>
              {prefs?.profile.displayName || session?.displayName || marketName}
            </Text>
            <Text style={styles.profileSub} numberOfLines={1}>
              {session?.email ?? (prefs?.profile.phone || 'Market Yöneticisi')}
            </Text>
          </View>
          <ChevronRight size={19} color={colors.muted} strokeWidth={2.2} />
        </Pressable>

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
          <SectionHeader title="Hesap" subtitle="Yazma işlemleri giriş ister" />
          <View style={[styles.card, shadowCard]}>
            <View style={styles.cloudHeader}>
              <View style={styles.fieldIconWrap}>
                <User size={18} color={colors.primary} strokeWidth={2.1} />
              </View>
              <View style={styles.flex1}>
                <Text style={styles.fieldLabel}>
                  {session ? session.displayName ?? session.email : 'Giriş yapılmadı'}
                </Text>
                <Text style={styles.cloudDesc}>
                  {session
                    ? session.email
                    : 'Ürün eklemek, düzenlemek ve silmek için giriş yap.'}
                </Text>
              </View>
            </View>
            <Text style={styles.cloudDesc}>
              {session
                ? 'Çıkış yapmak için yukarıdaki menüden Çıkış Yap satırını kullan.'
                : 'Giriş yapmak için yukarıdaki menüden Giriş Yap satırını kullan.'}
            </Text>
          </View>
        </View>

        <View style={styles.sectionGap}>
          <SectionHeader title="Backend (ASP.NET Core)" subtitle="API bağlantı durumu" />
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
                  {isMockMode ? 'Mock Modu' : 'API Modu'}
                </Text>
              </View>
            </View>
            <Text style={styles.cloudDesc}>
              {isMockMode
                ? 'Şu an veriler cihazda saklanıyor (mock servisler). Backend hazır olduğunda .env dosyasına EXPO_PUBLIC_API_URL=http://localhost:5000/api ekleyip EXPO_PUBLIC_USE_MOCK_API=false yapman yeterli — ekranlar değişmez.'
                : `Uygulama ASP.NET Core Web API üzerinden çalışıyor: ${apiConfig.baseUrl}`}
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
            <Text style={styles.dangerTitle}>Demo verilerini sıfırla</Text>
            <Text style={styles.dangerDesc}>
              {isMockMode
                ? 'Eklediğin ürünler silinir ve örnek başlangıç verisi geri yüklenir.'
                : 'Sıfırlama yalnızca yerel (mock) modda çalışır. API modunda veriler sunucudan gelir.'}
            </Text>
            {isMockMode ? (
              <Pressable
                onPress={() => setConfirmOpen(true)}
                style={({ pressed }) => [
                  styles.resetButton,
                  { opacity: pressed ? 0.9 : 1 },
                ]}
                accessibilityRole="button"
              >
                <RotateCcw size={17} color={colors.danger} strokeWidth={2.2} />
                <Text style={styles.resetButtonText}>Demo Verilerini Sıfırla</Text>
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
              Veri katmanı productService ve marketPriceService üzerinden çalışır.
              Mobil uygulama SQL Server’a doğrudan bağlanmaz; tüm işlemler ileride
              ASP.NET Core Web API üzerinden yapılır. Rakip fiyatları API’de yoksa
              karşılaştırma demo verisine döner ve bu durum ekranda belirtilir.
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
              ) : sheet === 'language' ? (
                <View>
                  <Text style={[styles.sheetDesc, { color: ui.sub }]}>
                    Dil tercihin cihazda saklanır.
                  </Text>
                  {(
                    [
                      { value: 'tr' as LanguagePreference, label: 'Türkçe' },
                      { value: 'en' as LanguagePreference, label: 'English' },
                    ]
                  ).map((option) => {
                    const selected = prefs?.language === option.value;
                    return (
                      <Pressable
                        key={option.value}
                        onPress={() => void chooseLanguage(option.value)}
                        style={({ pressed }) => [
                          styles.optionRow,
                          { borderColor: ui.border, backgroundColor: ui.row },
                          pressed && { opacity: 0.85 },
                        ]}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                      >
                        <Text style={[styles.switchLabel, styles.flex1, { color: ui.text }]}>
                          {option.label}
                        </Text>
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
                        value: isMockMode ? 'Yerel (SQLite)' : 'ASP.NET Core API',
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
                        {initialsOf(profileNameInput || prefs?.profile.displayName || session?.displayName || marketName)}
                      </Text>
                    </View>
                    <View style={styles.flex1}>
                      <Text style={[styles.switchLabel, { color: ui.text }]}>
                        {session ? 'Hesabım' : 'Yerel Profil'}
                      </Text>
                      <Text style={[styles.switchDesc, { color: ui.sub }]}>
                        {session?.email ?? 'Giriş yapmadan adın bu cihazda saklanır.'}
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
                  {!session ? (
                    <Pressable
                      onPress={() => {
                        setSheet(null);
                        router.push('/login');
                      }}
                      hitSlop={6}
                      accessibilityRole="button"
                    >
                      <Text style={styles.loginHint}>Hesap oluşturmak için giriş yap</Text>
                    </Pressable>
                  ) : null}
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
  loginHint: { fontSize: 13.5, color: colors.primaryDark, fontWeight: '700', marginBottom: spacing.md },
});
