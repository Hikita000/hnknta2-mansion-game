import React, {useEffect, useRef, useState} from 'react';
import type {TouchState} from './types';

// Primary pointer only: never add maxTouchPoints, 'ontouchstart', or width checks.
const isCoarsePointer = (): boolean =>
  typeof window !== 'undefined' &&
  (window.matchMedia?.('(pointer: coarse)').matches ?? false);

export const createTouchState = (
  usingTouch = isCoarsePointer(),
): TouchState => ({
  stickX: 0,
  stickY: 0,
  stickActive: false,
  lookDeltaX: 0,
  lookDeltaY: 0,
  held: {},
  taps: {},
  usingTouch,
});

/** Analog circular stick shaping preserving direction. */
export function shapeStick(
  x: number,
  y: number,
  deadZone = 0.14,
  expo = 1.5,
): {x: number; y: number} {
  const r = Math.hypot(x, y);
  if (r <= deadZone) return {x: 0, y: 0};
  const k = Math.pow(Math.min(1, (r - deadZone) / (1 - deadZone)), expo) / r;
  return {x: x * k, y: y * k};
}

/** Frame-rate independent exponential smoothing. */
export function approach(
  current: number,
  target: number,
  rate: number,
  dt: number,
): number {
  return current + (target - current) * (1 - Math.exp(-rate * dt));
}

