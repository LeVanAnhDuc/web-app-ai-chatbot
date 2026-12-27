'use client';

import {
  MaximizeIcon,
  MonitorIcon,
  RulerIcon,
  SmartphoneIcon,
  TabletIcon,
  type LucideIcon,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { cn } from '@/libs/utils';
import {
  DEVICES,
  SIZE_MAX,
  SIZE_MIN,
  clampSize,
  scaleToFit,
  type Device,
  type Size,
} from '../../libs/devices';

const CHOICES: { device: Device; label: string; Icon: LucideIcon }[] = [
  { device: 'fit', label: 'deviceFit', Icon: MaximizeIcon },
  { device: 'phone', label: 'devicePhone', Icon: SmartphoneIcon },
  { device: 'tablet', label: 'deviceTablet', Icon: TabletIcon },
  { device: 'desktop', label: 'deviceDesktop', Icon: MonitorIcon },
  { device: 'custom', label: 'deviceCustom', Icon: RulerIcon },
];

/** Space around a screen that does not fill the panel. */
const MARGIN = 16;

export interface Screen {
  device: Device;
  custom: Size;
}

export const FIRST_SCREEN: Screen = { device: 'fit', custom: { width: 600, height: 800 } };

function SizeInput({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange(value: number): void;
}) {
  const id = useId();
  // While typing "12" of "1200" the number is not one to take yet.
  const [text, setText] = useState<string | null>(null);
  const settle = () => {
    if (text !== null && /^\d+$/.test(text)) onChange(clampSize(Number(text)));
    setText(null);
  };
  return (
    <span className="flex items-center gap-1.5">
      <label htmlFor={id} className="text-muted-foreground text-xs">
        {label}
      </label>
      <input
        id={id}
        inputMode="numeric"
        value={text ?? value}
        onChange={(e) => {
          const next = e.target.value.replace(/\D/g, '').slice(0, 4);
          setText(next);
          const n = Number(next);
          if (n >= SIZE_MIN && n <= SIZE_MAX) onChange(n);
        }}
        onBlur={settle}
        onKeyDown={(e) => e.key === 'Enter' && settle()}
        className="border-input bg-surface focus-visible:outline-ring h-9 w-16 rounded-sm border px-2 text-sm tabular-nums focus-visible:outline-2"
      />
    </span>
  );
}

/**
 * The page on a screen of a chosen size: shrunk until it is seen whole, its own width stays
 * what media queries see. The frame is the same element in every size, so the page goes on
 * running when the size changes.
 */
export function DevicePreview({
  page,
  title,
  screen: { device, custom },
  onScreen,
}: {
  /** The whole document, from `previewDocument`. */
  page: string;
  title: string;
  screen: Screen;
  onScreen(screen: Screen): void;
}) {
  const t = useTranslations('chat.artifact');
  const name = useId();
  const area = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState<Size>({ width: 0, height: 0 });
  const [dragging, setDragging] = useState<{ x: number; width: number; scale: number } | null>(
    null,
  );
  useEffect(() => {
    const element = area.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry!.contentRect;
      setRoom({ width, height });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const size = device === 'fit' ? null : device === 'custom' ? custom : DEVICES[device];
  // While dragging the scale stays, or the edge would run away from the pointer.
  const scale =
    dragging?.scale ??
    (size
      ? scaleToFit(size, { width: room.width - 2 * MARGIN, height: room.height - 2 * MARGIN })
      : 1);
  const setWidth = (width: number) =>
    onScreen({ device, custom: { ...custom, width: clampSize(width) } });

  function drag(e: PointerEvent) {
    // The screen is centred, so each side takes half.
    if (dragging) setWidth(dragging.width + (2 * (e.clientX - dragging.x)) / dragging.scale);
  }
  function onKeyDown(e: KeyboardEvent) {
    const step = { ArrowLeft: -10, ArrowRight: 10 }[e.key];
    if (!step) return;
    e.preventDefault();
    setWidth(custom.width + step);
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="bg-surface flex flex-wrap items-center gap-x-3 border-b px-2">
        <fieldset className="flex">
          <legend className="sr-only">{t('device')}</legend>
          {CHOICES.map(({ device: option, label, Icon }) => (
            <label
              key={option}
              title={t(label)}
              className="text-muted-foreground hover:bg-accent has-checked:text-primary has-checked:bg-primary-tint has-focus-visible:outline-ring flex size-11 cursor-pointer items-center justify-center rounded-sm transition-colors duration-150 has-focus-visible:outline-2 has-focus-visible:-outline-offset-2"
            >
              <input
                type="radio"
                name={name}
                checked={option === device}
                onChange={() => onScreen({ device: option, custom })}
                className="sr-only"
              />
              <span className="sr-only">{t(label)}</span>
              <Icon aria-hidden="true" className="size-4" />
            </label>
          ))}
        </fieldset>
        {device === 'custom' && (
          <span className="flex items-center gap-3 py-1">
            <SizeInput
              label={t('deviceWidth')}
              value={custom.width}
              onChange={(width) => onScreen({ device, custom: { ...custom, width } })}
            />
            <SizeInput
              label={t('deviceHeight')}
              value={custom.height}
              onChange={(height) => onScreen({ device, custom: { ...custom, height } })}
            />
          </span>
        )}
        {size && (
          <span className="text-muted-foreground py-1 text-xs tabular-nums">
            {device !== 'custom' && `${size.width} × ${size.height}`}
            {device !== 'custom' && scale < 1 && ' · '}
            {scale < 1 && t('deviceScale', { percent: Math.max(1, Math.round(scale * 100)) })}
          </span>
        )}
      </div>
      <div
        ref={area}
        className={cn(
          'relative min-h-0 flex-1 overflow-hidden',
          size ? 'bg-background flex items-center justify-center' : 'bg-white',
        )}
      >
        <div
          className={cn(
            'relative shrink-0 bg-white [color-scheme:light]',
            size ? 'shadow-float ring-border ring-1' : 'size-full',
          )}
          style={size ? { width: size.width * scale, height: size.height * scale } : undefined}
        >
          {/* Untrusted: an origin of its own, and a policy inside (ADR-0024). */}
          <iframe
            key={page}
            title={t('frame', { title })}
            srcDoc={page}
            sandbox="allow-scripts allow-forms"
            referrerPolicy="no-referrer"
            className={cn(
              'origin-top-left border-0',
              !size && 'size-full',
              dragging && 'pointer-events-none',
            )}
            style={
              size
                ? { width: size.width, height: size.height, transform: `scale(${scale})` }
                : undefined
            }
          />
          {device === 'custom' && (
            <div
              role="separator"
              tabIndex={0}
              aria-orientation="vertical"
              aria-label={t('deviceDrag')}
              aria-valuemin={SIZE_MIN}
              aria-valuemax={SIZE_MAX}
              aria-valuenow={custom.width}
              onKeyDown={onKeyDown}
              onPointerDown={(e) => {
                e.preventDefault();
                e.currentTarget.setPointerCapture(e.pointerId);
                setDragging({ x: e.clientX, width: custom.width, scale });
              }}
              onPointerMove={drag}
              onPointerUp={() => setDragging(null)}
              onPointerCancel={() => setDragging(null)}
              className="focus-visible:outline-ring absolute inset-y-0 -right-3 flex w-6 cursor-ew-resize touch-none items-center justify-center focus-visible:outline-2"
            >
              <span aria-hidden="true" className="bg-primary h-10 w-1.5 rounded-full" />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
