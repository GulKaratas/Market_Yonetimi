import { useLocalSearchParams } from 'expo-router';
import { ProductForm } from '../../src/components/ProductForm';

export default function NewProductScreen() {
  const params = useLocalSearchParams<{ barcode?: string }>();
  return <ProductForm mode="create" initialBarcode={params.barcode} />;
}