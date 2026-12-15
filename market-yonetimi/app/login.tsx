import { Redirect } from 'expo-router';

/**
 * Giriş ekranı kaldırıldı. Bu dosya eski bağlantılar için
 * ana sayfaya yönlendirir; uygulama giriş kilidi olmadan çalışır.
 */
export default function LoginRedirectScreen() {
  return <Redirect href="/(tabs)" />;
}
