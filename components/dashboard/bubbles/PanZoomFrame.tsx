"use client";

import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FocusEvent,
  type MouseEvent,
  type ReactNode,
} from "react";

import type { PanZoomControls, View } from "@/components/dashboard/bubbles/PanZoomEngine";

// A fixed-size window onto anything too big for its bubble. Wrap the big
// thing and it is fitted inside; a click (or tap) turns the window on in
// place, and then it zooms and drags like a whiteboard. It knows nothing about
// what is inside, so a new wide view needs no code of its own.
//
// The zooming and dragging is react-zoom-pan-pinch (MIT). It is loaded when
// someone reaches for a window, never with the page, and it is attached to the
// content already on screen, so opening a window remounts nothing.
//
// - Content that already fits is left alone: no window, no click needed.
// - Content too big to read when fitted starts at its top left, at a readable
//   size. (Starting a bracket on its final was tried: in a big one the final
//   stands alone in empty space.) "Fit" still shows the whole of it.
// - Off, a window takes no scroll and no swipe, so it never traps the page.
//   On, it takes both until Done, Escape, a click outside, or scrolling away.
// - A popup must be rendered OUTSIDE the window: `position: fixed` inside a
//   transformed parent is placed against that parent, not the screen.

const loadEngine = () => import("@/components/dashboard/bubbles/PanZoomEngine");
const Engine = lazy(loadEngine);

/** Below this the fitted text is too small to read. */
const READABLE_FIT = 0.45;
/** The size a window opens at when the whole of it would be unreadable. */
const START_SCALE = 0.7;
/** A click goes to the clicked spot at this size, or closer if already so. */
const OPEN_SCALE = 0.9;

const clamp = (n: number, low: number, high: number) => Math.min(Math.max(n, low), high);

/** Keep the content over the window: centered when smaller, no gap when larger. */
function place(scale: number, x: number, y: number, box: DOMRect | Size, content: Size): View {
  const w = content.width * scale;
  const h = content.height * scale;
  return {
    scale,
    x: w <= box.width ? (box.width - w) / 2 : clamp(x, box.width - w, 0),
    y: h <= box.height ? (box.height - h) / 2 : clamp(y, box.height - h, 0),
  };
}

type Size = { width: number; height: number };

