"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import dynamic from "next/dynamic";
import { PerspectiveCamera, Vector3 } from "three";
import type { GradedCard } from "@/lib/types";
import { styleFor } from "@/lib/grades";

import { TileSlab, shouldRoundCardCorners } from "./CardTile";

// the webgl slab only loads once a card is opened, keeping the gallery light.
const SlabCanvas = dynamic(() => import("./SlabCanvas"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full w-full items-center justify-center">
      <span className="font-mono text-[10px] uppercase tracking-[0.3em] text-mute">
        loading slab…
      </span>
    </div>
  ),
});

// run the opening morph synchronously before paint so the very first painted
// frame already shows the slab small at the tile position (using useEffect here
// flashes the slab at full center for one frame, then snaps back to morph).
const useIsoLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

// the open/close morph projects the same camera/slab geometry used by the 3d scene,
// so the clicked tile maps to the visible slab instead of the full canvas.
const INITIAL_SLAB_SCALE = 0.94;
const CAMERA_Z = 11;
const CAMERA_FOV = 33;
const CAMERA_TARGET_Y = -0.2;
const SLAB_DIMS = {
  card: { w: 3, h: 4.62, d: 0.34 },
  comic: { w: 3.04, h: 5.2, d: 0.38 }, // keep in sync with GEO.comic in Slab.tsx
} as const;

function projectedSlabFrame(stage: DOMRect, itemType: GradedCard["itemType"]) {
  const d = SLAB_DIMS[itemType];
  const camera = new PerspectiveCamera(
    CAMERA_FOV,
    stage.width / stage.height,
    0.1,
    1000,
  );
  camera.position.set(0, 0, CAMERA_Z);
  camera.lookAt(0, CAMERA_TARGET_Y, 0);
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();

  const halfW = (d.w * INITIAL_SLAB_SCALE) / 2;
  const halfH = (d.h * INITIAL_SLAB_SCALE) / 2;
  // project just the z=0 card plane (the visible face), so the 2d proxy matches
  // the 3d card's on-screen size - the full box's near face projects larger and
  // would make the proxy pop a size when it cross-fades into the real slab.
  const points = [
    new Vector3(-halfW, -halfH, 0),
    new Vector3(halfW, -halfH, 0),
    new Vector3(-halfW, halfH, 0),
    new Vector3(halfW, halfH, 0),
  ].map((p) => p.project(camera));
  const xs = points.map((p) => stage.left + ((p.x + 1) / 2) * stage.width);
  const ys = points.map((p) => stage.top + ((1 - p.y) / 2) * stage.height);
  const left = Math.min(...xs);
  const right = Math.max(...xs);
  const top = Math.min(...ys);
  const bottom = Math.max(...ys);

  return {
    centerX: (left + right) / 2,
    centerY: (top + bottom) / 2,
    width: right - left,
    height: bottom - top,
  };
}

