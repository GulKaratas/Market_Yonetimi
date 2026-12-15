import { router, useLocalSearchParams } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { EmptyState } from '../../src/components/EmptyState';
import { ProductForm } from '../../src/components/ProductForm';
import { BackButton } from '../../src/components/primitives';
import { useStore } from '../../src/store/StoreContext';
import { colors, spacing } from '../../src/theme/theme';

export default function EditProductScreen() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ id: string }>();
  const { getProduct, hydrated } = useStore();
  const product = params.id ? getProduct(params.id) : undefined;

  if (!hydrated) {
    return (
      <View style={[styles.center, { paddingTop: insets.top }]}>
        <Text style={styles.loading}>Yükleniyor…</Text>
      </View>
    );
  }

  if (!product) {
    return (
      <View style={[styles.screen, { paddingTop: insets.top + spacing.lg }]}>
        <View style={styles.header}>
          <BackButton
            onPress={() =>
              router.canGoBack() ? router.back() : router.replace('/(tabs)/products')
            }
          />
        </View>
        <EmptyState
          title="Ürün bulunamadı"
          description="Düzenlenecek ürün bulunamadı ya da silinmiş olabilir."
          actionLabel="Ürünlerime Dön"
          onAction={() =>
            router.canGoBack() ? router.back() : router.replace('/(tabs)/products')
          }
        />
      </View>
    );
  }

  return <ProductForm mode="edit" product={product} />;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg },
  loading: { fontSize: 15, color: colors.mutedDark, fontWeight: '600' },
  header: { paddingHorizontal: spacing.lg, marginBottom: spacing.md },
});