/** Follows latest input: shown on coarse pointers & touch/pen; hidden on mouse click & non-input keydown. */
export function useTouchMode(
  touch: React.MutableRefObject<TouchState>,
): boolean {
  const [showTouchControls, setShowTouchControls] = useState(isCoarsePointer);

  useEffect(() => {
    touch.current.usingTouch = isCoarsePointer();
    let deferredTouch: boolean | null = null;
    let flushTimer = 0;

    const clearDeferred = () => {
      deferredTouch = null;
      if (flushTimer) {
        window.clearTimeout(flushTimer);
        flushTimer = 0;
      }
    };

    const clearActiveTouches = () => {
      Object.assign(touch.current, {
        stickX: 0,
        stickY: 0,
        stickActive: false,
        lookDeltaX: 0,
        lookDeltaY: 0,
        held: {},
        taps: {},
      });
    };

    const onPointerDown = (e: PointerEvent) => {
      const isTouch = e.pointerType === 'touch' || e.pointerType === 'pen';
      touch.current.usingTouch = isTouch;
      if (!isTouch) clearActiveTouches();
      const inModal = (e.target as Element | null)?.closest?.(
        '[data-playground-modal="true"], [data-overlay-container], dialog, [role="dialog"]',
      );
      if (inModal) {
        if (flushTimer) {
          window.clearTimeout(flushTimer);
          flushTimer = 0;
        }
        deferredTouch = isTouch;
        return;
      }
      clearDeferred();
      setShowTouchControls(isTouch);
    };

    const flushNow = () => {
      if (deferredTouch === null) return;
      const next = deferredTouch;
      clearDeferred();
      if (!next) clearActiveTouches();
      setShowTouchControls(next);
    };

    const scheduleFallbackFlush = () => {
      if (deferredTouch === null) return;
      if (flushTimer) window.clearTimeout(flushTimer);
      flushTimer = window.setTimeout(flushNow, 120);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (
        e.isComposing ||
        e.keyCode === 229 ||
        el?.isContentEditable ||
        el?.closest?.('input, textarea, select')
      ) {
        return;
      }
      if (
        e.key === 'Unidentified' ||
        e.key.startsWith('AudioVolume') ||
        e.key.startsWith('Media')
      ) {
        return;
      }
      clearDeferred();
      touch.current.usingTouch = false;
      clearActiveTouches();
      setShowTouchControls(false);
    };

    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('click', flushNow, false);
    window.addEventListener('pointerup', scheduleFallbackFlush, true);
    window.addEventListener('pointercancel', scheduleFallbackFlush, true);
    window.addEventListener('blur', flushNow);
    window.addEventListener('keydown', onKeyDown, true);

    return () => {
      clearDeferred();
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('click', flushNow, false);
      window.removeEventListener('pointerup', scheduleFallbackFlush, true);
      window.removeEventListener('pointercancel', scheduleFallbackFlush, true);
      window.removeEventListener('blur', flushNow);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [touch]);

  return showTouchControls;
}

export function useTouchReset(
  touch: React.MutableRefObject<TouchState>,
  resetKey?: unknown,
  showTouchControls?: boolean,
  isGameMenuOpen?: boolean,
): void {
  useEffect(() => {
    touch.current = createTouchState(touch.current.usingTouch);
  }, [touch, resetKey, isGameMenuOpen]);

  useEffect(() => {
    if (showTouchControls === false) {
      touch.current = createTouchState(touch.current.usingTouch);
    }
  }, [touch, showTouchControls]);

  useEffect(() => {
    const reset = () => {
      touch.current = createTouchState(touch.current.usingTouch);
    };
    const onVisibility = () => {
      if (document.hidden) reset();
    };
    window.addEventListener('blur', reset);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('blur', reset);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [touch]);
}

const showPressed = (el: HTMLElement, pressed: boolean) => {
  el.style.opacity = pressed ? '0.92' : '';
};

export function FloatingStick({
  touch,
  radius = 56,
  axis = 'xy',
  className = '',
  style,
}: {
  touch: React.MutableRefObject<TouchState>;
  radius?: number;
  axis?: 'xy' | 'x';
  className?: string;
  style?: React.CSSProperties;
}) {
  const pointerId = useRef<number | null>(null);
  const origin = useRef({x: 0, y: 0});
  const baseRef = useRef<HTMLDivElement>(null);
  const knobRef = useRef<HTMLDivElement>(null);

  const centerStick = () => {
    Object.assign(touch.current, {stickX: 0, stickY: 0, stickActive: false});
    if (knobRef.current) {
      knobRef.current.style.transform = 'translate(0px, 0px)';
    }
  };

  useEffect(
    () => () => {
      Object.assign(touch.current, {stickX: 0, stickY: 0, stickActive: false});
    },
    [touch],
  );

  const release = (e: React.PointerEvent) => {
    if (e.pointerId !== pointerId.current) return;
    pointerId.current = null;
    centerStick();
    if (baseRef.current) {
      Object.assign(baseRef.current.style, {left: '50%', top: '50%'});
    }
  };

  return (
    <div
      aria-label="Стик перемещения"
      className={`absolute touch-none select-none pointer-events-auto ${className}`}
      style={{WebkitTouchCallout: 'none', ...style}}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        e.stopPropagation();
        pointerId.current = e.pointerId;
        if (e.currentTarget.isConnected) {
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            // Ignore InvalidStateError
          }
        }
        origin.current = {x: e.clientX, y: e.clientY};
        const rect = e.currentTarget.getBoundingClientRect();
        const half = 56;
        if (baseRef.current) {
          const cx = Math.max(
            half,
            Math.min(Math.max(half, rect.width - half), e.clientX - rect.left),
          );
          const cy = Math.max(
            half,
            Math.min(Math.max(half, rect.height - half), e.clientY - rect.top),
          );
          baseRef.current.style.left = `${cx}px`;
          baseRef.current.style.top = `${cy}px`;
        }
        centerStick();
        touch.current.stickActive = true;
      }}
      onPointerMove={(e) => {
        if (e.pointerId !== pointerId.current) return;
        const dx = e.clientX - origin.current.x;
        const dy = axis === 'x' ? 0 : e.clientY - origin.current.y;
        const len = Math.hypot(dx, dy);
        const k = len > radius ? radius / len : 1;
        touch.current.stickX = (dx * k) / radius;
        touch.current.stickY = (dy * k) / radius;
        if (knobRef.current) {
          knobRef.current.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
        }
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}>
      <div
        ref={baseRef}
        className="absolute -translate-x-1/2 -translate-y-1/2 w-28 h-28 rounded-full border-2 border-amber-200/70 bg-slate-950/50 opacity-65 shadow-lg"
        style={{left: '50%', top: '50%'}}>
        <div
          ref={knobRef}
          className="absolute left-1/2 top-1/2 -ml-6 -mt-6 w-12 h-12 rounded-full bg-amber-100/90 border-2 border-amber-400 shadow-md"
        />
      </div>
    </div>
  );
}

/** Right-side invisible touch surface for smooth FPS drag-to-look. */
function LookPad({touch}: {touch: React.MutableRefObject<TouchState>}) {
  const pointerId = useRef<number | null>(null);
  const lastPos = useRef({x: 0, y: 0});

  const release = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerId !== pointerId.current) return;
    pointerId.current = null;
  };

  return (
    <div
      aria-label="Зона обзора"
      className="absolute left-1/2 right-0 top-0 bottom-0 touch-none select-none pointer-events-auto"
      style={{WebkitTouchCallout: 'none'}}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        e.stopPropagation();
        pointerId.current = e.pointerId;
        lastPos.current = {x: e.clientX, y: e.clientY};
        if (e.currentTarget.isConnected) {
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            // Ignore InvalidStateError
          }
        }
      }}
      onPointerMove={(e) => {
        if (e.pointerId !== pointerId.current) return;
        const dx = e.clientX - lastPos.current.x;
        const dy = e.clientY - lastPos.current.y;
        lastPos.current = {x: e.clientX, y: e.clientY};
        touch.current.lookDeltaX += dx;
        touch.current.lookDeltaY += dy;
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
    />
  );
}

