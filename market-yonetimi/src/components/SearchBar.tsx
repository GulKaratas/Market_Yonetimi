import { Search, X } from 'lucide-react-native';
import type { ComponentType, ReactNode, RefObject } from 'react';
import { useCallback } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { colors, radius, shadowCard, spacing } from '../theme/theme';

interface SearchBarProps {
  value: string;
  onChangeText: (text: string) => void;
  placeholder?: string;
  autoFocus?: boolean;
  onSubmitEditing?: () => void;
  trailing?: ReactNode;
  keyboardType?: 'default' | 'numeric' | 'decimal-pad';
  // RN 0.88’de TextInput instance tipi dışa kapalı olduğundan yalnızca
  // odaklama için gereken en küçük yapısal tip kullanılır.
  textInputRef?: RefObject<{ focus?: () => void } | null>;
}

export function SearchBar({
  value,
  onChangeText,
  placeholder = 'Ürün, marka veya barkod ara…',
  autoFocus = false,
  onSubmitEditing,
  trailing,
  keyboardType = 'default',
  textInputRef,
}: SearchBarProps) {
  // RN 0.88 tip tanımlarında TextInput ref’i _TextInputInstance bekler;
  // nesne ref’ini callback ref üzerinden köprüleriz.
  const setInputRef = useCallback(
    (instance: unknown) => {
      if (textInputRef) {
        (textInputRef as { current: unknown }).current = instance;
      }
    },
    [textInputRef],
  );

  return (
    <View style={styles.container}>
      <Search size={19} color={colors.muted} strokeWidth={2.2} />
      <TextInput
        ref={textInputRef ? setInputRef : undefined}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.muted}
        style={styles.input}
        autoFocus={autoFocus}
        returnKeyType="search"
        onSubmitEditing={onSubmitEditing}
        keyboardType={keyboardType}
        autoCorrect={false}
        autoCapitalize="none"
      />
      {value.length > 0 ? (
        <Pressable
          onPress={() => onChangeText('')}
          style={styles.clearButton}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Aramayı temizle"
        >
          <X size={16} color={colors.mutedDark} strokeWidth={2.4} />
        </Pressable>
      ) : null}
      {trailing}
    </View>
  );
}

export function SearchTrailingButton({
  icon: Icon,
  onPress,
  accessibilityLabel,
}: {
  icon: ComponentType<{ size?: number; color?: string; strokeWidth?: number }>;
  onPress: () => void;
  accessibilityLabel: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.trailingButton,
        { opacity: pressed ? 0.75 : 1 },
      ]}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
    >
      <Icon size={19} color={colors.primary} strokeWidth={2.2} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.lg,
    height: 54,
    ...shadowCard,
  },
  input: {
    flex: 1,
    fontSize: 15.5,
    color: colors.ink,
    height: '100%',
  },
  clearButton: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  trailingButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
});