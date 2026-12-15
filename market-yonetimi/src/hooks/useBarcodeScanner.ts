import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Vibration } from 'react-native';

interface BarcodeScannerOptions {
  /** Ekran yeniden odaklandığında çağrılır (örn. durum sıfırlama). */
  onReset?: () => void;
}

/**
 * Barkod tarama kilit mantığı.
 * Aynı barkodun üst üste işlenmesini engeller, titreşim verir
 * ve ekran her odağa geldiğinde taramayı hazır hale getirir.
 * Ürün arama/navigasyon kararı çağıranın onCode’undadır.
 */
export function useBarcodeScanner(
  onCode: (code: string) => void,
  options?: BarcodeScannerOptions,
) {
  const [locked, setLocked] = useState(false);
  const lockRef = useRef(false);
  const onResetRef = useRef(options?.onReset);
  onResetRef.current = options?.onReset;
  const onCodeRef = useRef(onCode);
  onCodeRef.current = onCode;

  useFocusEffect(
    useCallback(() => {
      lockRef.current = false;
      setLocked(false);
      onResetRef.current?.();
    }, []),
  );

  const unlock = useCallback(() => {
    lockRef.current = false;
    setLocked(false);
  }, []);

  const handleScanned = useCallback(
    (rawCode: string) => {
      if (lockRef.current) return;
      lockRef.current = true;
      setLocked(true);
      Vibration.vibrate(60);
      onCodeRef.current(rawCode);
    },
    [],
  );

  return { locked, handleScanned, unlock };
}