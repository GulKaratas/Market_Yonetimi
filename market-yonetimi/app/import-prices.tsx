import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { router } from 'expo-router';
import { AlertTriangle, Check, FileUp, X } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ConfirmModal } from '../src/components/ConfirmModal';
import { BackButton, SectionHeader } from '../src/components/primitives';
import { useToast } from '../src/components/Toast';
import {
  buildPriceImportPreview,
  countCreatable,
  DEFAULT_MARGIN_OPTIONS,
  type PriceImportPreviewEntry,
  type SalePriceMarginMode,
} from '../src/services/priceImportService';
import { parsePriceListFile, type PriceListKind } from '../src/services/priceListParser';
import { base64ToBytes, type ImportedPriceRow } from '../src/services/priceListText';
import { useStore } from '../src/store/StoreContext';
import { colors, radius, shadowCard, spacing } from '../src/theme/theme';
import { formatTL } from '../src/utils/money';

const ACCEPTED_TYPES = [
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
  'text/csv',
  'text/plain',
  'text/comma-separated-values',
];
const ACCEPTED_EXTENSIONS = ['pdf', 'docx', 'xlsx', 'xls', 'csv', 'txt'];
const MAX_BYTES = 10 * 1024 * 1024;
const PREVIEW_LIMIT = 100;

const KIND_LABELS: Record<PriceListKind, string> = {
  pdf: 'PDF',
  docx: 'Word (DOCX)',
  xlsx: 'Excel (XLSX)',
  xls: 'Excel (XLS)',
  csv: 'CSV',
  txt: 'TXT',
};

async function readAssetBytes(asset: DocumentPicker.DocumentPickerAsset): Promise<Uint8Array> {
  if (Platform.OS === 'web') {
    if (asset.base64) return base64ToBytes(asset.base64);
    const response = await fetch(asset.uri);
    return new Uint8Array(await response.arrayBuffer());
  }
  return new File(asset.uri).bytes();
}

function extensionOf(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  return dot < 0 ? '' : fileName.slice(dot + 1).toLowerCase();
}

interface ImportDraft {
  fileName: string | null;
  kind: PriceListKind | null;
  warnings: string[];
  skippedLines: number;
  parsedRows: ImportedPriceRow[];
}

// Önizleme durumunu ekran yeniden çizilse bile korur (otomatik kapanmayı önler).
let savedDraft: ImportDraft = {
  fileName: null,
  kind: null,
  warnings: [],
  skippedLines: 0,
  parsedRows: [],
};