export function PanZoomFrame({
  label,
  children,
}: {
  /** What is inside, for the button's name: "the bracket". */
  label: string;
  children: ReactNode;
}) {
  const frameRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const openRef = useRef<HTMLButtonElement>(null);
  const controls = useRef<PanZoomControls | null>(null);
  /** The view on screen while the window is off. */
  const current = useRef<View>({ scale: 1, x: 0, y: 0 });
  const [fits, setFits] = useState(true);
  const [fitScale, setFitScale] = useState(1);
  /** Set while the window is on: where it was, and where the click sends it. */
  const [active, setActive] = useState<{ from: View; to: View } | null>(null);
  const isActive = active !== null;

  const sizes = useCallback(() => {
    const view = viewRef.current;
    const content = contentRef.current;
    if (!view || !content) return null;
    // offset sizes ignore the transform, so these are the natural sizes.
    return {
      box: { width: view.clientWidth, height: view.clientHeight },
      content: { width: content.offsetWidth, height: content.offsetHeight },
    };
  }, []);

  // Fit the content, and again whenever it or the window changes size.
  useLayoutEffect(() => {
    const view = viewRef.current;
    const content = contentRef.current;
    if (!view || !content) return;

    const layout = () => {
      const now = sizes();
      if (!now || !now.box.width || !now.content.width) return;
      const { box, content: size } = now;
      const maxHeight = parseFloat(getComputedStyle(view).maxHeight) || box.height;
      const fit = Math.min(1, box.width / size.width, maxHeight / size.height);
      const whole = fit > 0.995;
      setFits(whole);
      setFitScale(fit);
      if (isActive) return;

      const readable = fit >= READABLE_FIT;
      const scale = whole ? 1 : readable ? fit : START_SCALE;
      const height = Math.min(maxHeight, Math.ceil(size.height * scale));
      view.style.height = `${height}px`;

      const next = place(scale, 0, 0, { width: box.width, height }, size);
      current.current = next;
      content.style.transform = whole
        ? "none"
        : `translate(${next.x}px, ${next.y}px) scale(${next.scale})`;
    };

    layout();
    const observer = new ResizeObserver(layout);
    observer.observe(view);
    observer.observe(content);
    return () => observer.disconnect();
  }, [isActive, sizes]);

  /** Turn the window on, heading for a point on screen (or staying put). */
  const open = useCallback(
    (point: { x: number; y: number } | null) => {
      const view = viewRef.current;
      const now = sizes();
      if (!view || !now) return;
      const from = current.current;
      let to = from;
      if (point) {
        const box = view.getBoundingClientRect();
        const scale = Math.max(from.scale, OPEN_SCALE);
        const px = point.x - box.left;
        const py = point.y - box.top;
        // The clicked spot comes to the middle of the window.
        to = place(
          scale,
          box.width / 2 - ((px - from.x) / from.scale) * scale,
          box.height / 2 - ((py - from.y) / from.scale) * scale,
          now.box,
          now.content,
        );
      }
      setActive({ from, to });
    },
    [sizes],
  );

  const close = useCallback((returnFocus: boolean) => {
    controls.current = null;
    setActive(null);
    if (returnFocus) requestAnimationFrame(() => openRef.current?.focus({ preventScroll: true }));
  }, []);

  // Ways out other than Done: Escape, a press outside, or scrolling past it.
  useEffect(() => {
    if (!isActive) return;
    const frame = frameRef.current;
    if (!frame) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) close(true);
    };
    const onPress = (event: PointerEvent) => {
      if (!frame.contains(event.target as Node)) close(false);
    };
    const seen = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) close(false);
    });
    seen.observe(frame);
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onPress, true);
    return () => {
      seen.disconnect();
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onPress, true);
    };
  }, [isActive, close]);

  const onOpenClick = (event: MouseEvent<HTMLButtonElement>) => {
    // A key press on the button reports no pointer position: open on the middle.
    const box = event.currentTarget.getBoundingClientRect();
    const keyed = event.detail === 0;
    open({
      x: keyed ? box.left + box.width / 2 : event.clientX,
      y: keyed ? box.top + box.height / 2 : event.clientY,
    });
    viewRef.current?.focus({ preventScroll: true });
  };

  // Tabbing to a link inside opens the window on that link.
  const onContentFocus = (event: FocusEvent<HTMLDivElement>) => {
    if (fits || isActive) return;
    const view = viewRef.current;
    if (view) view.scrollLeft = view.scrollTop = 0;
    const box = event.target.getBoundingClientRect();
    open({ x: box.left + box.width / 2, y: box.top + box.height / 2 });
  };

  const className = [
    "ff-pz",
    fits ? "ff-pz--fits" : "",
    isActive ? "ff-pz--on" : "",
  ].filter(Boolean).join(" ");

  return (
    <div className={className} ref={frameRef} onPointerEnter={fits ? undefined : loadEngine}>
      <div
        className="ff-pz__view"
        ref={viewRef}
        tabIndex={isActive ? 0 : -1}
        role="group"
        aria-label={isActive ? `${label}: arrow keys move, plus and minus zoom, Escape leaves` : label}
      >
        <div className="ff-pz__content" ref={contentRef} onFocus={onContentFocus}>
          {children}
        </div>
      </div>

      {!fits && !isActive ? (
        <button
          type="button"
          className="ff-pz__open"
          ref={openRef}
          aria-label={`Explore ${label}`}
          onClick={onOpenClick}
        >
          <span className="ff-pz__hint ff-pz__hint--mouse">Click to explore</span>
          <span className="ff-pz__hint ff-pz__hint--touch">Tap to explore</span>
        </button>
      ) : null}

      {active ? (
        <>
          <Suspense fallback={null}>
            <Engine
              view={viewRef}
              content={contentRef}
              from={active.from}
              to={active.to}
              fitScale={fitScale}
              onReady={(ready) => {
                controls.current = ready;
              }}
            />
          </Suspense>
          <div className="ff-pz__bar" role="toolbar" aria-label={`${label} controls`}>
            <button type="button" className="ff-pz__btn" aria-label="Zoom out" onClick={() => controls.current?.zoomOut()}>
              <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10h12" /></svg>
            </button>
            <button type="button" className="ff-pz__btn" aria-label="Zoom in" onClick={() => controls.current?.zoomIn()}>
              <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10h12M10 4v12" /></svg>
            </button>
            <button type="button" className="ff-pz__btn" onClick={() => controls.current?.fit()}>
              Fit
            </button>
            <button type="button" className="ff-pz__btn" onClick={() => close(true)}>
              Done
            </button>
          </div>
        </>
      ) : null}
    </div>
  );
}
