import * as DocumentPicker from 'expo-document-picker';
import { useFocusEffect } from 'expo-router';
import { router } from 'expo-router';
import {
  Camera,
  Check,
  ImagePlus,
  ScanBarcode,
  Trash2,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CATEGORIES, UNITS } from '../constants';
import { categoryService } from '../services/categoryService';
import { PRESET_IMAGES } from '../services/mock/products';
import { barcodeExists } from '../services/productService';
import { useStore } from '../store/StoreContext';
import { consumePickedBarcode } from '../store/scanHandoff';
import { colors, radius, spacing } from '../theme/theme';
import type { Product } from '../types';
import { ApiError } from '../types/api';
import { calcProfit, formatPercent, formatTL, parsePriceInput, toInputString } from '../utils/money';
import { normalizeBarcode } from '../utils/text';
import { BackButton, CircleIconButton } from './primitives';
import { ProductImage } from './ProductImage';
import { useToast } from './Toast';

interface ProductFormProps {
  mode: 'create' | 'edit';
  product?: Product;
  initialBarcode?: string;
}

type FieldErrors = Partial<Record<string, string>>;

function FieldLabel({ children, optional }: { children: string; optional?: boolean }) {
  return (
    <Text style={styles.fieldLabel}>
      {children}
      {optional ? <Text style={styles.fieldOptional}> (isteğe bağlı)</Text> : null}
    </Text>
  );
}

function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return <Text style={styles.fieldError}>{message}</Text>;
}

