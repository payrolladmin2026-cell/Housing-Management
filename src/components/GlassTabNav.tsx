import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { MoreHorizontal, X, type LucideIcon } from 'lucide-react';

export interface GlassTabItem<T extends string = string> {
  key: T;
  label: string;
  shortLabel?: string;
  icon?: LucideIcon;
  badge?: number | string;
  badgeTone?: 'blue' | 'red' | 'amber' | 'emerald' | 'slate';
  title?: string;
  disabled?: boolean;
}

export type GlassTabVariant = 'dark-rail' | 'light-glass' | 'compact-light' | 'compact-dark';

interface PillRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface GlassTabsProps<T extends string> {
  items: GlassTabItem<T>[];
  value: T;
  onChange: (key: T) => void;
  ariaLabel: string;
  variant?: GlassTabVariant;
  layout?: 'fill' | 'hug';
  useShortLabels?: boolean;
  className?: string;
}

function getBadgeClasses(tone: GlassTabItem['badgeTone'], active: boolean, isDark: boolean) {
  if (active) {
    return tone === 'red'
      ? 'bg-red-500 text-white shadow-[0_0_12px_rgba(239,68,68,0.65)] ring-1 ring-white/40'
      : 'bg-white/22 text-white ring-1 ring-white/35 shadow-[inset_0_1px_0_rgba(255,255,255,0.3)]';
  }
  switch (tone) {
    case 'red':
      return isDark
        ? 'bg-red-500/90 text-white shadow-[0_0_10px_rgba(239,68,68,0.5)]'
        : 'bg-red-500 text-white shadow-[0_0_8px_rgba(239,68,68,0.35)]';
    case 'amber':
      return isDark
        ? 'bg-amber-400/20 text-amber-200 ring-1 ring-amber-300/30'
        : 'bg-amber-100/90 text-amber-800 ring-1 ring-amber-200/80';
    case 'emerald':
      return isDark
        ? 'bg-emerald-400/20 text-emerald-200 ring-1 ring-emerald-300/30'
        : 'bg-emerald-100/90 text-emerald-800 ring-1 ring-emerald-200/80';
    case 'slate':
      return isDark
        ? 'bg-white/10 text-slate-200 ring-1 ring-white/12'
        : 'bg-slate-200/75 text-slate-700';
    case 'blue':
    default:
      return isDark
        ? 'bg-sky-400/20 text-sky-200 ring-1 ring-sky-300/30'
        : 'bg-blue-100/90 text-blue-700 ring-1 ring-blue-200/80';
  }
}

