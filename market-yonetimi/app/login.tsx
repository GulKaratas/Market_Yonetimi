import { router } from 'expo-router';
import { Info, Lock, Mail, User } from 'lucide-react-native';
import { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BackButton } from '../src/components/primitives';
import { useToast } from '../src/components/Toast';
import { isMockMode } from '../src/config/environment';
import { authService } from '../src/services/authService';
import { ApiError } from '../src/types/api';
import { colors, radius, shadowCard, spacing } from '../src/theme/theme';

type Mode = 'login' | 'register';

export default function LoginScreen() {
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const [mode, setMode] = useState<Mode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const goBack = () =>
    router.canGoBack() ? router.back() : router.replace('/(tabs)');

  const handleSubmit = async () => {
    setError(null);
    const cleanEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError('Geçerli bir e-posta adresi gir.');
      return;
    }
    if (password.length < 6) {
      setError('Şifre en az 6 karakter olmalı.');
      return;
    }
    setBusy(true);
    try {
      if (mode === 'login') {
        await authService.login(cleanEmail, password);
        toast('Giriş başarılı');
      } else {
        await authService.register(cleanEmail, password, displayName);
        toast('Hesabın oluşturuldu ve giriş yapıldı');
      }
      goBack();
    } catch (err) {
      console.warn('Giriş hatası:', err);
      setError(
        err instanceof ApiError
          ? err.message
          : 'Giriş yapılamadı. Bağlantını kontrol edip tekrar dene.',
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={[styles.screen, { paddingTop: insets.top + spacing.sm }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <View style={styles.header}>
        <BackButton onPress={goBack} />
        <Text style={styles.headerTitle}>Hesap</Text>
        <View style={styles.headerSpacer} />
      </View>

      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={[styles.card, shadowCard]}>
          <View style={styles.iconWrap}>
            <Lock size={26} color={colors.primary} strokeWidth={2} />
          </View>
          <Text style={styles.title}>
            {mode === 'login' ? 'Hesabına giriş yap' : 'Yeni hesap oluştur'}
          </Text>
          <Text style={styles.subtitle}>
            Ürün ekleme, düzenleme ve silme işlemleri giriş gerektirir.
          </Text>

          {mode === 'register' ? (
            <View style={styles.field}>
              <Text style={styles.label}>Kullanıcı Adı (isteğe bağlı)</Text>
              <View style={styles.inputRow}>
                <User size={17} color={colors.muted} strokeWidth={2.1} />
                <TextInput
                  value={displayName}
                  onChangeText={setDisplayName}
                  placeholder="Adın"
                  placeholderTextColor={colors.muted}
                  style={styles.input}
                />
              </View>
            </View>
          ) : null}

          <View style={styles.field}>
            <Text style={styles.label}>E-posta</Text>
            <View style={styles.inputRow}>
              <Mail size={17} color={colors.muted} strokeWidth={2.1} />
              <TextInput
                value={email}
                onChangeText={setEmail}
                placeholder="ornek@mail.com"
                placeholderTextColor={colors.muted}
                style={styles.input}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
              />
            </View>
          </View>

          <View style={styles.field}>
            <Text style={styles.label}>Şifre</Text>
            <View style={styles.inputRow}>
              <Lock size={17} color={colors.muted} strokeWidth={2.1} />
              <TextInput
                value={password}
                onChangeText={setPassword}
                placeholder="••••••••"
                placeholderTextColor={colors.muted}
                style={styles.input}
                secureTextEntry
                returnKeyType="go"
                onSubmitEditing={handleSubmit}
              />
            </View>
          </View>

          {error ? (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : null}

          <Pressable
            onPress={handleSubmit}
            disabled={busy}
            style={({ pressed }) => [
              styles.submitButton,
              { opacity: busy ? 0.7 : pressed ? 0.9 : 1 },
            ]}
            accessibilityRole="button"
          >
            {busy ? (
              <ActivityIndicator color={colors.white} />
            ) : (
              <Text style={styles.submitText}>
                {mode === 'login' ? 'Giriş Yap' : 'Hesap Oluştur'}
              </Text>
            )}
          </Pressable>

          <Pressable
            onPress={() => {
              setMode(mode === 'login' ? 'register' : 'login');
              setError(null);
            }}
            style={styles.switchButton}
            accessibilityRole="button"
          >
            <Text style={styles.switchText}>
              {mode === 'login'
                ? 'Hesabın yok mu? Kayıt ol'
                : 'Zaten hesabın var mı? Giriş yap'}
            </Text>
          </Pressable>
        </View>

        {isMockMode ? (
          <View style={styles.demoBox}>
            <Info size={16} color={colors.warning} strokeWidth={2.2} />
            <Text style={styles.demoText}>
              Demo hesap: demo@market.local / Demo123!
            </Text>
          </View>
        ) : (
          <View style={styles.demoBox}>
            <Info size={16} color={colors.mutedDark} strokeWidth={2.2} />
            <Text style={styles.demoText}>
              Hesabın sunucuda doğrulanır. Yazma işlemleri giriş gerektirir.
            </Text>
          </View>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
  },
  headerTitle: { fontSize: 18, fontWeight: '800', color: colors.ink },
  headerSpacer: { width: 40 },
  content: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xxxl },
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.xl,
    padding: spacing.xl,
    alignItems: 'stretch',
  },
  iconWrap: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    marginBottom: spacing.md,
  },
  title: { fontSize: 21, fontWeight: '800', color: colors.ink, textAlign: 'center' },
  subtitle: {
    fontSize: 13.5,
    color: colors.mutedDark,
    textAlign: 'center',
    marginTop: spacing.xs,
    marginBottom: spacing.xl,
    lineHeight: 19,
  },
  field: { marginBottom: spacing.lg },
  label: { fontSize: 13.5, fontWeight: '700', color: colors.inkSoft, marginBottom: spacing.sm },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    height: 52,
  },
  input: { flex: 1, fontSize: 15.5, color: colors.ink, height: '100%' },
  errorBox: {
    backgroundColor: colors.dangerSoft,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    marginBottom: spacing.lg,
  },
  errorText: { fontSize: 13.5, color: colors.danger, fontWeight: '600' },
  submitButton: {
    backgroundColor: colors.primary,
    borderRadius: radius.pill,
    height: 52,
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitText: { color: colors.white, fontSize: 16, fontWeight: '800' },
  switchButton: { alignItems: 'center', marginTop: spacing.lg, paddingVertical: 6 },
  switchText: { color: colors.primary, fontSize: 14.5, fontWeight: '700' },
  demoBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.surfaceMuted,
    borderRadius: radius.lg,
    padding: spacing.md,
    marginTop: spacing.lg,
  },
  demoText: { flex: 1, fontSize: 12.5, color: colors.inkSoft, fontWeight: '600', lineHeight: 17 },
});