export function ProductForm({ mode, product, initialBarcode }: ProductFormProps) {
  const insets = useSafeAreaInsets();
  const { products, addProduct, updateProduct } = useStore();
  const toast = useToast();

  const [name, setName] = useState(product?.name ?? '');
  const [barcode, setBarcode] = useState(product?.barcode ?? initialBarcode ?? '');
  const [brand, setBrand] = useState(product?.brand ?? '');
  const [category, setCategory] = useState(product?.category ?? 'Diğer');
  const [unit, setUnit] = useState(product?.unit ?? 'Adet');
  const [purchaseStr, setPurchaseStr] = useState(
    product ? toInputString(product.purchasePrice) : '',
  );
  const [saleStr, setSaleStr] = useState(product ? toInputString(product.salePrice) : '');
  const [stockStr, setStockStr] = useState(
    product ? toInputString(product.stockQuantity) : '',
  );
  const [imageUrl, setImageUrl] = useState(product?.imageUrl ?? '');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [saving, setSaving] = useState(false);
  const [photoOpen, setPhotoOpen] = useState(false);
  const [pickingPhoto, setPickingPhoto] = useState(false);
  const [categories, setCategories] = useState<string[]>([...CATEGORIES]);

  // Kategori listesini servis katmanından al (API modunda sunucu listesi).
  useEffect(() => {
    let alive = true;
    categoryService
      .getAll()
      .then((list) => {
        if (!alive || list.length === 0) return;
        const names = list.map((c) => c.name).filter(Boolean);
        const merged = Array.from(new Set([...CATEGORIES, ...names]));
        setCategories(merged);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  useFocusEffect(
    useCallback(() => {
      const picked = consumePickedBarcode();
      if (picked) {
        setBarcode(picked);
        setErrors((prev) => ({ ...prev, barcode: undefined }));
      }
    }, []),
  );

  const purchaseValue = parsePriceInput(purchaseStr);
  const saleValue = parsePriceInput(saleStr);
  const profitPreview = useMemo(() => {
    if (!Number.isFinite(purchaseValue) || !Number.isFinite(saleValue)) return null;
    return calcProfit(purchaseValue, saleValue);
  }, [purchaseValue, saleValue]);

  const categoryChips = useMemo(() => {
    const base = categories.includes(category) ? categories : [...categories, category];
    return base.filter((c) => c.trim().length > 0);
  }, [categories, category]);

  const brandSuggestions = useMemo(() => {
    const brands = Array.from(new Set(products.map((p) => p.brand).filter(Boolean)));
    return brands.slice(0, 6);
  }, [products]);

  const validate = useCallback((): boolean => {
    const next: FieldErrors = {};
    if (name.trim().length < 3) next.name = 'Ürün adı en az 3 karakter olmalı.';
    const code = normalizeBarcode(barcode);
    if (!code) next.barcode = 'Barkod zorunludur. Elle yazabilir veya kamerayla okutabilirsin.';
    else if (!/^\d+$/.test(code)) next.barcode = 'Barkod yalnızca rakamlardan oluşmalı.';
    else if (code.length < 8 || code.length > 14)
      next.barcode = 'Barkod 8 ile 14 hane arasında olmalı (EAN-8, UPC, EAN-13).';
    else if (barcodeExists(products, code, mode === 'edit' ? product?.id : undefined))
      next.barcode = 'Bu barkodla kayıtlı bir ürün zaten var.';
    if (!Number.isFinite(purchaseValue) || purchaseValue < 0)
      next.purchasePrice = 'Geçerli bir alış fiyatı gir.';
    if (!Number.isFinite(saleValue) || saleValue <= 0)
      next.salePrice = 'Satış fiyatı 0’dan büyük olmalı.';
    const stock = stockStr.trim() === '' ? 0 : parsePriceInput(stockStr);
    if (!Number.isFinite(stock) || stock < 0) next.stock = 'Stok 0 veya daha büyük olmalı.';
    const trimmedImage = imageUrl.trim();
    const isHttpImage = /^https?:\/\/.+\..+/.test(trimmedImage);
    const isLocalImage =
      /^(file|content|ph):\/\//.test(trimmedImage) || trimmedImage.startsWith('blob:');
    if (trimmedImage && !isHttpImage && !isLocalImage) {
      next.imageUrl = 'Geçerli bir görsel bağlantısı gir veya galeriden bir fotoğraf seç.';
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  }, [name, barcode, purchaseValue, saleValue, stockStr, imageUrl, products, mode, product]);

  const handleSave = async () => {
    if (saving) return;
    if (!validate()) {
      toast('Lütfen işaretli alanları kontrol et', 'warning');
      return;
    }
    setSaving(true);
    try {
    const input = {
      name: name.trim(),
      barcode: normalizeBarcode(barcode),
      brand: brand.trim(),
      category: category.trim() || 'Diğer',
      unit,
      purchasePrice: purchaseValue,
      salePrice: saleValue,
      stockQuantity: stockStr.trim() === '' ? 0 : parsePriceInput(stockStr),
      imageUrl: imageUrl.trim() ? imageUrl.trim() : undefined,
    };
    if (mode === 'create' || !product) {
      const id = await addProduct(input);
      toast('Ürün başarıyla eklendi');
      router.replace(`/product/${id}`);
    } else {
      await updateProduct(product.id, input);
      toast('Ürün güncellendi');
      if (router.canGoBack()) router.back();
      else router.replace(`/product/${product.id}`);
    }
    } catch (error) {
      console.warn('Ürün kaydedilemedi:', error);
      if (error instanceof ApiError && error.status === 401) {
        toast('İşlem için giriş gerekli', 'warning');
        router.push('/login');
      } else if (error instanceof Error && error.message) {
        toast(error.message, 'error');
      } else {
        toast('Kaydedilemedi. Tekrar dene.', 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  const goScan = () => {
    router.push({ pathname: '/(tabs)/scan', params: { mode: 'pick' } });
  };

  const applyImageUrl = (url: string) => {
    setImageUrl(url);
    setErrors((prev) => ({ ...prev, imageUrl: undefined }));
    setPhotoOpen(false);
  };

  const pickFromGallery = async () => {
    if (pickingPhoto) return;
    setPickingPhoto(true);
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ['image/*'],
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (result.canceled) return;
      const asset = result.assets[0];
      if (!asset) return;
      applyImageUrl(asset.uri);
    } catch (error) {
      console.warn('Görsel seçilemedi:', error);
      toast('Görsel seçilemedi. Tekrar dene.', 'error');
    } finally {
      setPickingPhoto(false);
    }
  };

  const clearImage = () => {
    setImageUrl('');
    setErrors((prev) => ({ ...prev, imageUrl: undefined }));
    setPhotoOpen(false);
  };

  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <View style={[styles.header, { paddingTop: insets.top + spacing.sm }]}>
        <BackButton
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)/products'))}
        />
        <Text style={styles.headerTitleCenter}>
          {mode === 'create' ? 'Yeni Ürün Ekle' : 'Ürünü Düzenle'}
        </Text>
        <CircleIconButton
          icon={Camera}
          onPress={goScan}
          backgroundColor={colors.surface}
          accessibilityLabel="Barkod okut"
        />
      </View>

      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: 130 }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Pressable
          onPress={() => setPhotoOpen(true)}
          style={({ pressed }) => [
            styles.photoBox,
            { opacity: pressed ? 0.9 : 1 },
          ]}
          accessibilityRole="button"
          accessibilityLabel="Ürün fotoğrafı ekle veya çekin"
        >
          {imageUrl.trim() ? (
            <ProductImage
              uri={imageUrl}
              height={118}
              borderRadius={radius.md}
              iconSize={26}
              style={styles.photoImage}
            />
          ) : (
            <>
              <View style={styles.photoIconWrap}>
                <Camera size={26} color={colors.primaryDark} strokeWidth={2} />
              </View>
              <Text style={styles.photoTitle}>Ürün Fotoğrafı Ekle</Text>
              <Text style={styles.photoSub}>Galeriden seç veya hazır görsel kullan</Text>
            </>
          )}
        </Pressable>
        {imageUrl.trim() ? (
          <Text style={styles.photoHint}>Dokunarak görseli değiştir</Text>
        ) : null}

        <View style={styles.section}>
          <FieldLabel>Ürün Adı *</FieldLabel>
          <TextInput
            value={name}
            onChangeText={(t) => {
              setName(t);
              setErrors((p) => ({ ...p, name: undefined }));
            }}
            placeholder="Örn. Coca-Cola 1 L"
            placeholderTextColor={colors.muted}
            style={[styles.input, errors.name ? styles.inputError : null]}
            returnKeyType="next"
          />
          <FieldError message={errors.name} />
        </View>

        <View style={styles.section}>
          <FieldLabel>Barkod *</FieldLabel>
          <View style={styles.barcodeRow}>
            <TextInput
              value={barcode}
              onChangeText={(t) => {
                setBarcode(t.replace(/[^\d]/g, ''));
                setErrors((p) => ({ ...p, barcode: undefined }));
              }}
              placeholder="869… veya EAN-13"
              placeholderTextColor={colors.muted}
              style={[styles.input, styles.flex1, errors.barcode ? styles.inputError : null]}
              keyboardType="numeric"
              returnKeyType="next"
            />
            <Pressable
              onPress={goScan}
              style={({ pressed }) => [
                styles.scanButton,
                { opacity: pressed ? 0.88 : 1, transform: [{ scale: pressed ? 0.97 : 1 }] },
              ]}
              accessibilityRole="button"
              accessibilityLabel="Barkodu kamerayla okut"
            >
              <ScanBarcode size={21} color={colors.primaryDark} strokeWidth={2.2} />
            </Pressable>
          </View>
          <FieldError message={errors.barcode} />
          <Text style={styles.hint}>EAN-13, EAN-8 ve UPC formatları desteklenir.</Text>
        </View>

        <View style={styles.twoColRow}>
          <View style={[styles.section, styles.flex1]}>
            <FieldLabel>Marka</FieldLabel>
            <TextInput
              value={brand}
              onChangeText={setBrand}
              placeholder="Örn. Pınar"
              placeholderTextColor={colors.muted}
              style={styles.input}
              returnKeyType="next"
            />
          </View>
          <View style={[styles.section, styles.flex1]}>
            <FieldLabel>Kategori</FieldLabel>
            <TextInput
              value={category}
              onChangeText={setCategory}
              placeholder="Kategori seç veya yaz"
              placeholderTextColor={colors.muted}
              style={styles.input}
              returnKeyType="next"
            />
          </View>
        </View>

        {brandSuggestions.length > 0 ? (
          <View style={styles.suggestionsRow}>
            {brandSuggestions.map((item) => (
              <Pressable
                key={item}
                onPress={() => setBrand(item)}
                style={styles.suggestionChip}
                accessibilityRole="button"
              >
                <Text style={styles.suggestionText}>{item}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}

        <View style={styles.fieldLabelRow}>
          <FieldLabel>Kategori Seç</FieldLabel>
        </View>
        <View style={styles.chipsWrap}>
          {categoryChips.map((cat) => (
            <Pressable
              key={cat}
              onPress={() => setCategory(cat)}
              style={[
                styles.selectChip,
                category === cat && styles.selectChipActive,
              ]}
              accessibilityRole="button"
              accessibilityState={{ selected: category === cat }}
            >
              <Text
                style={[
                  styles.selectChipText,
                  { color: category === cat ? colors.white : colors.inkSoft },
                ]}
              >
                {cat}
              </Text>
            </Pressable>
          ))}
        </View>

        <View style={styles.fieldLabelRow}>
          <FieldLabel>Birim</FieldLabel>
        </View>
        <View style={styles.chipsWrap}>
          {UNITS.map((item) => (
            <Pressable
              key={item}
              onPress={() => setUnit(item)}
              style={[styles.selectChip, unit === item && styles.selectChipActive]}
              accessibilityRole="button"
              accessibilityState={{ selected: unit === item }}
            >
              <Text
                style={[
                  styles.selectChipText,
                  { color: unit === item ? colors.white : colors.inkSoft },
                ]}
              >
                {item}
              </Text>
            </Pressable>
          ))}
        </View>

        <View style={styles.twoColRow}>
          <View style={[styles.section, styles.flex1]}>
            <FieldLabel>Alış Fiyatı (₺)</FieldLabel>
            <TextInput
              value={purchaseStr}
              onChangeText={(t) => {
                setPurchaseStr(t);
                setErrors((p) => ({ ...p, purchasePrice: undefined }));
              }}
              placeholder="0,00"
              placeholderTextColor={colors.muted}
              style={[styles.input, errors.purchasePrice ? styles.inputError : null]}
              keyboardType="decimal-pad"
              returnKeyType="next"
            />
            <FieldError message={errors.purchasePrice} />
          </View>
          <View style={[styles.section, styles.flex1]}>
            <FieldLabel>Satış Fiyatı (₺)</FieldLabel>
            <TextInput
              value={saleStr}
              onChangeText={(t) => {
                setSaleStr(t);
                setErrors((p) => ({ ...p, salePrice: undefined }));
              }}
              placeholder="0,00"
              placeholderTextColor={colors.muted}
              style={[styles.input, errors.salePrice ? styles.inputError : null]}
              keyboardType="decimal-pad"
              returnKeyType="next"
            />
            <FieldError message={errors.salePrice} />
          </View>
        </View>

        {profitPreview ? (
          <View
            style={[
              styles.profitPreview,
              {
                backgroundColor:
                  profitPreview.amount < 0 ? colors.dangerSoft : colors.primarySoft,
              },
            ]}
          >
            {profitPreview.amount < 0 ? (
              <TrendingDown size={18} color={colors.danger} strokeWidth={2.2} />
            ) : (
              <TrendingUp size={18} color={colors.success} strokeWidth={2.2} />
            )}
            <Text style={styles.profitPreviewText}>
              Kâr: {formatTL(profitPreview.amount)} • {formatPercent(profitPreview.ratePercent)}
              {profitPreview.amount < 0 ? ' — satış alıştan düşük, dikkat.' : ''}
            </Text>
          </View>
        ) : null}

        <View style={styles.twoColRow}>
          <View style={[styles.section, styles.flex1]}>
            <FieldLabel optional>Stok Miktarı</FieldLabel>
            <TextInput
              value={stockStr}
              onChangeText={(t) => {
                setStockStr(t);
                setErrors((p) => ({ ...p, stock: undefined }));
              }}
              placeholder="0"
              placeholderTextColor={colors.muted}
              style={[styles.input, errors.stock ? styles.inputError : null]}
              keyboardType="decimal-pad"
            />
            <FieldError message={errors.stock} />
          </View>
          <View style={[styles.section, styles.flex1]} />
        </View>

        <View style={styles.section}>
          <FieldLabel optional>Ürün Görseli</FieldLabel>
          <View style={styles.imageRow}>
            <ProductImage uri={imageUrl || undefined} width={68} height={68} borderRadius={radius.md} iconSize={24} />
            <TextInput
              value={imageUrl}
              onChangeText={(t) => {
                setImageUrl(t);
                setErrors((p) => ({ ...p, imageUrl: undefined }));
              }}
              placeholder="Görsel bağlantısı yapıştır…"
              placeholderTextColor={colors.muted}
              style={[styles.input, styles.flex1, errors.imageUrl ? styles.inputError : null]}
              autoCapitalize="none"
              autoCorrect={false}
            />
          </View>
          <FieldError message={errors.imageUrl} />
          <Text style={styles.hint}>Hazır görsellerden birini de seçebilirsin:</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.presetRow}>
            {PRESET_IMAGES.map((preset) => {
              const selected = imageUrl === preset.url;
              return (
                <Pressable
                  key={preset.url}
                  onPress={() => setImageUrl(preset.url)}
                  style={[
                    styles.presetItem,
                    selected && styles.presetItemSelected,
                  ]}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  accessibilityLabel={preset.label}
                >
                  <ProductImage uri={preset.url} width={62} height={52} borderRadius={radius.sm} iconSize={18} />
                  <Text style={styles.presetLabel} numberOfLines={1}>
                    {preset.label}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      </ScrollView>

      <Modal
        visible={photoOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setPhotoOpen(false)}
      >
        <Pressable style={styles.modalBackdrop} onPress={() => setPhotoOpen(false)}>
          <Pressable style={styles.sheet} onPress={(e) => e.stopPropagation()}>
            <View style={styles.sheetHandle} />
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>Ürün Fotoğrafı</Text>
              <Pressable onPress={() => setPhotoOpen(false)} hitSlop={8} accessibilityLabel="Kapat">
                <X size={20} color={colors.mutedDark} strokeWidth={2.2} />
              </Pressable>
            </View>
            <ScrollView showsVerticalScrollIndicator={false}>
              <Pressable
                onPress={() => void pickFromGallery()}
                disabled={pickingPhoto}
                style={({ pressed }) => [
                  styles.galleryButton,
                  { opacity: pickingPhoto ? 0.7 : pressed ? 0.88 : 1 },
                ]}
                accessibilityRole="button"
                accessibilityLabel="Galeriden fotoğraf seç"
              >
                {pickingPhoto ? (
                  <ActivityIndicator color={colors.primaryDark} />
                ) : (
                  <ImagePlus size={20} color={colors.primaryDark} strokeWidth={2.1} />
                )}
                <Text style={styles.galleryButtonText}>
                  {pickingPhoto ? 'Seçiliyor…' : 'Galeriden Fotoğraf Seç'}
                </Text>
              </Pressable>

              <Text style={styles.sheetSection}>Hazır Görseller</Text>
              <View style={styles.presetGrid}>
                {PRESET_IMAGES.map((preset) => {
                  const selected = imageUrl.trim() === preset.url;
                  return (
                    <Pressable
                      key={preset.url}
                      onPress={() => applyImageUrl(preset.url)}
                      style={[
                        styles.presetGridItem,
                        selected && styles.presetItemSelected,
                      ]}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      accessibilityLabel={preset.label}
                    >
                      <ProductImage
                        uri={preset.url}
                        width={76}
                        height={60}
                        borderRadius={radius.sm}
                        iconSize={18}
                      />
                      <Text style={styles.presetLabel} numberOfLines={1}>
                        {preset.label}
                      </Text>
                      {selected ? (
                        <View style={styles.presetCheck}>
                          <Check size={13} color={colors.white} strokeWidth={3} />
                        </View>
                      ) : null}
                    </Pressable>
                  );
                })}
              </View>

              {imageUrl.trim() ? (
                <Pressable
                  onPress={clearImage}
                  style={({ pressed }) => [
                    styles.removePhotoButton,
                    { opacity: pressed ? 0.88 : 1 },
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel="Görseli kaldır"
                >
                  <Trash2 size={17} color={colors.danger} strokeWidth={2.1} />
                  <Text style={styles.removePhotoText}>Görseli Kaldır</Text>
                </Pressable>
              ) : null}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.md }]}>
        <Pressable
          onPress={handleSave}
          disabled={saving}
          style={({ pressed }) => [
            styles.saveButton,
            {
              opacity: saving ? 0.75 : pressed ? 0.9 : 1,
              transform: [{ scale: pressed ? 0.985 : 1 }],
            },
          ]}
          accessibilityRole="button"
        >
          {saving ? (
            <ActivityIndicator color={colors.white} />
          ) : (
            <>
              <Check size={19} color={colors.white} strokeWidth={2.8} />
              <Text style={styles.saveButtonText}>
                {mode === 'create' ? 'Kaydet' : 'Değişiklikleri Kaydet'}
              </Text>
            </>
          )}
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  flex1: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
  },
  headerTitle: { fontSize: 21, fontWeight: '800', color: colors.ink, letterSpacing: -0.3 },
  headerTitleCenter: {
    flex: 1,
    fontSize: 19,
    fontWeight: '800',
    color: colors.ink,
    letterSpacing: -0.3,
    textAlign: 'center',
  },
  headerSub: { fontSize: 13, color: colors.mutedDark, marginTop: 2 },
  photoBox: {
    backgroundColor: colors.surfaceMuted,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    paddingVertical: spacing.xxl,
    paddingHorizontal: spacing.lg,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
  },
  photoImage: { alignSelf: 'stretch' },
  photoIconWrap: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
  },
  photoTitle: { fontSize: 16, fontWeight: '800', color: colors.ink },
  photoSub: { fontSize: 13.5, color: colors.mutedDark, marginTop: 3 },
  photoHint: {
    fontSize: 12,
    color: colors.muted,
    textAlign: 'center',
    marginBottom: spacing.md,
  },
  content: { paddingHorizontal: spacing.lg },
  section: { marginBottom: spacing.lg },
  fieldLabelRow: { marginBottom: spacing.sm },
  fieldLabel: { fontSize: 13.5, fontWeight: '700', color: colors.inkSoft, marginBottom: spacing.sm },
  fieldOptional: { color: colors.muted, fontWeight: '500' },
  fieldError: { fontSize: 12.5, color: colors.danger, marginTop: 6, fontWeight: '600' },
  hint: { fontSize: 12, color: colors.muted, marginTop: 6 },
  input: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    height: 52,
    fontSize: 15.5,
    color: colors.ink,
  },
  inputError: { borderColor: colors.danger },
  barcodeRow: { flexDirection: 'row', gap: spacing.sm, alignItems: 'center' },
  scanButton: {
    width: 52,
    height: 52,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.primaryTint,
    borderRadius: radius.md,
  },
  scanButtonText: { color: colors.white, fontSize: 14.5, fontWeight: '800' },
  twoColRow: { flexDirection: 'row', gap: spacing.md },
  suggestionsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.lg },
  suggestionChip: {
    backgroundColor: colors.surfaceMuted,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
  },
  suggestionText: { fontSize: 12.5, fontWeight: '600', color: colors.mutedDark },
  chipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.lg },
  selectChip: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
  },
  selectChipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  selectChipText: { fontSize: 13.5, fontWeight: '600' },
  profitPreview: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderRadius: radius.lg,
    padding: spacing.md,
    marginBottom: spacing.lg,
  },
  profitPreviewText: { flex: 1, fontSize: 14, fontWeight: '700', color: colors.ink },
  imageRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  presetRow: { gap: spacing.sm, paddingTop: spacing.sm },
  presetItem: {
    alignItems: 'center',
    gap: 4,
    borderWidth: 2,
    borderColor: 'transparent',
    borderRadius: radius.md,
    padding: 3,
  },
  presetItemSelected: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  presetLabel: { fontSize: 11, fontWeight: '600', color: colors.mutedDark, maxWidth: 68 },
  footer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
  },
  saveButton: {
    backgroundColor: colors.primary,
    borderRadius: radius.lg,
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  saveButtonText: { color: colors.white, fontSize: 16, fontWeight: '800' },
  modalBackdrop: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: colors.surface,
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
  sheetTitle: { fontSize: 18, fontWeight: '800', color: colors.ink },
  galleryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.primaryTint,
    borderRadius: radius.lg,
    height: 52,
    marginTop: spacing.sm,
  },
  galleryButtonText: { color: colors.primaryDark, fontSize: 15, fontWeight: '800' },
  sheetSection: { fontSize: 14.5, fontWeight: '800', color: colors.ink, marginTop: spacing.lg, marginBottom: spacing.md },
  presetGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  presetGridItem: {
    alignItems: 'center',
    gap: 4,
    borderWidth: 2,
    borderColor: 'transparent',
    borderRadius: radius.md,
    padding: 3,
    position: 'relative',
  },
  presetCheck: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  removePhotoButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    backgroundColor: colors.dangerSoft,
    borderRadius: radius.pill,
    height: 48,
    marginTop: spacing.lg,
  },
  removePhotoText: { color: colors.danger, fontSize: 15, fontWeight: '800' },
});