export function GlassTabs<T extends string>({
  items,
  value,
  onChange,
  ariaLabel,
  variant = 'light-glass',
  layout = 'hug',
  useShortLabels = false,
  className = '',
}: GlassTabsProps<T>) {
  const isDark = variant === 'dark-rail' || variant === 'compact-dark';
  const isCompact = variant === 'compact-light' || variant === 'compact-dark';

  const outerRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const btnRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const [activeRect, setActiveRect] = useState<PillRect | null>(null);
  const [hoverRect, setHoverRect] = useState<PillRect | null>(null);
  const [hoverVisible, setHoverVisible] = useState(false);
  const [animatePill, setAnimatePill] = useState(false);
  const [spotlightActive, setSpotlightActive] = useState(false);
  const [shimmerTick, setShimmerTick] = useState(0);
  const prevValueRef = useRef<T>(value);

  const measureButton = useCallback((key: string): PillRect | null => {
    const btn = btnRefs.current[key];
    const track = trackRef.current;
    if (!btn || !track) return null;
    return {
      x: btn.offsetLeft,
      y: btn.offsetTop,
      w: btn.offsetWidth,
      h: btn.offsetHeight,
    };
  }, []);

  const syncActiveRect = useCallback(() => {
    const next = measureButton(value);
    if (next) {
      setActiveRect(next);
    } else {
      setActiveRect(null);
    }
  }, [measureButton, value]);

  useLayoutEffect(() => {
    syncActiveRect();
    const raf = window.requestAnimationFrame(() => {
      setAnimatePill(true);
    });
    return () => window.cancelAnimationFrame(raf);
  }, [syncActiveRect, items.length, useShortLabels]);

  useEffect(() => {
    if (prevValueRef.current !== value) {
      prevValueRef.current = value;
      setShimmerTick((t) => t + 1);
      const activeBtn = btnRefs.current[value];
      if (activeBtn && outerRef.current && outerRef.current.scrollWidth > outerRef.current.clientWidth) {
        activeBtn.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
      }
    }
  }, [value]);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;

    const handleResize = () => syncActiveRect();
    window.addEventListener('resize', handleResize);

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => syncActiveRect());
      ro.observe(track);
      for (const item of items) {
        const el = btnRefs.current[item.key];
        if (el) ro.observe(el);
      }
    }

    if (document.fonts?.ready) {
      void document.fonts.ready.then(() => syncActiveRect());
    }

    return () => {
      window.removeEventListener('resize', handleResize);
      ro?.disconnect();
    };
  }, [items, syncActiveRect]);

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const el = outerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    el.style.setProperty('--spot-x', `${e.clientX - rect.left}px`);
    el.style.setProperty('--spot-y', `${e.clientY - rect.top}px`);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const enabledItems = items.filter((item) => !item.disabled);
    if (enabledItems.length === 0) return;
    const currentIndex = enabledItems.findIndex((item) => item.key === value);
    let nextIndex = -1;

    if (e.key === 'ArrowRight') {
      nextIndex = (currentIndex + 1) % enabledItems.length;
    } else if (e.key === 'ArrowLeft') {
      nextIndex = (currentIndex - 1 + enabledItems.length) % enabledItems.length;
    } else if (e.key === 'Home') {
      nextIndex = 0;
    } else if (e.key === 'End') {
      nextIndex = enabledItems.length - 1;
    }

    if (nextIndex >= 0) {
      e.preventDefault();
      const target = enabledItems[nextIndex];
      onChange(target.key);
      btnRefs.current[target.key]?.focus();
    }
  };

  const railClass = isDark ? 'glass-nav-rail-dark' : 'glass-nav-rail-light';
  const spotlightClass = isDark ? 'glass-spotlight-dark' : 'glass-spotlight-light';
  const activePillClass = isDark ? 'glass-active-pill-dark' : 'glass-active-pill-light';
  const hoverPillClass = isDark ? 'glass-hover-pill-dark' : 'glass-hover-pill-light';

  const containerRadius = isCompact ? 'rounded-xl p-1' : 'rounded-2xl p-1.5';
  const pillRadius = isCompact ? 'rounded-lg' : 'rounded-xl';
  const buttonSize = isCompact
    ? 'min-h-[34px] px-3 text-[11.5px]'
    : variant === 'dark-rail'
      ? 'min-h-[40px] px-3.5 text-[12.5px]'
      : 'min-h-[42px] px-3.5 text-xs';

  return (
    <div
      ref={outerRef}
      role="tablist"
      aria-label={ariaLabel}
      onKeyDown={handleKeyDown}
      onPointerMove={handlePointerMove}
      onPointerEnter={() => setSpotlightActive(true)}
      onPointerLeave={() => {
        setSpotlightActive(false);
        setHoverVisible(false);
      }}
      className={`no-scrollbar relative overflow-x-auto overflow-y-hidden ${containerRadius} ${railClass} ${className}`}
    >
      {/* Pointer-following radial blue specular spotlight */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 transition-opacity duration-300 ${spotlightClass} ${
          spotlightActive ? 'opacity-100' : 'opacity-0'
        }`}
      />

      {/* Inner delicate top light reflection line */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-x-4 top-0 h-px ${
          isDark
            ? 'bg-gradient-to-r from-transparent via-sky-300/45 to-transparent'
            : 'bg-gradient-to-r from-transparent via-white to-transparent'
        }`}
      />

      <div
        ref={trackRef}
        className={`relative flex items-center ${isCompact ? 'gap-0.5' : 'gap-1'} ${
          layout === 'fill' ? 'min-w-full' : 'w-max'
        }`}
      >
        {/* Sliding Hover Ghost Pill */}
        {hoverRect && (
          <span
            aria-hidden="true"
            style={{
              width: hoverRect.w,
              height: hoverRect.h,
              transform: `translate3d(${hoverRect.x}px, ${hoverRect.y}px, 0)`,
              transition:
                'transform 260ms cubic-bezier(0.22, 1, 0.36, 1), width 260ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease',
            }}
            className={`pointer-events-none absolute left-0 top-0 z-0 ${pillRadius} ${hoverPillClass} ${
              hoverVisible ? 'opacity-100' : 'opacity-0'
            }`}
          />
        )}

        {/* Sliding Glowing Active Glass Pill */}
        {activeRect && (
          <span
            aria-hidden="true"
            style={{
              width: activeRect.w,
              height: activeRect.h,
              transform: `translate3d(${activeRect.x}px, ${activeRect.y}px, 0)`,
              transition: animatePill
                ? 'transform 420ms cubic-bezier(0.22, 1, 0.36, 1), width 380ms cubic-bezier(0.22, 1, 0.36, 1), height 380ms cubic-bezier(0.22, 1, 0.36, 1)'
                : 'none',
            }}
            className={`pointer-events-none absolute left-0 top-0 z-0 overflow-hidden ${pillRadius} ${activePillClass}`}
          >
            {/* Delicate diagonal glass shimmer triggered on each tab switch */}
            {shimmerTick > 0 && (
              <span
                key={shimmerTick}
                className="glass-shimmer-once pointer-events-none absolute inset-0"
              />
            )}
            {/* Inner subtle luminous ambient bloom */}
            <span className="glass-glow-pulse pointer-events-none absolute inset-x-2 -bottom-2 h-4 rounded-full bg-cyan-300/45 blur-md" />
            {/* Razor-thin glowing cyan edge beam */}
            <span className="glass-beam pointer-events-none absolute inset-x-3 bottom-0 h-[1.5px] rounded-full" />
          </span>
        )}

        {items.map((item) => {
          const Icon = item.icon;
          const active = item.key === value;
          const label = useShortLabels && item.shortLabel ? item.shortLabel : item.label;

          return (
            <button
              key={item.key}
              ref={(el) => {
                btnRefs.current[item.key] = el;
              }}
              type="button"
              role="tab"
              aria-selected={active}
              tabIndex={active ? 0 : -1}
              disabled={item.disabled}
              title={item.title || item.label}
              onClick={() => {
                if (!item.disabled) onChange(item.key);
              }}
              onPointerEnter={() => {
                if (item.disabled) return;
                const r = measureButton(item.key);
                if (r) {
                  setHoverRect(r);
                  setHoverVisible(!active);
                }
              }}
              onFocus={() => {
                const r = measureButton(item.key);
                if (r && !active) {
                  setHoverRect(r);
                  setHoverVisible(true);
                }
              }}
              onBlur={() => setHoverVisible(false)}
              className={`group relative z-10 inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 font-display font-semibold tracking-[0.005em] whitespace-nowrap outline-none select-none ${pillRadius} ${buttonSize} ${
                layout === 'fill' ? 'flex-1' : ''
              } transition-[color,transform,text-shadow] duration-200 ease-out active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-sky-400/80 disabled:cursor-not-allowed disabled:opacity-45 ${
                active
                  ? 'text-white [text-shadow:0_1px_8px_rgba(125,211,252,0.45)]'
                  : isDark
                    ? 'text-slate-300/90 hover:text-white'
                    : 'text-slate-600 hover:text-blue-900'
              }`}
            >
              {Icon && (
                <Icon
                  className={`${
                    isCompact ? 'h-3.5 w-3.5' : 'h-4 w-4'
                  } shrink-0 transition-all duration-200 ease-out ${
                    active
                      ? 'scale-105 text-sky-100 drop-shadow-[0_0_8px_rgba(186,230,253,0.75)]'
                      : isDark
                        ? 'text-sky-300/70 group-hover:scale-105 group-hover:text-sky-200'
                        : 'text-blue-600/70 group-hover:scale-105 group-hover:text-blue-600'
                  }`}
                />
              )}
              <span>{label}</span>
              {item.badge !== undefined && item.badge !== null && item.badge !== '' && (
                <span
                  className={`inline-flex min-w-[20px] items-center justify-center rounded-full px-1.5 py-0.5 font-mono-tabular text-[10px] font-bold leading-none transition-all duration-200 ${getBadgeClasses(
                    item.badgeTone,
                    active,
                    isDark,
                  )}`}
                >
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* =========================================================
   MOBILE FLOATING GLASS BOTTOM NAVIGATION DOCK
   ========================================================= */

interface MobileGlassBottomNavProps<T extends string> {
  primaryItems: GlassTabItem<T>[];
  extraItems: GlassTabItem<T>[];
  value: T;
  onChange: (key: T) => void;
  moreOpen: boolean;
  onToggleMore: (open: boolean) => void;
}

export function MobileGlassBottomNav<T extends string>({
  primaryItems,
  extraItems,
  value,
  onChange,
  moreOpen,
  onToggleMore,
}: MobileGlassBottomNavProps<T>) {
  const isExtraActive = extraItems.some((item) => item.key === value);
  const showMoreButton = extraItems.length > 0;
  const totalSlots = primaryItems.length + (showMoreButton ? 1 : 0);
  const activeSlotIndex = isExtraActive
    ? primaryItems.length
    : Math.max(0, primaryItems.findIndex((item) => item.key === value));

  const extraHasBadge = extraItems.some(
    (item) => typeof item.badge === 'number' && item.badge > 0,
  );

  return (
    <>
      {/* Subtle scrim behind "Lainnya" glass popover */}
      {moreOpen && (
        <button
          type="button"
          aria-label="Tutup menu lainnya"
          onClick={() => onToggleMore(false)}
          className="fixed inset-0 z-20 bg-slate-950/20 backdrop-blur-[2px] lg:hidden"
        />
      )}

      <nav
        aria-label="Navigasi Bawah"
        className="pointer-events-none fixed inset-x-0 bottom-0 z-30 px-3 pb-[max(env(safe-area-inset-bottom,0px),10px)] lg:hidden"
      >
        {/* Floating Glass "Lainnya" Sheet Popover */}
        {moreOpen && showMoreButton && (
          <div className="glass-popover-dark glass-sheet-enter pointer-events-auto mb-2.5 ml-auto w-64 max-w-full overflow-hidden rounded-2xl p-1.5">
            <div className="flex items-center justify-between px-3 py-2">
              <span className="font-display text-[11px] font-semibold uppercase tracking-[0.14em] text-sky-200/80">
                Menu Lainnya
              </span>
              <button
                type="button"
                onClick={() => onToggleMore(false)}
                aria-label="Tutup"
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-300 hover:bg-white/10 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="space-y-1">
              {extraItems.map((item) => {
                const Icon = item.icon;
                const active = item.key === value;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => {
                      onChange(item.key);
                      onToggleMore(false);
                    }}
                    className={`flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 text-left text-xs font-semibold transition-all duration-200 ${
                      active
                        ? 'glass-active-pill-dark text-white'
                        : 'text-slate-200 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    {Icon && (
                      <Icon
                        className={`h-4 w-4 shrink-0 ${
                          active ? 'text-sky-100 drop-shadow-[0_0_8px_rgba(186,230,253,0.75)]' : 'text-sky-300'
                        }`}
                      />
                    )}
                    <span className="flex-1 truncate">{item.label}</span>
                    {item.badge !== undefined && item.badge !== null && item.badge !== '' && (
                      <span
                        className={`inline-flex min-w-[20px] items-center justify-center rounded-full px-1.5 py-0.5 font-mono-tabular text-[10px] font-bold ${getBadgeClasses(
                          item.badgeTone,
                          active,
                          true,
                        )}`}
                      >
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Main Floating Dock Capsule */}
        <div className="glass-nav-rail-dark pointer-events-auto relative overflow-hidden rounded-[26px] p-1.5">
          {/* Specular top edge */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-sky-300/55 to-transparent"
          />

          <div
            className="relative grid items-center"
            style={{ gridTemplateColumns: `repeat(${totalSlots}, minmax(0, 1fr))` }}
          >
            {/* Spring-sliding glowing active pill */}
            <span
              aria-hidden="true"
              style={{
                width: `${100 / totalSlots}%`,
                transform: `translate3d(${activeSlotIndex * 100}%, 0, 0)`,
                transition: 'transform 420ms cubic-bezier(0.22, 1, 0.36, 1)',
              }}
              className="pointer-events-none absolute bottom-0 left-0 top-0 z-0 px-0.5"
            >
              <span className="glass-active-pill-dark relative block h-full w-full overflow-hidden rounded-[20px]">
                <span className="glass-beam pointer-events-none absolute inset-x-4 top-0 h-[1.5px] rounded-full" />
                <span className="glass-glow-pulse pointer-events-none absolute inset-x-2 -top-2 h-4 rounded-full bg-cyan-300/50 blur-md" />
              </span>
            </span>

            {primaryItems.map((item) => {
              const Icon = item.icon;
              const active = item.key === value && !moreOpen;
              const hasNumericBadge = typeof item.badge === 'number' && item.badge > 0;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => {
                    onChange(item.key);
                    onToggleMore(false);
                  }}
                  aria-current={active ? 'page' : undefined}
                  className={`relative z-10 flex min-h-[54px] flex-col items-center justify-center gap-1 rounded-[20px] px-1 text-[10px] font-semibold transition-all duration-200 active:scale-[0.94] ${
                    active ? 'text-white' : 'text-slate-300/85 hover:text-white'
                  }`}
                >
                  <span className="relative">
                    {Icon && (
                      <Icon
                        className={`h-[18px] w-[18px] transition-all duration-200 ${
                          active
                            ? 'scale-110 text-white drop-shadow-[0_0_8px_rgba(186,230,253,0.85)]'
                            : 'text-sky-200/75'
                        }`}
                      />
                    )}
                    {hasNumericBadge && (
                      <span className="absolute -right-2 -top-1.5 inline-flex min-w-[16px] items-center justify-center rounded-full bg-red-500 px-1 font-mono-tabular text-[9px] font-bold leading-[14px] text-white shadow-[0_0_10px_rgba(239,68,68,0.8)] ring-1 ring-slate-900/60">
                        {Number(item.badge) > 99 ? '99+' : item.badge}
                      </span>
                    )}
                  </span>
                  <span className="max-w-full truncate font-display leading-none">
                    {item.shortLabel || item.label}
                  </span>
                </button>
              );
            })}

            {showMoreButton && (
              <button
                type="button"
                onClick={() => onToggleMore(!moreOpen)}
                aria-expanded={moreOpen}
                className={`relative z-10 flex min-h-[54px] flex-col items-center justify-center gap-1 rounded-[20px] px-1 text-[10px] font-semibold transition-all duration-200 active:scale-[0.94] ${
                  isExtraActive || moreOpen ? 'text-white' : 'text-slate-300/85 hover:text-white'
                }`}
              >
                <span className="relative">
                  <MoreHorizontal
                    className={`h-[18px] w-[18px] transition-all duration-200 ${
                      isExtraActive || moreOpen
                        ? 'scale-110 text-white drop-shadow-[0_0_8px_rgba(186,230,253,0.85)]'
                        : 'text-sky-200/75'
                    }`}
                  />
                  {extraHasBadge && (
                    <span className="absolute -right-1 -top-0.5 h-2 w-2 rounded-full bg-red-500 shadow-[0_0_8px_rgba(239,68,68,0.9)]" />
                  )}
                </span>
                <span className="max-w-full truncate font-display leading-none">Lainnya</span>
              </button>
            )}
          </div>
        </div>
      </nav>
    </>
  );
}

/* =========================================================
   DIRECTION-AWARE TAB PANEL TRANSITION WRAPPER
   ========================================================= */

export function TabPanelTransition({
  transitionKey,
  direction = 'fade',
  className = '',
  children,
}: {
  transitionKey: string;
  direction?: 'forward' | 'backward' | 'fade';
  className?: string;
  children: ReactNode;
}) {
  const animClass =
    direction === 'forward'
      ? 'tab-panel-enter-forward'
      : direction === 'backward'
        ? 'tab-panel-enter-backward'
        : 'tab-panel-enter-fade';

  return (
    <div key={transitionKey} className={`${animClass} ${className}`}>
      {children}
    </div>
  );
}
