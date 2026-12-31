"use client";

import { useEffect, useLayoutEffect, type RefObject } from "react";
import { useZoomPanPinch, type ReactZoomPanPinchRef } from "react-zoom-pan-pinch";

export type View = { scale: number; x: number; y: number };
export type PanZoomControls = { zoomIn(): void; zoomOut(): void; fit(): void };

const MAX_SCALE = 32;
/** Shares of the current size: per pixel of wheel, and per button or key. */
const WHEEL_STEP = 0.002;
const BUTTON_STEP = 0.3;

/** Zoom and drag for an open PanZoomFrame. Draws nothing: the library is
    attached to the frame's own elements, so what is inside is never remounted.
    Its own file so the library loads only when a frame is opened. */
export default function PanZoomEngine({
  view,
  content,
  from,
  to,
  fitScale,
  onReady,
}: {
  view: RefObject<HTMLDivElement | null>;
  content: RefObject<HTMLDivElement | null>;
  from: View;
  to: View;
  fitScale: number;
  onReady: (controls: PanZoomControls) => void;
}) {
  const props = {
    initialScale: from.scale,
    initialPositionX: from.x,
    initialPositionY: from.y,
    minScale: Math.min(0.01, fitScale, from.scale),
    maxScale: MAX_SCALE,
    limitToBounds: false,
    disablePadding: true,
    centerZoomedOut: false,
    keyboard: { disabled: false, panStep: 80, zoomStep: from.scale * BUTTON_STEP },
    doubleClick: { step: 0.5 },
    // The library adds the same amount per step at any size, which from a
    // fitted 128-team bracket is four times larger in one wheel notch. Steps
    // here are a share of the size on screen.
    wheel: { step: from.scale * WHEEL_STEP },
    onTransform: (ref: ReactZoomPanPinchRef, state: { scale: number }) => {
      ref.instance.setup.wheel.step = state.scale * WHEEL_STEP;
      ref.instance.setup.keyboard.zoomStep = state.scale * BUTTON_STEP;
    },
    // With no pan bounds, momentum can fling the entire graph off screen.
    velocityAnimation: { disabled: true },
    onInit: (ref: ReactZoomPanPinchRef) => {
      onReady({
        zoomIn: () => void ref.zoomIn(ref.instance.state.scale * BUTTON_STEP),
        zoomOut: () => void ref.zoomOut(ref.instance.state.scale * BUTTON_STEP),
        fit: () => void ref.fitToView(),
      });
      const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (to !== from) void ref.setTransform(to.x, to.y, to.scale, still ? 0 : 260, "easeOut");
    },
  };

  // The hook attaches to whatever its refs hold in ITS layout effect, and
  // effects run in the order declared, so the frame's elements go in first.
  const refs: { current: ReturnType<typeof useZoomPanPinch> | null } = { current: null };
  useLayoutEffect(() => {
    if (!refs.current || !view.current || !content.current) return;
    refs.current.wrapperRef.current = view.current;
    refs.current.contentRef.current = content.current;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const engine = useZoomPanPinch(props);
  refs.current = engine;

  // A resized window can fit more or less: move the zoom-out limit with it.
  const { instance } = engine;
  useEffect(() => {
    instance.current.update({
      ...instance.current.props,
      minScale: Math.min(0.01, fitScale, from.scale),
    });
  }, [instance, fitScale, from.scale]);

  return null;
}
