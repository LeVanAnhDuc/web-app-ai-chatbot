export interface Size {
  width: number;
  height: number;
}

/** Screens a page can be looked at on. */
export const DEVICES = {
  phone: { width: 375, height: 812 },
  tablet: { width: 768, height: 1024 },
  desktop: { width: 1440, height: 900 },
} as const satisfies Record<string, Size>;

/** `fit`: as large as the panel is. */
export type Device = 'fit' | keyof typeof DEVICES | 'custom';

export const SIZE_MIN = 240;
export const SIZE_MAX = 3840;

export const clampSize = (n: number) => Math.min(SIZE_MAX, Math.max(SIZE_MIN, Math.round(n)));

/** How much a screen has to shrink to be seen whole. Never enlarged. */
export const scaleToFit = (size: Size, room: Size) =>
  room.width > 0 && room.height > 0
    ? Math.min(1, room.width / size.width, room.height / size.height)
    : 1;
