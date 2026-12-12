/**
 * Street-level framing for automatic photo candidates.
 *
 * Street photos, Mapillary dashcam frames above all, often spend their top third on sky.
 * Anything taller than 16:9 is cut down to a 16:9 window that sits low in the picture:
 * STREET_ANCHOR = 0.8 means 80% of the spare height is taken off the top and 20% off the
 * bottom, so the street and its edges stay in view while the very bottom edge (often a car
 * bonnet in dashcam frames) is trimmed a little. Wider images are left as they are.
 *
 * Cropping is a change to the photo, which CC BY and CC BY-SA allow with credit as long as
 * the change is noted, so a cropped photo's credit gets ", cropped" (see withCropNote).
 */
export const TARGET_RATIO = 16 / 9;
export const STREET_ANCHOR = 0.8;

export type CropBox = { left: number; top: number; width: number; height: number };

/** The crop to apply to a width x height image, or null when it is already 16:9 or wider. */
export function streetCrop(width: number, height: number, ratio = TARGET_RATIO, anchor = STREET_ANCHOR): CropBox | null {
  if (!width || !height) return null;
  const h = Math.round(width / ratio);
  if (h >= height - 2) return null; // already wide enough
  const top = Math.round((height - h) * anchor);
  return { left: 0, top, width, height: h };
}

export function withCropNote(credit: string, cropped: boolean): string {
  return cropped && !/cropped/i.test(credit) ? `${credit}, cropped` : credit;
}
