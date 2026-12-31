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
  photoUrl: string;
}

const p = (id: string) =>
  `https://images.unsplash.com/${id}?auto=format&fit=crop&w=400&q=75`;

function resolveProductVisual(name?: string | null, category?: string | null): VisualSpec {
  const haystack = `${name ?? ''} ${category ?? ''}`
    .toLocaleLowerCase('tr-TR')
    .trim();

  if (!haystack) {
    return {
      icon: Package,
      bg: colors.mint,
      fg: colors.primary,
      photoUrl: p('photo-1542838132-92c53300491e'),
    };
  }

  if (/(yoğurt|yogurt|kefir|ayran|cacık|cacik)/.test(haystack)) {
    return {
      icon: Milk,
      bg: '#E8F4FD',
      fg: '#1D70B8',
      photoUrl: p('photo-1488477181946-6428a0291777'),
    };
  }
  if (/(peynir|kaşar|kasar|labne|lor|beyaz peynir|tulum|çökelek)/.test(haystack)) {
    return {
      icon: Milk,
      bg: '#FEF9C3',
      fg: '#A16207',
      photoUrl: p('photo-1486297678162-eb2a19b0a32d'),
    };
  }
  if (/(tereyağ|tereyag|kaymak|krema|margarin)/.test(haystack)) {
    return {
      icon: Milk,
      bg: '#FEF3C7',
      fg: '#B45309',
      photoUrl: p('photo-1589985270826-4b7bb135bc9d'),
    };
  }
  if (/(süt|sut)/.test(haystack)) {
    return {
      icon: Milk,
      bg: '#E8F4FD',
      fg: '#1D70B8',
      photoUrl: p('photo-1550583724-b2692b85b150'),
    };
  }
  if (/(kek|bisküvi|biskuvi|gofret|çikolata|cikolata|kurabiye|pasta|kraker|şeker|seker|sakız|sakiz|atıştırmalık|atistirmalik)/.test(haystack)) {
    return {
      icon: Cookie,
      bg: '#FEF3E2',
      fg: '#B45309',
      photoUrl: p('photo-1549007994-cb92caebd54b'),
    };
  }
  if (/(ekmek|simit|poğaça|pogaca|börek|borek|unlu|fırın|firin|makarna|un\b)/.test(haystack)) {
    return {
      icon: Croissant,
      bg: '#FDF0E0',
      fg: '#C2410C',
      photoUrl: p('photo-1509440159596-0249088772ff'),
    };
  }
  if (/(kahve|nescafe|filtre)/.test(haystack)) {
    return {
      icon: Coffee,
      bg: '#F3ECE6',
      fg: '#78350F',
      photoUrl: p('photo-1447933601403-0c6688de566e'),
    };
  }
  if (/(çay|cay|bitki çayı)/.test(haystack)) {
    return {
      icon: Coffee,
      bg: '#F3ECE6',
      fg: '#78350F',
      photoUrl: p('photo-1544787219-7f47ccb76574'),
    };
  }
  if (/(su\b|soda|maden suyu|kola|fanta|gazoz|ice tea|meyve suyu|enerji|içecek|icecek|şalgam|salgam)/.test(haystack)) {
    return {
      icon: CupSoda,
      bg: '#E6F7F5',
      fg: '#0F766E',
      photoUrl: p('photo-1554866585-cd94860890b7'),
    };
  }
  if (/(dondurma|cornetto|magnum|algida|puding|tatlı|tatli)/.test(haystack)) {
    return {
      icon: IceCreamCone,
      bg: '#FCE7F3',
      fg: '#BE185D',
      photoUrl: p('photo-1563805042-7684c019e1cb'),
    };
  }
  if (/(et\b|tavuk|sucuk|salam|sosis|pastırma|pastirma|kıyma|kiyma|köfte|kofte|şarküteri|sarkuteri)/.test(haystack)) {
    return {
      icon: Beef,
      bg: '#FEE2E2',
      fg: '#B91C1C',
      photoUrl: p('photo-1607623814075-e51df1bdc82f'),
    };
  }
  if (/(yumurta)/.test(haystack)) {
    return {
      icon: Egg,
      bg: '#FEF9C3',
      fg: '#A16207',
      photoUrl: p('photo-1582722872445-44dc5f7e3c8f'),
    };
  }
  if (/(yağ|yag|zeytinyağ|ayçiçek|aycicek|sıvı yağ)/.test(haystack)) {
    return {
      icon: Droplets,
      bg: '#FEF3C7',
      fg: '#D97706',
      photoUrl: p('photo-1474979266404-7eaacbcd87c5'),
    };
  }
  if (/(meyve|sebze|elma|armut|muz|domates|salatalık|salatalik|patates|soğan|sogan|portakal|limon|manav)/.test(haystack)) {
    return {
      icon: Apple,
      bg: '#DCFCE7',
      fg: '#15803D',
      photoUrl: p('photo-1546094096-0df4bcaaa337'),
    };
  }
  if (/(deterjan|sabun|şampuan|sampuan|temizlik|peçete|pecete|tuvalet|kağıt|kagit|çamaşır|camasir|bulaşık|bulasik|hijyen|kolonya|deodorant)/.test(haystack)) {
    return {
      icon: Sparkles,
      bg: '#EDE9FE',
      fg: '#6D28D9',
      photoUrl: p('photo-1556228720-195a672e8a03'),
    };
  }

  return {
    icon: Package,
    bg: colors.mint,
    fg: colors.primary,
    photoUrl: p('photo-1542838132-92c53300491e'),
  };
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
  const visual = useMemo(() => resolveProductVisual(name, category), [name, category]);
  const cleanUri = uri?.trim() || visual.photoUrl;
  const showImage = Boolean(cleanUri.length > 0 && failedUri !== cleanUri);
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