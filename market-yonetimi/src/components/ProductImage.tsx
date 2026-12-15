import { Image } from 'expo-image';
import { Package } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { colors } from '../theme/theme';

const BLURHASH = 'L6PZfQRj00}3-;^+?w~p~qD*NeWB';

interface ProductImageProps {
  uri?: string | null;
  width?: number;
  height?: number;
  borderRadius?: number;
  style?: StyleProp<ViewStyle>;
  iconSize?: number;
}

export function ProductImage({
  uri,
  width,
  height,
  borderRadius = 12,
  style,
  iconSize = 26,
}: ProductImageProps) {
  const [failed, setFailed] = useState(false);
  // Görsel değişince hata durumunu sıfırla; yoksa bozuk görselden sonra
  // seçilen geçerli görsel de takılı kalır.
  useEffect(() => {
    setFailed(false);
  }, [uri]);
  const showImage = Boolean(uri && uri.trim().length > 0 && !failed);

  return (
    <View
      style={[
        styles.base,
        { borderRadius, width, height },
        style,
      ]}
    >
      {showImage ? (
        <Image
          source={{ uri: uri as string }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          transition={250}
          placeholder={{ blurhash: BLURHASH }}
          onError={() => setFailed(true)}
        />
      ) : (
        <View style={[StyleSheet.absoluteFill, styles.placeholder]}>
          <Package size={iconSize} color={colors.primary} strokeWidth={1.6} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  base: {
    overflow: 'hidden',
    backgroundColor: colors.surfaceMuted,
  },
  placeholder: {
    backgroundColor: colors.mint,
    alignItems: 'center',
    justifyContent: 'center',
  },
});