export default function ImportPricesScreen() {
  const insets = useSafeAreaInsets();
  const { products, applyPriceImport } = useStore();
  const toast = useToast();

  const [busy, setBusy] = useState(false);
  const [applying, setApplying] = useState(false);
  const [fileName, setFileName] = useState<string | null>(savedDraft.fileName);
  const [kind, setKind] = useState<PriceListKind | null>(savedDraft.kind);
  const [warnings, setWarnings] = useState<string[]>(savedDraft.warnings);
  const [skippedLines, setSkippedLines] = useState(savedDraft.skippedLines);
  const [parsedRows, setParsedRows] = useState<ImportedPriceRow[]>(savedDraft.parsedRows);
  const [marginMode, setMarginMode] = useState<SalePriceMarginMode>(DEFAULT_MARGIN_OPTIONS.mode);
  const [marginPercentInput, setMarginPercentInput] = useState(
    String(DEFAULT_MARGIN_OPTIONS.marginPercent),
  );
  const [roundToHalfLira, setRoundToHalfLira] = useState(
    Boolean(DEFAULT_MARGIN_OPTIONS.roundToHalfLira),
  );
  const [createUnmatched, setCreateUnmatched] = useState(true);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const marginPercent = useMemo(() => {
    const parsed = Number(marginPercentInput.replace(',', '.'));
    return Number.isFinite(parsed) && parsed >= 0 ? Math.min(500, parsed) : 25;
  }, [marginPercentInput]);

  const entries = useMemo(
    () =>
      parsedRows.length > 0
        ? buildPriceImportPreview(parsedRows, products, {
            mode: marginMode,
            marginPercent,
            roundToHalfLira,
          })
        : [],
    [parsedRows, products, marginMode, marginPercent, roundToHalfLira],
  );

  const matchedCount = entries.filter((entry) => entry.product).length;
  const changedProductIds = useMemo(
    () =>
      new Set(
        entries.filter((entry) => entry.willChange && entry.product).map((entry) => entry.product?.id),
      ),
    [entries],
  );
  const lossRiskCount = useMemo(
    () => entries.filter((entry) => entry.product && entry.isLossRisk).length,
    [entries],
  );
  const creatableCount = countCreatable(entries);
  const unmatchedCount = entries.length - matchedCount;
  const canApply = changedProductIds.size > 0 || (createUnmatched && creatableCount > 0);

  const pickAndParse = async () => {
    if (busy || applying) return;
    setBusy(true);
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ACCEPTED_TYPES,
        copyToCacheDirectory: true,
        multiple: false,
        base64: Platform.OS === 'web',
      });
      if (result.canceled) return;
      const asset = result.assets[0];
      if (!asset) return;

      if (!ACCEPTED_EXTENSIONS.includes(extensionOf(asset.name))) {
        toast('Yalnızca PDF, Word, Excel (XLSX/XLS), CSV ve TXT dosyaları desteklenir', 'warning');
        return;
      }
      if (asset.size && asset.size > MAX_BYTES) {
        toast('Dosya 10 MB sınırını aşıyor', 'error');
        return;
      }

      const bytes = await readAssetBytes(asset);
      if (bytes.length > MAX_BYTES) {
        toast('Dosya 10 MB sınırını aşıyor', 'error');
        return;
      }

      const parsed = parsePriceListFile(bytes, asset.name);
      savedDraft = {
        fileName: asset.name,
        kind: parsed.kind,
        warnings: parsed.warnings,
        skippedLines: parsed.skippedLines,
        parsedRows: parsed.rows,
      };
      setFileName(asset.name);
      setKind(parsed.kind);
      setWarnings(parsed.warnings);
      setSkippedLines(parsed.skippedLines);
      setCreateUnmatched(true);
      setParsedRows(parsed.rows);
      if (parsed.rows.length === 0) {
        toast('Dosyada okunabilir fiyat satırı bulunamadı', 'warning');
      }
    } catch (error) {
      console.warn('Fiyat listesi okunamadı:', error);
      toast('Dosya okunamadı. Başka bir dosya dene.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleApply = async () => {
    if (applying) return;
    setApplying(true);
    try {
      const result = await applyPriceImport(entries, {
        createUnmatched,
        sourceName: fileName ?? undefined,
      });
      savedDraft = {
        fileName: null,
        kind: null,
        warnings: [],
        skippedLines: 0,
        parsedRows: [],
      };
      setConfirmOpen(false);
      setParsedRows([]);
      setFileName(null);
      setKind(null);
      setWarnings([]);
      const parts: string[] = [];
      if (result.updated > 0) parts.push(`${result.updated} ürünün fiyatı güncellendi`);
      if (result.created > 0) parts.push(`${result.created} yeni ürün eklendi`);
      toast(parts.length > 0 ? parts.join(', ') : 'Değişiklik uygulanmadı', parts.length > 0 ? 'success' : 'info');
      if (router.canGoBack()) router.back();
    } catch (error) {
      console.warn('Fiyatlar aktarılamadı:', error);
      setConfirmOpen(false);
      toast('Fiyatlar aktarılamadı. Tekrar dene.', 'error');
    } finally {
      setApplying(false);
    }
  };

  const clearPreview = () => {
    savedDraft = {
      fileName: null,
      kind: null,
      warnings: [],
      skippedLines: 0,
      parsedRows: [],
    };
    setParsedRows([]);
    setFileName(null);
    setKind(null);
    setWarnings([]);
    setSkippedLines(0);
  };

  return (
    <View style={[styles.screen, { paddingTop: insets.top + spacing.sm }]}>
      <View style={styles.header}>
        <BackButton
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)'))}
        />
        <Text style={styles.headerTitle}>Fiyat Listesi Yükle</Text>
        <View style={styles.headerSpacer} />
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={[styles.card, shadowCard]}>
          <View style={styles.fieldIconRow}>
            <View style={styles.fieldIconWrap}>
              <FileUp size={18} color={colors.primary} strokeWidth={2.1} />
            </View>
            <Text style={styles.fieldLabel}>Tedarikçi Fiyat Listesi</Text>
          </View>
          <Text style={styles.desc}>
            PDF, Word, Excel (XLSX/XLS), CSV ve TXT dosyası seç. Satırlar önce
            barkodla, bulunamazsa ürün adıyla eşleştirilir; eşleşen ürünlerin
            alış ve satış fiyatları güncellenir.
          </Text>
          <Text style={styles.hint}>En fazla 10 MB • Taranmış (görüntü) PDF desteklenmez</Text>
          <Pressable
            onPress={pickAndParse}
            disabled={busy || applying}
            style={({ pressed }) => [
              styles.pickButton,
              {
                opacity: busy || applying ? 0.6 : pressed ? 0.9 : 1,
                transform: [{ scale: pressed ? 0.985 : 1 }],
              },
            ]}
            accessibilityRole="button"
            accessibilityLabel="Dosya seç"
          >
            {busy ? (
              <ActivityIndicator size="small" color={colors.white} />
            ) : (
              <FileUp size={17} color={colors.white} strokeWidth={2.2} />
            )}
            <Text style={styles.pickButtonText}>
              {busy ? 'Dosya okunuyor…' : fileName ? 'Başka Dosya Seç' : 'Dosya Seç'}
            </Text>
          </Pressable>
          {fileName ? (
            <View style={styles.fileRow}>
              <Text style={styles.fileName} numberOfLines={1}>
                {fileName}
                {kind ? ` • ${KIND_LABELS[kind]}` : ''}
              </Text>
              <Pressable onPress={clearPreview} hitSlop={8} accessibilityLabel="Seçimi temizle">
                <X size={17} color={colors.mutedDark} strokeWidth={2.2} />
              </Pressable>
            </View>
          ) : null}
        </View>

        {warnings.map((warning) => (
          <View key={warning} style={styles.warningBox}>
            <AlertTriangle size={16} color={colors.warning} strokeWidth={2.1} />
            <Text style={styles.warningText}>{warning}</Text>
          </View>
        ))}

        {entries.length > 0 ? (
          <>
            <View style={styles.sectionGap}>
              <SectionHeader
                title="Önizleme"
                subtitle={`${entries.length} satır okundu${skippedLines > 0 ? ` • ${skippedLines} satır atlandı` : ''}`}
              />
              <View style={styles.summaryRow}>
                <SummaryBox label="Fiyatı Güncellenecek" value={String(changedProductIds.size)} />
                <SummaryBox label="Yeni Eklenecek" value={String(createUnmatched ? creatableCount : 0)} />
                <SummaryBox label="Toplam Satır" value={String(entries.length)} />
              </View>

              <View style={[styles.card, shadowCard, styles.marginCard]}>
                <Text style={styles.marginTitle}>Satış Fiyatı Hesaplama (Yalnızca alış fiyatı gelirse)</Text>
                <View style={styles.modeRow}>
                  {(
                    [
                      { key: 'keep_margin', label: 'Eski Marjı Koru' },
                      { key: 'fixed_margin', label: 'Sabit % Marj' },
                      { key: 'keep_sale', label: 'Satışa Dokunma' },
                    ] as const
                  ).map((opt) => {
                    const active = marginMode === opt.key;
                    return (
                      <Pressable
                        key={opt.key}
                        onPress={() => setMarginMode(opt.key)}
                        style={[styles.modeChip, active && styles.modeChipActive]}
                      >
                        <Text style={[styles.modeChipText, active && styles.modeChipTextActive]}>
                          {opt.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                {marginMode !== 'keep_sale' ? (
                  <>
                    <View style={styles.presetRow}>
                      {[15, 20, 25, 30].map((pct) => {
                        const active = marginPercent === pct;
                        return (
                          <Pressable
                            key={pct}
                            onPress={() => setMarginPercentInput(String(pct))}
                            style={[styles.pctChip, active && styles.pctChipActive]}
                          >
                            <Text style={[styles.pctChipText, active && styles.pctChipTextActive]}>
                              %{pct}
                            </Text>
                          </Pressable>
                        );
                      })}
                      <TextInput
                        value={marginPercentInput}
                        onChangeText={(t) => setMarginPercentInput(t.replace(/[^\d.,]/g, ''))}
                        keyboardType="decimal-pad"
                        placeholder="%"
                        placeholderTextColor={colors.muted}
                        style={styles.pctInput}
                      />
                    </View>

                    <Pressable
                      onPress={() => setRoundToHalfLira((v) => !v)}
                      style={styles.roundRow}
                    >
                      <View style={[styles.checkboxSmall, roundToHalfLira && styles.checkboxChecked]}>
                        {roundToHalfLira ? <Check size={11} color={colors.white} strokeWidth={3} /> : null}
                      </View>
                      <Text style={styles.roundLabel}>
                        Satış fiyatlarını 0,50 ₺ katına yukarı yuvarla (etiket kolaylığı)
                      </Text>
                    </Pressable>
                  </>
                ) : null}
              </View>

              {lossRiskCount > 0 ? (
                <View style={styles.lossBox}>
                  <AlertTriangle size={16} color={colors.danger} strokeWidth={2.2} />
                  <Text style={styles.lossText}>
                    {lossRiskCount} üründe yeni alış fiyatı satış fiyatının üstünde kalıyor (zarar riski). Satış fiyatını kâr marjıyla güncellemen önerilir.
                  </Text>
                </View>
              ) : null}

              <Pressable
                onPress={() => setCreateUnmatched((value) => !value)}
                style={({ pressed }) => [styles.toggleRow, { opacity: pressed ? 0.8 : 1 }]}
                accessibilityRole="switch"
                accessibilityState={{ checked: createUnmatched }}
                accessibilityLabel="Eşleşmeyen satırları yeni ürün olarak ekle"
              >
                <View style={[styles.checkbox, createUnmatched && styles.checkboxChecked]}>
                  {createUnmatched ? <Check size={13} color={colors.white} strokeWidth={3} /> : null}
                </View>
                <View style={styles.flex1}>
                  <Text style={styles.toggleLabel}>Listede olup bizde olmayan ürünleri de ekle</Text>
                  <Text style={styles.toggleDesc}>
                    {creatableCount} yeni ürün otomatik olarak kataloğa eklenecek
                  </Text>
                </View>
              </Pressable>
            </View>

            <View style={[styles.card, shadowCard, styles.listCard]}>
              {entries.slice(0, PREVIEW_LIMIT).map((entry, index) => (
                <PreviewRow key={`${entry.row.line}-${index}`} entry={entry} />
              ))}
              {entries.length > PREVIEW_LIMIT ? (
                <Text style={styles.moreText}>
                  +{entries.length - PREVIEW_LIMIT} satır daha (tümü uygulanır)
                </Text>
              ) : null}
            </View>

            <Pressable
              onPress={() => setConfirmOpen(true)}
              disabled={!canApply || applying}
              style={({ pressed }) => [
                styles.applyButton,
                {
                  opacity: !canApply || applying ? 0.55 : pressed ? 0.9 : 1,
                  transform: [{ scale: pressed ? 0.985 : 1 }],
                },
              ]}
              accessibilityRole="button"
              accessibilityLabel="Fiyatları güncelle"
            >
              {applying ? (
                <ActivityIndicator size="small" color={colors.white} />
              ) : (
                <Check size={17} color={colors.white} strokeWidth={2.4} />
              )}
              <Text style={styles.applyButtonText}>
                {applying
                  ? 'Uygulanıyor…'
                  : `Fiyatları Güncelle (${changedProductIds.size + (createUnmatched ? creatableCount : 0)})`}
              </Text>
            </Pressable>
          </>
        ) : null}

        <Text style={styles.footerNote}>
          Fiyatlar ürünün geçmişine “Fiyat listesi içe aktarıldı” notuyla işlenir.
        </Text>
      </ScrollView>

      <ConfirmModal
        visible={confirmOpen}
        title="Fiyatlar güncellensin mi?"
        message={
          `${changedProductIds.size} ürünün fiyatı güncellenecek` +
          (createUnmatched && creatableCount > 0
            ? `, ${creatableCount} yeni ürün eklenecek.`
            : '.')
        }
        confirmLabel="Güncelle"
        tone="primary"
        onConfirm={handleApply}
        onCancel={() => setConfirmOpen(false)}
      />
    </View>
  );
}

function SummaryBox({ label, value }: { label: string; value: string }) {
  return (
    <View style={[styles.summaryBox, shadowCard]}>
      <Text style={styles.summaryValue}>{value}</Text>
      <Text style={styles.summaryLabel}>{label}</Text>
    </View>
  );
}

function PreviewRow({ entry }: { entry: PriceImportPreviewEntry }) {
  const title = entry.row.name || entry.product?.name || entry.row.barcode || '—';
  const status = entry.product
    ? entry.matchType === 'barcode'
      ? 'Barkod ile eşleşti'
      : 'İsimle eşleşti'
    : entry.skipReason ?? 'Eşleşmedi';

  return (
    <View style={styles.previewRow}>
      <View style={styles.flex1}>
        <Text style={styles.previewTitle} numberOfLines={2}>
          {title}
        </Text>
        <Text
          style={[styles.previewStatus, !entry.product && styles.previewStatusUnmatched]}
          numberOfLines={1}
        >
          {status}
          {entry.row.barcode ? ` • ${entry.row.barcode}` : ''}
          {entry.autoCalculatedSale ? ' • Oto marj' : ''}
        </Text>
        {entry.isLossRisk ? (
          <Text style={styles.previewLossTag}>Zarar riski: alış &gt; satış</Text>
        ) : null}
      </View>
      <View style={styles.previewPrices}>
        {entry.product && entry.oldSalePrice !== undefined ? (
          <>
            <Text style={styles.previewOldPrice}>
              {formatTL(entry.oldSalePrice)}
            </Text>
            <Text style={styles.previewNewPrice}>
              → {formatTL(entry.newSalePrice ?? entry.oldSalePrice)}
            </Text>
            {entry.oldPurchasePrice !== entry.newPurchasePrice &&
            entry.newPurchasePrice !== undefined ? (
              <Text style={styles.previewDetail}>
                Alış {formatTL(entry.newPurchasePrice)}
              </Text>
            ) : null}
          </>
        ) : (
          <Text style={styles.previewNewPrice}>
            {entry.newSalePrice !== undefined
              ? formatTL(entry.newSalePrice)
              : entry.newPurchasePrice !== undefined
                ? formatTL(entry.newPurchasePrice)
                : '—'}
          </Text>
        )}
      </View>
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
  fieldIconRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  fieldIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fieldLabel: { fontSize: 14.5, fontWeight: '700', color: colors.ink },
  desc: { fontSize: 13.5, color: colors.mutedDark, lineHeight: 19 },
  hint: { fontSize: 12.5, color: colors.muted, marginTop: spacing.sm },
  pickButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    paddingVertical: 13,
    marginTop: spacing.lg,
  },
  pickButtonText: { fontSize: 15, fontWeight: '800', color: colors.white },
  fileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  fileName: { flex: 1, fontSize: 13.5, fontWeight: '600', color: colors.ink },
  warningBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    backgroundColor: colors.warningSoft,
    borderRadius: radius.md,
    padding: spacing.md,
    marginTop: spacing.lg,
  },
  warningText: { flex: 1, fontSize: 13, color: colors.gold, lineHeight: 18 },
  summaryRow: { flexDirection: 'row', gap: spacing.md },
  summaryBox: {
    flex: 1,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    paddingVertical: spacing.md,
    alignItems: 'center',
  },
  summaryValue: { fontSize: 19, fontWeight: '800', color: colors.ink },
  summaryLabel: { fontSize: 12, color: colors.mutedDark, fontWeight: '600', marginTop: 2 },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: spacing.lg,
    marginTop: spacing.lg,
  },
  checkbox: {
    width: 24,
    height: 24,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxChecked: { backgroundColor: colors.primary, borderColor: colors.primary },
  toggleLabel: { fontSize: 14.5, fontWeight: '700', color: colors.ink },
  toggleDesc: { fontSize: 12.5, color: colors.mutedDark, marginTop: 2 },
  listCard: { marginTop: spacing.lg, paddingVertical: spacing.xs },
  previewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  previewTitle: { fontSize: 14.5, fontWeight: '700', color: colors.ink },
  previewStatus: { fontSize: 12.5, color: colors.success, fontWeight: '600', marginTop: 2 },
  previewStatusUnmatched: { color: colors.warning },
  previewPrices: { alignItems: 'flex-end' },
  previewOldPrice: { fontSize: 12.5, color: colors.muted, textDecorationLine: 'line-through' },
  previewNewPrice: { fontSize: 14.5, fontWeight: '800', color: colors.primaryDark },
  previewDetail: { fontSize: 12, color: colors.mutedDark, marginTop: 2 },
  previewLossTag: { fontSize: 11.5, fontWeight: '700', color: colors.danger, marginTop: 2 },
  marginCard: { marginTop: spacing.lg, gap: spacing.md },
  marginTitle: { fontSize: 13.5, fontWeight: '700', color: colors.ink },
  modeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  modeChip: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.bg,
  },
  modeChipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  modeChipText: { fontSize: 12.5, fontWeight: '700', color: colors.inkSoft },
  modeChipTextActive: { color: colors.white },
  presetRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  pctChip: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.bg,
  },
  pctChipActive: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
  pctChipText: { fontSize: 13, fontWeight: '700', color: colors.inkSoft },
  pctChipTextActive: { color: colors.primaryDark },
  pctInput: {
    width: 64,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
    fontSize: 13.5,
    fontWeight: '700',
    color: colors.ink,
    textAlign: 'center',
  },
  roundRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  checkboxSmall: {
    width: 19,
    height: 19,
    borderRadius: 5,
    borderWidth: 1.8,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  roundLabel: { flex: 1, fontSize: 12.5, color: colors.mutedDark, fontWeight: '600' },
  lossBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    backgroundColor: colors.dangerSoft,
    borderRadius: radius.md,
    padding: spacing.md,
    marginTop: spacing.md,
  },
  lossText: { flex: 1, fontSize: 12.5, fontWeight: '600', color: colors.danger, lineHeight: 18 },
  moreText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.primaryDark,
    paddingVertical: spacing.md,
    textAlign: 'center',
  },
  applyButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    paddingVertical: 14,
    marginTop: spacing.lg,
  },
  applyButtonText: { fontSize: 15.5, fontWeight: '800', color: colors.white },
  footerNote: {
    fontSize: 12.5,
    color: colors.muted,
    textAlign: 'center',
    marginTop: spacing.xxl,
  },
});
