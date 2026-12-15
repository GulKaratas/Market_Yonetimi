import { Image } from 'expo-image';
import {
  Apple,
  Beef,
  Coffee,
  Cookie,
  Croissant,
  CupSoda,
  Droplets,
  Egg,
  IceCreamCone,
  Milk,
  Package,
  Sparkles,
  type LucideIcon,
} from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { colors } from '../theme/theme';

const BLURHASH = 'L6PZfQRj00}3-;^+?w~p~qD*NeWB';

interface ProductImageProps {
  uri?: string | null;
  name?: string | null;
  category?: string | null;
  width?: number;
  height?: number;
  borderRadius?: number;
  style?: StyleProp<ViewStyle>;
  iconSize?: number;
}

interface VisualSpec {
  icon: LucideIcon;
  bg: string;
  fg: string;
}

function resolveProductVisual(name?: string | null, category?: string | null): VisualSpec {
  const haystack = `${name ?? ''} ${category ?? ''}`
    .toLocaleLowerCase('tr-TR')
    .trim();

  if (!haystack) {
    return { icon: Package, bg: colors.mint, fg: colors.primary };
  }

  if (/(süt|sut|ayran|yoğurt|yogurt|peynir|kaşar|kasar|tereyağ|tereyag|kaymak|kefir|labne)/.test(haystack)) {
    return { icon: Milk, bg: '#E8F4FD', fg: '#1D70B8' };
  }
  if (/(kek|bisküvi|biskuvi|gofret|çikolata|cikolata|kurabiye|pasta|kraker|şeker|seker|sakız|sakiz|atıştırmalık|atistirmalik)/.test(haystack)) {
    return { icon: Cookie, bg: '#FEF3E2', fg: '#B45309' };
  }
  if (/(ekmek|simit|poğaça|pogaca|börek|borek|unlu|fırın|firin|makarna|un\b)/.test(haystack)) {
    return { icon: Croissant, bg: '#FDF0E0', fg: '#C2410C' };
  }
  if (/(kahve|nescafe|çay|cay|bitki çayı|filtre)/.test(haystack)) {
    return { icon: Coffee, bg: '#F3ECE6', fg: '#78350F' };
  }
  if (/(su\b|soda|maden suyu|kola|fanta|gazoz|ice tea|meyve suyu|enerji|içecek|icecek|şalgam|salgam)/.test(haystack)) {
    return { icon: CupSoda, bg: '#E6F7F5', fg: '#0F766E' };
  }
  if (/(dondurma|cornetto|magnum|algida)/.test(haystack)) {
    return { icon: IceCreamCone, bg: '#FCE7F3', fg: '#BE185D' };
  }
  if (/(et\b|tavuk|sucuk|salam|sosis|pastırma|pastirma|kıyma|kiyma|köfte|kofte|şarküteri|sarkuteri)/.test(haystack)) {
    return { icon: Beef, bg: '#FEE2E2', fg: '#B91C1C' };
  }
  if (/(yumurta)/.test(haystack)) {
    return { icon: Egg, bg: '#FEF9C3', fg: '#A16207' };
  }
  if (/(yağ|yag|zeytinyağ|ayçiçek|aycicek|sıvı yağ)/.test(haystack)) {
    return { icon: Droplets, bg: '#FEF3C7', fg: '#D97706' };
  }
  if (/(meyve|sebze|elma|armut|muz|domates|salatalık|salatalik|patates|soğan|sogan|portakal|limon|manav)/.test(haystack)) {
    return { icon: Apple, bg: '#DCFCE7', fg: '#15803D' };
  }
  if (/(deterjan|sabun|şampuan|sampuan|temizlik|peçete|pecete|tuvalet|kağıt|kagit|çamaşır|camasir|bulaşık|bulasik|hijyen|kolonya|deodorant)/.test(haystack)) {
    return { icon: Sparkles, bg: '#EDE9FE', fg: '#6D28D9' };
  }

  return { icon: Package, bg: colors.mint, fg: colors.primary };
}

export function ProductImage({
  uri,
  name,
  category,
  width,
  height,
  borderRadius = 12,
  style,
  iconSize = 26,
}: ProductImageProps) {
  const [failedUri, setFailedUri] = useState<string | null>(null);
  const cleanUri = uri?.trim() ?? '';
  const showImage = Boolean(cleanUri.length > 0 && failedUri !== cleanUri);
  const visual = useMemo(() => resolveProductVisual(name, category), [name, category]);
  const FallbackIcon = visual.icon;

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
          source={{ uri: cleanUri }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          transition={250}
          placeholder={{ blurhash: BLURHASH }}
          onError={() => setFailedUri(cleanUri)}
        />
      ) : (
        <View style={[StyleSheet.absoluteFill, styles.placeholder, { backgroundColor: visual.bg }]}>
          <FallbackIcon size={iconSize} color={visual.fg} strokeWidth={1.7} />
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