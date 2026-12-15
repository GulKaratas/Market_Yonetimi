import { CameraView, useCameraPermissions } from 'expo-camera';
import { router, useFocusEffect, useIsFocused, useLocalSearchParams } from 'expo-router';
import {
  AlertCircle,
  CameraOff,
  Flashlight,
  FlashlightOff,
  Keyboard,
  Plus,
  ScanBarcode,
  Search,
  X,
} from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Linking,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useToast } from '../../src/components/Toast';
import { useBarcodeScanner } from '../../src/hooks/useBarcodeScanner';
import { productService } from '../../src/services/productService';
import { useStore } from '../../src/store/StoreContext';
import { setPickedBarcode } from '../../src/store/scanHandoff';
import { colors, radius, spacing } from '../../src/theme/theme';
import { normalizeBarcode } from '../../src/utils/text';

const FRAME = 280;

export default function ScanScreen() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const isFocused = useIsFocused();
  const params = useLocalSearchParams<{ mode?: string }>();
  const pickMode = params.mode === 'pick' || params.mode === 'sale';
  const toast = useToast();
  const { findByBarcode, products, refresh } = useStore();

  const [permission, requestPermission] = useCameraPermissions();
  const [torch, setTorch] = useState(false);
  const [notFound, setNotFound] = useState<string | null>(null);
  const [manual, setManual] = useState('');
  const [manualOpen, setManualOpen] = useState(false);
  const scanLine = useRef(new Animated.Value(0)).current;

  const frameSize = Math.min(FRAME, width - 72);


  // Sekmeden ayrılırken pick parametresini temizle; yoksa normal
  // barkod sekmesi açılışı da seçim modu sanılabilir.
  useFocusEffect(
    useCallback(() => {
      return () => {
        try {
          router.setParams({ mode: undefined });
        } catch {
          // parametre temizlenemezse tarama yine de çalışır
        }
      };
    }, []),
  );

  const resolveCode = useCallback(
    async (raw: string) => {
      const code = normalizeBarcode(raw);
      if (pickMode) {
        setPickedBarcode(code);
        if (router.canGoBack()) router.back();
        else if (params.mode === 'sale') router.replace('/quick-sale');
        else router.replace({ pathname: '/product/new', params: { barcode: code } });
        return;
      }
      const found = findByBarcode(code);
      if (found) {
        router.push(`/product/${found.id}`);
        return;
      }
      // Önbellekte yoksa kaynağa sor (API modunda sunucuda kayıtlı olabilir).
      try {
        const remote = await productService.getByBarcode(code);
        if (remote) {
          await refresh();
          router.push(`/product/${remote.id}`);
          return;
        }
      } catch {
        // bulunamadı sayılır; aşağıdaki kayıtlı değil ekranı gösterilir
      }
      setNotFound(code);
    },
    [findByBarcode, pickMode, refresh, params.mode],
  );

  const { locked, handleScanned, unlock } = useBarcodeScanner(resolveCode, {
    onReset: () => setNotFound(null),
  });

  const handleManualSubmit = useCallback(() => {
    const code = normalizeBarcode(manual);
    if (code.length < 8) {
      toast('Geçerli bir barkod gir (en az 8 hane)', 'warning');
      return;
    }
    handleScanned(code);
  }, [manual, handleScanned, toast]);

  useEffect(() => {
    if (!isFocused || !permission?.granted || locked) return;
    scanLine.setValue(0);
    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(scanLine, {
          toValue: frameSize - 10,
          duration: 1400,
          useNativeDriver: true,
        }),
        Animated.timing(scanLine, {
          toValue: 0,
          duration: 1400,
          useNativeDriver: true,
        }),
      ]),
    );
    animation.start();
    return () => animation.stop();
  }, [isFocused, permission?.granted, locked, frameSize, scanLine]);
  const demoCodes = useMemo(() => {
    const first = products[0]?.barcode;
    const bread = products.find((p) => p.barcode === '20200452')?.barcode;
    const milk = products.find((p) => p.barcode === '8690525000117')?.barcode;
    return Array.from(new Set([first, bread, milk].filter((c): c is string => Boolean(c))));
  }, [products]);

  const manualEntry = (
    <View style={styles.manualCard}>
      <View style={styles.manualHeader}>
        <Keyboard size={17} color={colors.primary} strokeWidth={2.2} />
        <Text style={styles.manualTitle}>Barkodu elle gir</Text>
      </View>
      <View style={styles.manualRow}>
        <TextInput
          value={manual}
          onChangeText={(t) => setManual(t.replace(/[^\d]/g, ''))}
          placeholder="Barkod numarası"
          placeholderTextColor={colors.muted}
          style={styles.manualInput}
          keyboardType="numeric"
          returnKeyType="search"
          onSubmitEditing={handleManualSubmit}
        />
        <Pressable
          onPress={handleManualSubmit}
          style={({ pressed }) => [
            styles.manualButton,
            { opacity: pressed ? 0.9 : 1 },
          ]}
          accessibilityRole="button"
          accessibilityLabel="Barkodu sorgula"
        >
          <Search size={18} color={colors.white} strokeWidth={2.3} />
          <Text style={styles.manualButtonText}>Sorgula</Text>
        </Pressable>
      </View>
      {demoCodes.length > 0 ? (
        <View style={styles.demoRow}>
          <Text style={styles.demoLabel}>Örnek barkodlar:</Text>
          {demoCodes.map((code) => (
            <Pressable
              key={code}
              onPress={() => handleScanned(code)}
              style={styles.demoChip}
              accessibilityRole="button"
              accessibilityLabel={`${code} barkodunu dene`}
            >
              <Text style={styles.demoChipText}>{code}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );

  if (permission === null) {
    return (
      <View style={styles.centerScreen}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={styles.centerText}>Kamera hazırlanıyor…</Text>
      </View>
    );
  }

  if (!permission.granted) {
    return (
      <View style={[styles.screen, { paddingTop: insets.top + spacing.lg }]}>
        <View style={styles.deniedContent}>
          <View style={styles.deniedIconWrap}>
            <CameraOff size={34} color={colors.primary} strokeWidth={1.8} />
          </View>
          <Text style={styles.deniedTitle}>Kamera izni gerekli</Text>
          <Text style={styles.deniedDesc}>
            Barkodları kamerayla okumak için Marketim’in kameranı kullanmasına izin vermelisin.
            İstersen barkodu elle de girebilirsin.
          </Text>
          {permission.canAskAgain ? (
            <Pressable
              onPress={requestPermission}
              style={({ pressed }) => [
                styles.primaryButton,
                { opacity: pressed ? 0.9 : 1 },
              ]}
              accessibilityRole="button"
            >
              <Text style={styles.primaryButtonText}>Kamera İznine İzin Ver</Text>
            </Pressable>
          ) : (
            <Pressable
              onPress={() => Linking.openSettings()}
              style={({ pressed }) => [
                styles.primaryButton,
                { opacity: pressed ? 0.9 : 1 },
              ]}
              accessibilityRole="button"
            >
              <Text style={styles.primaryButtonText}>Ayarlardan İzini Aç</Text>
            </Pressable>
          )}
          <View style={styles.deniedManual}>{manualEntry}</View>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      {isFocused ? (
        <CameraView
          style={StyleSheet.absoluteFill}
          facing="back"
          enableTorch={torch}
          barcodeScannerSettings={{
            barcodeTypes: ['ean13', 'ean8', 'upc_a', 'upc_e', 'code128', 'code39'],
          }}
          onBarcodeScanned={locked ? undefined : ({ data }) => handleScanned(data)}
        />
      ) : (
        <View style={StyleSheet.absoluteFill} />
      )}

      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <View style={styles.dimTop} />
        <View style={styles.dimBottom} />
      </View>

      <View
        style={[styles.topBar, { paddingTop: insets.top + spacing.sm }]}
        pointerEvents="box-none"
      >
        <Pressable
          onPress={() => setTorch((v) => !v)}
          style={({ pressed }) => [
            styles.topIconButton,
            { opacity: pressed ? 0.85 : 1 },
          ]}
          accessibilityRole="button"
          accessibilityLabel={torch ? 'Feneri kapat' : 'Feneri aç'}
        >
          {torch ? (
            <FlashlightOff size={19} color={colors.white} strokeWidth={2.1} />
          ) : (
            <Flashlight size={19} color={colors.white} strokeWidth={2.1} />
          )}
        </Pressable>
        <Pressable
          onPress={() =>
            router.canGoBack() ? router.back() : router.replace('/(tabs)')
          }
          style={({ pressed }) => [
            styles.topIconButton,
            { opacity: pressed ? 0.85 : 1 },
          ]}
          accessibilityRole="button"
          accessibilityLabel="Kapat"
        >
          <X size={20} color={colors.white} strokeWidth={2.3} />
        </Pressable>
      </View>

      {pickMode ? (
        <View style={[styles.pickBanner, { top: insets.top + 64 }]}>
          <Text style={styles.pickBannerText}>Form için barkod seçiliyor</Text>
          <Pressable
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)/products'))}
            hitSlop={8}
            accessibilityLabel="Vazgeç"
          >
            <X size={16} color={colors.white} strokeWidth={2.4} />
          </Pressable>
        </View>
      ) : null}

      <View style={styles.frameCenter} pointerEvents="none">
        <View style={[styles.frame, { width: frameSize, height: frameSize }]}>
          <View style={[styles.corner, styles.cornerTl]} />
          <View style={[styles.corner, styles.cornerTr]} />
          <View style={[styles.corner, styles.cornerBl]} />
          <View style={[styles.corner, styles.cornerBr]} />
          {!locked ? (
            <Animated.View
              style={[
                styles.scanLine,
                { transform: [{ translateY: scanLine }] },
              ]}
            />
          ) : null}
        </View>
        <View style={styles.infoCapsule}>
          <ScanBarcode size={18} color={colors.white} strokeWidth={2.1} />
          <Text style={styles.infoCapsuleText}>
            Ürünün barkodunu kamera ile okutun
          </Text>
        </View>
        <Pressable
          pointerEvents="auto"
          onPress={() => setManualOpen((v) => !v)}
          style={({ pressed }) => [
            styles.manualToggleButton,
            { opacity: pressed ? 0.9 : 1 },
          ]}
          accessibilityRole="button"
          accessibilityLabel="Manuel giriş yap"
        >
          <Text style={styles.manualToggleText}>Manuel Giriş Yap</Text>
        </Pressable>
      </View>

      {manualOpen ? (
        <View
          style={[
            styles.bottomPanel,
            { bottom: insets.bottom + 96 },
          ]}
        >
          {manualEntry}
        </View>
      ) : null}

      <Modal
        visible={notFound !== null}
        transparent
        animationType="fade"
        onRequestClose={unlock}
      >
        <Pressable style={styles.modalBackdrop} onPress={unlock}>
          <Pressable style={styles.sheet} onPress={(e) => e.stopPropagation()}>
            <View style={styles.sheetHandle} />
            <View style={styles.notFoundIconWrap}>
              <AlertCircle size={26} color={colors.warning} strokeWidth={2} />
            </View>
            <Text style={styles.sheetTitle}>Ürün kayıtlı değil</Text>
            <Text style={styles.sheetDesc}>
              <Text style={styles.sheetCode}>{notFound}</Text> barkodlu ürün envanterinde
              bulunmuyor. İstersen şimdi yeni ürün olarak ekle.
            </Text>
            <Pressable
              onPress={() => {
                const code = notFound ?? '';
                unlock();
                router.push({ pathname: '/product/new', params: { barcode: code } });
              }}
              style={({ pressed }) => [
                styles.sheetPrimary,
                { opacity: pressed ? 0.9 : 1 },
              ]}
              accessibilityRole="button"
            >
              <Plus size={18} color={colors.white} strokeWidth={2.5} />
              <Text style={styles.sheetPrimaryText}>Yeni Ürün Ekle</Text>
            </Pressable>
            <Pressable
              onPress={unlock}
              style={styles.sheetSecondary}
              accessibilityRole="button"
            >
              <ScanBarcode size={17} color={colors.primary} strokeWidth={2.2} />
              <Text style={styles.sheetSecondaryText}>Tekrar Tara</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  centerScreen: {
    flex: 1,
    backgroundColor: colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
  },
  centerText: { fontSize: 15, color: colors.mutedDark, fontWeight: '600' },
  deniedContent: {
    flex: 1,
    paddingHorizontal: spacing.xl,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deniedIconWrap: {
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.lg,
  },
  deniedTitle: { fontSize: 21, fontWeight: '800', color: colors.ink, textAlign: 'center' },
  deniedDesc: {
    fontSize: 14.5,
    color: colors.mutedDark,
    textAlign: 'center',
    marginTop: spacing.sm,
    lineHeight: 21,
  },
  primaryButton: {
    marginTop: spacing.xl,
    backgroundColor: colors.primary,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.xl,
    paddingVertical: 14,
  },
  primaryButtonText: { color: colors.white, fontSize: 15.5, fontWeight: '800' },
  deniedManual: { alignSelf: 'stretch', marginTop: spacing.xxl },
  dimTop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: '30%',
    backgroundColor: 'rgba(10, 20, 15, 0.35)',
  },
  dimBottom: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: '34%',
    backgroundColor: 'rgba(10, 20, 15, 0.35)',
  },
  topBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
  },
  topTitle: { color: colors.white, fontSize: 17, fontWeight: '800', letterSpacing: 0.2 },
  topIconButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: 'rgba(10, 20, 15, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  infoCapsule: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: 'rgba(10, 20, 15, 0.55)',
    borderRadius: radius.pill,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    marginTop: spacing.xl,
  },
  infoCapsuleText: { color: colors.white, fontSize: 14, fontWeight: '600' },
  manualToggleButton: {
    backgroundColor: colors.white,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.xxl,
    paddingVertical: spacing.md + 2,
    marginTop: spacing.lg,
  },
  manualToggleText: { color: colors.ink, fontSize: 15, fontWeight: '800' },
  pickBanner: {
    position: 'absolute',
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.overlay,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
  },
  pickBannerText: { color: colors.white, fontSize: 13, fontWeight: '700' },
  frameCenter: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  frame: { position: 'relative' },
  corner: {
    position: 'absolute',
    width: 46,
    height: 46,
    borderColor: colors.scanGreen,
  },
  cornerTl: { top: 0, left: 0, borderTopWidth: 4.5, borderLeftWidth: 4.5, borderTopLeftRadius: 18 },
  cornerTr: { top: 0, right: 0, borderTopWidth: 4.5, borderRightWidth: 4.5, borderTopRightRadius: 18 },
  cornerBl: { bottom: 0, left: 0, borderBottomWidth: 4.5, borderLeftWidth: 4.5, borderBottomLeftRadius: 18 },
  cornerBr: { bottom: 0, right: 0, borderBottomWidth: 4.5, borderRightWidth: 4.5, borderBottomRightRadius: 18 },
  scanLine: {
    position: 'absolute',
    left: 14,
    right: 14,
    top: 5,
    height: 2.5,
    borderRadius: 2,
    backgroundColor: '#2EE6A8',
  },
  frameHint: {
    color: colors.white,
    fontSize: 15.5,
    fontWeight: '700',
    marginTop: spacing.lg,
    textShadowColor: 'rgba(0,0,0,0.45)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 6,
  },
  formatChips: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md },
  formatChip: {
    backgroundColor: 'rgba(255,255,255,0.18)',
    borderRadius: radius.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: 5,
  },
  formatChipText: { color: colors.white, fontSize: 11.5, fontWeight: '700' },
  bottomPanel: {
    position: 'absolute',
    left: spacing.lg,
    right: spacing.lg,
  },
  manualCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    padding: spacing.lg,
  },
  manualHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.md },
  manualTitle: { fontSize: 15, fontWeight: '800', color: colors.ink },
  manualRow: { flexDirection: 'row', gap: spacing.sm },
  manualInput: {
    flex: 1,
    height: 48,
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    fontSize: 15.5,
    color: colors.ink,
  },
  manualButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    height: 48,
  },
  manualButtonText: { color: colors.white, fontSize: 14.5, fontWeight: '800' },
  demoRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm, marginTop: spacing.md },
  demoLabel: { fontSize: 12.5, color: colors.mutedDark, fontWeight: '600' },
  demoChip: {
    backgroundColor: colors.primarySoft,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
  },
  demoChipText: { fontSize: 12.5, fontWeight: '700', color: colors.primaryDark },
  modalBackdrop: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xxl,
    alignItems: 'center',
  },
  sheetHandle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.borderStrong,
    marginBottom: spacing.lg,
  },
  notFoundIconWrap: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: colors.warningSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
  },
  sheetTitle: { fontSize: 19, fontWeight: '800', color: colors.ink, textAlign: 'center' },
  sheetDesc: {
    fontSize: 14.5,
    color: colors.mutedDark,
    textAlign: 'center',
    marginTop: spacing.sm,
    lineHeight: 21,
  },
  sheetCode: { fontWeight: '800', color: colors.ink },
  sheetPrimary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.primary,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.xl,
    paddingVertical: 14,
    marginTop: spacing.xl,
  },
  sheetPrimaryText: { color: colors.white, fontSize: 15.5, fontWeight: '800' },
  sheetSecondary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.md,
    paddingVertical: 8,
  },
  sheetSecondaryText: { color: colors.primary, fontSize: 15, fontWeight: '800' },
});