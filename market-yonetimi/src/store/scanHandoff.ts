/**
 * Barkod seçim modunda taranan kodun forma taşınması için küçük köprü.
 * Form ekranı odaklandığında kodu tüketir.
 */
let pickedBarcode: string | null = null;

export function setPickedBarcode(code: string): void {
  pickedBarcode = code;
}

export function consumePickedBarcode(): string | null {
  const code = pickedBarcode;
  pickedBarcode = null;
  return code;
}