export function HoldButton({
  touch,
  name,
  allowLookDrag = false,
  className = '',
  children,
}: {
  touch: React.MutableRefObject<TouchState>;
  name: string;
  allowLookDrag?: boolean;
  className?: string;
  children?: React.ReactNode;
}) {
  const pointerId = useRef<number | null>(null);
  const lastPos = useRef({x: 0, y: 0});

  useEffect(
    () => () => {
      touch.current.held[name] = false;
    },
    [touch, name],
  );

  const release = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.pointerId !== pointerId.current) return;
    pointerId.current = null;
    touch.current.held[name] = false;
    showPressed(e.currentTarget, false);
  };

  return (
    <button
      type="button"
      className={`touch-none select-none pointer-events-auto opacity-70 ${className}`}
      style={{WebkitTouchCallout: 'none'}}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        e.stopPropagation();
        pointerId.current = e.pointerId;
        lastPos.current = {x: e.clientX, y: e.clientY};
        if (e.currentTarget.isConnected) {
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            // Ignore InvalidStateError
          }
        }
        touch.current.held[name] = true;
        touch.current.taps[name] = (touch.current.taps[name] ?? 0) + 1;
        showPressed(e.currentTarget, true);
      }}
      onPointerMove={(e) => {
        if (!allowLookDrag || e.pointerId !== pointerId.current) return;
        const dx = e.clientX - lastPos.current.x;
        const dy = e.clientY - lastPos.current.y;
        lastPos.current = {x: e.clientX, y: e.clientY};
        touch.current.lookDeltaX += dx;
        touch.current.lookDeltaY += dy;
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}>
      {children}
    </button>
  );
}

export function TapButton({
  touch,
  name,
  className = '',
  children,
}: {
  touch: React.MutableRefObject<TouchState>;
  name: string;
  className?: string;
  children?: React.ReactNode;
}) {
  const unpress = (e: React.PointerEvent<HTMLButtonElement>) =>
    showPressed(e.currentTarget, false);

  return (
    <button
      type="button"
      className={`touch-none select-none pointer-events-auto opacity-70 ${className}`}
      style={{WebkitTouchCallout: 'none'}}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        e.stopPropagation();
        if (e.currentTarget.isConnected) {
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            // Ignore InvalidStateError
          }
        }
        touch.current.taps[name] = (touch.current.taps[name] ?? 0) + 1;
        showPressed(e.currentTarget, true);
      }}
      onPointerUp={unpress}
      onPointerCancel={unpress}
      onLostPointerCapture={unpress}>
      {children}
    </button>
  );
}

/** Two-thumb FPS touch overlay rendered outside <Canvas> in App.tsx. */
export function TouchControls({
  touch,
  magAmmo,
  reserveAmmo,
  infiniteAmmo,
  reloading,
}: {
  touch: React.MutableRefObject<TouchState>;
  magAmmo: number;
  reserveAmmo: number;
  infiniteAmmo: boolean;
  reloading: boolean;
}) {
  return (
    <div className="absolute inset-0 z-30 pointer-events-none select-none">
      {/* Right-half look drag surface behind action buttons */}
      <LookPad touch={touch} />

      {/* Left thumb floating movement stick */}
      <FloatingStick
        touch={touch}
        radius={56}
        axis="xy"
        className="left-8 w-[calc(50%-40px)] max-w-[220px] h-[45%] max-h-[200px] min-h-[120px]"
        style={{bottom: 'calc(28px + env(safe-area-inset-bottom, 0px))'}}
      />

      {/* Right thumb action cluster (2 buttons: Reload Tap + Fire Hold w/ drag aim) */}
      <div
        className="absolute right-8 flex flex-wrap justify-end items-end gap-3 max-w-[calc(50%-40px)] z-10"
        style={{bottom: 'calc(28px + env(safe-area-inset-bottom, 0px))'}}>
        <TapButton
          touch={touch}
          name="reload"
          className="min-w-[56px] min-h-[56px] w-14 h-14 sm:w-16 sm:h-16 rounded-full border-2 border-amber-200 bg-slate-900/80 text-amber-100 flex flex-col items-center justify-center shadow-lg shrink-0">
          <span className="text-[11px] font-extrabold leading-none">
            {reloading ? '...' : 'ЗАРЯД'}
          </span>
          <span className="text-[10px] font-bold text-amber-300 mt-0.5 leading-none">
            {magAmmo}/{infiniteAmmo ? '∞' : reserveAmmo}
          </span>
        </TapButton>

        <HoldButton
          touch={touch}
          name="fire"
          allowLookDrag
          className="min-w-[64px] min-h-[64px] w-16 h-16 sm:w-20 sm:h-20 rounded-full border-2 border-rose-200 bg-red-600/85 text-white flex flex-col items-center justify-center shadow-xl shrink-0">
          <span className="text-xs sm:text-sm font-black tracking-wide leading-none">
            ОГОНЬ
          </span>
        </HoldButton>
      </div>
    </div>
  );
}