export default function InspectModal({
  card,
  originRect,
  hasPrev,
  hasNext,
  onClose,
  onPrev,
  onNext,
}: {
  card: GradedCard | null;
  originRect: DOMRect | null;
  hasPrev: boolean;
  hasNext: boolean;
  onClose: () => void;
  onPrev: () => void;
  onNext: () => void;
}) {
  // the clean 2d layer that actually animates (proxy card only - no webgl child,
  // so it stays a pure compositor layer and never stutters under main-thread load).
  const stageRef = useRef<HTMLDivElement>(null);
  // the non-animated 3d layer that cross-fades in once the slab has loaded.
  const threeRef = useRef<HTMLDivElement>(null);
  // an untransformed reference for measuring the projected slab box (stageRef
  // itself gets transformed by the pull, so measuring it would be wrong).
  const containerRef = useRef<HTMLDivElement>(null);
  const prevCardId = useRef<string | null>(null);
  const [hasOpened, setHasOpened] = useState(false);
  const [closing, setClosing] = useState(false);
  const [pulling, setPulling] = useState(false);
  const [ready, setReady] = useState(false);
  const [mountCanvas, setMountCanvas] = useState(false);
  // the projected slab face, in stage-relative px, used to size + place the proxy
  // exactly where the real 3d card renders.
  const [slabBox, setSlabBox] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  // landscape scans are rotated upright to fill the portrait slab (matching the
  // gallery tile + the 3d slab's orientTexture); track it so the pull-out proxy
  // doesn't flash sideways before the webgl slab fades in.
  const [proxyRotated, setProxyRotated] = useState(false);

  if (card?.id !== prevCardId.current) {
    prevCardId.current = card?.id ?? null;
    if (card) {
      // a fresh card (open or prev/next) isn't loaded yet; show the proxy until
      // the webgl slab reports back. (React applies this before the next paint.)
      setReady(false);
    }
  }

  const handleLoaded = useCallback(() => {
    setReady(true);
  }, []);

  // measure where the 3d card projects on screen, so the proxy sits right on top
  // of it. uses the untransformed container, and re-measures on resize.
  useIsoLayoutEffect(() => {
    if (!card) return;
    const measure = () => {
      const el = containerRef.current;
      if (!el) return;
      const s = el.getBoundingClientRect();
      if (s.height === 0) return;
      const slab = projectedSlabFrame(s, card.itemType ?? "card");
      setSlabBox({
        left: slab.centerX - s.left,
        top: slab.centerY - s.top,
        width: slab.width,
        height: slab.height,
      });
    };
    measure();
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [card]);

  // probe the scan's aspect (warm in cache from the gallery tile) so the proxy is
  // rotated upright exactly like the gallery tile + the loaded 3d slab.
  useIsoLayoutEffect(() => {
    setProxyRotated(false);
    if (!card?.image) return;
    const probe = new Image();
    probe.src = card.image;
    const check = () => {
      if (probe.naturalWidth > 0) setProxyRotated(probe.naturalWidth > probe.naturalHeight);
    };
    if (probe.complete) check();
    else probe.onload = check;
    return () => {
      probe.onload = null;
    };
  }, [card]);

  // transform-only keyframes for the proxy: tile -> pulled-toward-you -> settled.
  // opacity is handled separately (via the cross-fade) so the running fill doesn't
  // fight the fade, and there are no filter keyframes (keeps it on the compositor).
  const morphFrames = useCallback((reverse: boolean): Keyframe[] | null => {
    const el = containerRef.current;
    const r = originRect;
    if (!el || !r) return null;
    const s = el.getBoundingClientRect();
    if (s.height === 0) return null;
    const slab = projectedSlabFrame(s, card?.itemType ?? "card");
    const scale = Math.max(
      0.12,
      Math.min(0.72, Math.min(r.width / slab.width, r.height / slab.height)),
    );
    const dx = r.left + r.width / 2 - slab.centerX;
    const dy = r.top + r.height / 2 - slab.centerY;
    const twist = dx < 0 ? -2.25 : 2.25;
    const transformOrigin = `${slab.centerX - s.left}px ${slab.centerY - s.top}px`;
    // "in the list": small, sitting at the tile, lined up with the shelf slab.
    const shelf: Keyframe = {
      transformOrigin,
      transform: `perspective(1200px) translate3d(${dx}px, ${dy}px, 0px) scale(${scale}) rotateX(0deg) rotateY(0deg) rotateZ(0deg)`,
      easing: "cubic-bezier(0.18, 0.78, 0.2, 1)",
    };
    // "yanked out": pulled toward the viewer, overshooting slightly before it
    // settles flat and centered, the physical grab.
    const pulled: Keyframe = {
      transformOrigin,
      transform: `perspective(1200px) translate3d(${dx * 0.24}px, ${dy * 0.2}px, 90px) scale(${scale + (1 - scale) * 0.72}) rotateX(-5deg) rotateY(${-twist * 0.55}deg) rotateZ(${-twist * 0.2}deg)`,
      offset: 0.42,
      easing: "cubic-bezier(0.16, 0.86, 0.2, 1)",
    };
    const catchFrame: Keyframe = {
      transformOrigin,
      transform: "perspective(1200px) translate3d(0px, 0px, 24px) scale(1.025) rotateX(1.2deg) rotateY(0deg) rotateZ(0deg)",
      offset: 0.78,
      easing: "cubic-bezier(0.28, 0, 0.2, 1)",
    };
    const settled: Keyframe = {
      transformOrigin,
      transform: "perspective(1200px) translate3d(0px, 0px, 0px) scale(1) rotateX(0deg) rotateY(0deg) rotateZ(0deg)",
    };
    return reverse ? [settled, shelf] : [shelf, pulled, catchFrame, settled];
  }, [card?.itemType, originRect]);

  const reducedMotion = useCallback(() => {
    return typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }, []);

  // pull the slab off the shelf the moment the modal opens (not on prev/next).
  // the pull runs entirely on the cheap proxy; the heavy webgl slab is mounted a
  // couple frames later so it loads *while* the proxy glides, then cross-fades in.
  useIsoLayoutEffect(() => {
    if (!card) {
      setHasOpened(false);
      setMountCanvas(false);
      setPulling(false);
      return;
    }
    if (hasOpened) return;
    setHasOpened(true);
    setClosing(false);

    if (reducedMotion()) {
      setPulling(false);
      setMountCanvas(true);
      return;
    }
    const stage = stageRef.current;
    const frames = morphFrames(false);
    if (!stage || !frames) {
      setPulling(false);
      setMountCanvas(true);
      return;
    }
    setPulling(true);
    const anim = stage.animate(frames, {
      duration: 560,
      easing: "linear", // per-keyframe easings drive the pull + settle
      fill: "both",
    });
    // keep ALL heavy webgl work (context init, shader compile, texture upload) off
    // the main thread until the pull is done - otherwise the gpu contention hitches
    // the glide. the proxy is static + settled while the slab loads, then they
    // cross-fade. the front image is already warm in cache from the gallery tile.
    anim.onfinish = () => {
      setPulling(false);
      setMountCanvas(true);
    };
  }, [card, hasOpened, morphFrames, reducedMotion]);

  // reverse the morph back into the shelf, then let the parent unmount us. swap
  // to the proxy instantly (the 3d layer can't animate smoothly) and retract it.
  const requestClose = useCallback(() => {
    const stage = stageRef.current;
    const frames = stage ? morphFrames(true) : null;
    if (!stage || !frames || reducedMotion()) {
      onClose();
      return;
    }
    setClosing(true);
    // crisp hand-off: hide the 3d layer and reveal the proxy with no transition,
    // so the thing that retracts is the cheap proxy, exactly where the slab was.
    if (threeRef.current) {
      threeRef.current.style.transition = "none";
      threeRef.current.style.opacity = "0";
    }
    stage.style.transition = "none";
    stage.style.opacity = "1";
    const anim = stage.animate(frames, {
      duration: 280,
      easing: "cubic-bezier(0.5, 0, 0.78, 0.2)", // accelerate it back into the list
      fill: "forwards",
    });
    anim.onfinish = () => onClose();
    anim.oncancel = () => onClose();
  }, [morphFrames, onClose, reducedMotion]);

  // proxy is visible whenever the real slab isn't (during the pull, while loading,
  // and during close); they cross-fade once the slab is loaded and settled.
  const show3d = ready && !pulling && !closing;
  // full-screen backdrop-filters are re-evaluated every frame, so only turn them on
  // once the slab is at rest - never during the pull/close glide.
  const heavyGlass = !pulling && !closing;

  useEffect(() => {
    if (!card) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") requestClose();
      else if (e.key === "ArrowLeft" && hasPrev) onPrev();
      else if (e.key === "ArrowRight" && hasNext) onNext();
    };
    window.addEventListener("keydown", onKey);
    // lock the page scroll WITHOUT the grid jumping sideways: hiding the body
    // scrollbar frees its width, so pad the body by exactly that much to keep the
    // layout (grid, header, sticky controls) pinned in place. restored on close.
    const body = document.body;
    const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;
    const prevOverflow = body.style.overflow;
    const prevPaddingRight = body.style.paddingRight;
    body.style.overflow = "hidden";
    if (scrollbarWidth > 0) {
      const basePad = parseFloat(getComputedStyle(body).paddingRight) || 0;
      body.style.paddingRight = `${basePad + scrollbarWidth}px`;
    }
    return () => {
      window.removeEventListener("keydown", onKey);
      body.style.overflow = prevOverflow;
      body.style.paddingRight = prevPaddingRight;
    };
  }, [card, hasPrev, hasNext, onPrev, onNext, requestClose]);

  if (!card) return null;
  const style = styleFor(card.gradeType);

  return (
    <div
      className={`fixed inset-0 z-50 flex flex-col bg-void/90 transition-opacity duration-300 lg:flex-row ${
        heavyGlass ? "backdrop-blur-md" : ""
      } ${closing ? "opacity-0" : "anim-fade"}`}
      onClick={requestClose}
    >
      {/* soft grade aura behind the slab */}
      <div
        className="pointer-events-none absolute left-1/2 top-[38%] h-[56vmin] w-[56vmin] -translate-x-1/2 -translate-y-1/2 rounded-full opacity-30 blur-[130px]"
        style={{ background: style.glow }}
      />

      {/* close */}
      <button
        onClick={(e) => {
          e.stopPropagation();
          requestClose();
        }}
        aria-label="Close"
        className="absolute right-4 top-4 z-30 flex h-10 w-10 items-center justify-center rounded-full border border-white/10 bg-white/5 text-mute backdrop-blur-md transition-colors hover:border-white/20 hover:bg-white/10 hover:text-bone"
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
          <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      </button>

      {/* prev / next */}
      <NavArrow dir="prev" show={hasPrev} onClick={onPrev} />
      <NavArrow dir="next" show={hasNext} onClick={onNext} />

      {/* stage: the proxy morphs out of the clicked tile, then the real slab fades in */}
      <div
        ref={containerRef}
        className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="pointer-events-none absolute left-1/2 top-1/2 h-[76vmin] w-[76vmin] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(circle,rgba(132,160,255,0.14),transparent_66%)] blur-2xl" />

        {/* real 3d slab - never animated by the pull; just cross-fades in once loaded */}
        <div
          ref={threeRef}
          className="absolute inset-0 z-10 drop-shadow-[0_44px_110px_rgba(0,0,0,0.72)]"
          style={{
            opacity: show3d ? 1 : 0,
            transition: "opacity 420ms ease",
          }}
        >
          {mountCanvas && <SlabCanvas card={card} onLoaded={handleLoaded} />}
        </div>

        {/* proxy layer - the ONLY thing the WAAPI pull transforms (clean compositor
            layer: a flat card, no webgl child). it sits exactly over the 3d card. */}
        <div
          ref={stageRef}
          className="pointer-events-none absolute inset-0 z-20 will-change-transform"
          style={{
            opacity: show3d ? 0 : 1,
            transition: "opacity 240ms ease",
          }}
        >
          {slabBox && (
            <div
              className="absolute rounded-[1.15rem] shadow-[0_22px_55px_-18px_rgba(0,0,0,0.85)]"
              style={{
                left: `${slabBox.left}px`,
                top: `${slabBox.top}px`,
                width: `${slabBox.width}px`,
                height: `${slabBox.height}px`,
                transform: "translate(-50%, -50%)",
              }}
            >
              <TileSlab
                card={card}
                style={style}
                isComic={card.itemType === "comic"}
                roundCardCorners={shouldRoundCardCorners(card)}
                src={card.image}
                rotated={proxyRotated}
                hoverColor="transparent"
              />
            </div>
          )}
        </div>

        <p className="pointer-events-none absolute bottom-4 left-1/2 z-30 -translate-x-1/2 font-mono text-[9px] uppercase tracking-[0.3em] text-mute/60">
          drag to turn · scroll to zoom
        </p>
      </div>

      {/* dossier */}
      <aside
        className={`anim-modal relative z-10 flex max-h-[46vh] w-full shrink-0 flex-col gap-7 overflow-y-auto border-t border-white/10 bg-ink/90 p-7 sm:p-8 lg:max-h-none lg:w-[380px] lg:border-l lg:border-t-0 ${
          heavyGlass ? "backdrop-blur-2xl" : ""
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.26em] text-mute">
            {[card.franchise, card.rarity].filter(Boolean).join("  /  ") || "Collectible"}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <h2 className="font-display text-[2rem] font-bold leading-[1.04] tracking-[-0.01em] text-bone">
              {card.name}
            </h2>
            {card.langCode !== "EN" && (
              <span className="shrink-0 rounded-md border border-iris2/40 bg-iris2/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-iris2">
                {card.langCode}
              </span>
            )}
          </div>
          <p className="mt-2 text-sm text-mute">{card.set}</p>
        </div>

        {/* grade plate */}
        <div
          className="flex items-center justify-between rounded-xl border px-4 py-3.5"
          style={{ borderColor: `${style.glow}44`, background: `${style.glow}10` }}
        >
          <div>
            <p className="font-mono text-[9px] uppercase tracking-[0.26em] text-mute">
              Grade
            </p>
            <p
              className="mt-1.5 font-display text-2xl font-semibold leading-none"
              style={{ color: style.glow }}
            >
              {card.gradeLabel}
            </p>
          </div>
          {card.gradeWord && (
            <span
              className="rounded-md px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-wider"
              style={{ backgroundColor: style.bar, color: style.barText }}
            >
              {card.gradeWord}
            </span>
          )}
        </div>

        {/* spec table */}
        <dl className="grid grid-cols-2 gap-x-4 gap-y-4">
          <Spec label="Set" value={card.set} wide />
          <Spec label="Number" value={card.number || "-"} />
          <Spec label="Rarity" value={card.rarity || "-"} />
          <Spec label="Variant" value={card.subType || "-"} />
          <Spec label="Franchise" value={card.franchise || "-"} />
          <Spec label="Language" value={card.language || "-"} />
        </dl>

        {card.imageRemote && (
          <a
            href={card.imageRemote}
            target="_blank"
            rel="noreferrer"
            className="mt-auto inline-flex w-fit items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.22em] text-mute underline-offset-4 transition-colors hover:text-bone hover:underline"
          >
            view hi-res scan
            <span aria-hidden>&#8599;</span>
          </a>
        )}
      </aside>
    </div>
  );
}

function NavArrow({
  dir,
  show,
  onClick,
}: {
  dir: "prev" | "next";
  show: boolean;
  onClick: () => void;
}) {
  const isPrev = dir === "prev";
  return (
    <button
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      disabled={!show}
      aria-label={isPrev ? "Previous slab" : "Next slab"}
      className={`absolute top-1/2 z-20 hidden h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full border border-white/10 bg-white/5 text-mute backdrop-blur-md transition-all hover:border-white/20 hover:bg-white/10 hover:text-bone disabled:pointer-events-none disabled:opacity-0 sm:flex ${
        isPrev ? "left-4" : "right-4"
      }`}
    >
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
        <path
          d={isPrev ? "M15 6l-6 6 6 6" : "M9 6l6 6-6 6"}
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}

function Spec({
  label,
  value,
  wide,
  mono,
}: {
  label: string;
  value: string;
  wide?: boolean;
  mono?: boolean;
}) {
  return (
    <div className={wide ? "col-span-2" : ""}>
      <dt className="font-mono text-[9px] uppercase tracking-[0.22em] text-mute">
        {label}
      </dt>
      <dd className={`mt-1 text-sm text-bone ${mono ? "font-mono text-xs" : ""}`}>
        {value}
      </dd>
    </div>
  );
}
