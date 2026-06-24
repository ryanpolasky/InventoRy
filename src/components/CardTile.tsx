"use client";

import { memo, useEffect, useRef, useState, type PointerEvent } from "react";
import type { GradedCard } from "@/lib/types";
import { styleFor } from "@/lib/grades";
import { dominantColor } from "@/lib/dominantColor";

const CARD_CORNER_RADIUS = "4.762% / 3.409%";
const CARD_IMAGE_CORNER_RADIUS = "5.35% / 3.85%";
const CARD_IMAGE_CLIP = `inset(0.7% round ${CARD_IMAGE_CORNER_RADIUS})`;

export function shouldRoundCardCorners(card: GradedCard): boolean {
  const family = `${card.franchise} ${card.category}`
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  return (
    card.itemType === "card" &&
    (family.includes("pokemon") ||
      family.includes("yu-gi-oh") ||
      family.includes("yugioh") ||
      family.includes("yu gi oh"))
  );
}

function MarqueeText({
  children,
  className = "",
}: {
  children: string;
  className?: string;
}) {
  return (
    <span className={`marquee-clip ${className}`} title={children}>
      <span className="marquee-track">{children}</span>
    </span>
  );
}

export function TileSlab({ card, style, isComic, bento = true, roundCardCorners, broken, src, imgRef, rotated, onImgLoad, onImgError, hoverColor, mx = "50%", my = "50%" }: any) {
  const comicBento = isComic && bento;
  return (
        <div
          className={`relative overflow-hidden rounded-[1.15rem] border border-white/20 p-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.4)]${
            comicBento ? " flex flex-1 flex-col" : ""
          } w-full h-full`}
          style={{
            background:
              "linear-gradient(155deg, rgba(255,255,255,0.22), rgba(255,255,255,0.1) 58%, rgba(255,255,255,0.16))",
          }}
        >
          <div
            className="mb-2 overflow-hidden rounded-[0.78rem] border shrink-0"
            style={{
              backgroundColor: style.body,
              borderColor: `${style.trim}55`,
              color: style.ink,
            }}
          >
            <div className="h-1.5 w-full" style={{ background: style.bar }} />
            <div className="flex items-center justify-between gap-2 px-2 py-1.5">
              <MarqueeText className="text-[8.5px] font-black uppercase tracking-[0.22em]">
                {card.company}
              </MarqueeText>
              <span
                className="shrink-0 text-[11px] font-black uppercase tracking-[0.08em]"
                style={{ color: style.glow }}
              >
                {card.gradeLabel}
              </span>
            </div>
          </div>

          <div
            className={`relative bg-white/[0.1] p-1.5 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.18)]${
              comicBento ? " flex flex-1 flex-col" : ""
            }`}
            style={{ borderRadius: roundCardCorners ? CARD_CORNER_RADIUS : "0.2rem" }}
          >
            <div
              className={`relative overflow-hidden ${comicBento ? "min-h-0 flex-1" : isComic ? "aspect-[13/20]" : "aspect-[5/7]"}`}
              style={{ borderRadius: roundCardCorners ? CARD_CORNER_RADIUS : "0.12rem" }}
            >
              {broken ? (
                <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 bg-gradient-to-br from-white/10 to-white/[0.02] p-3 text-center">
                  <span className="font-display text-sm font-semibold leading-tight text-bone/80">
                    {card.name}
                  </span>
                  <span className="font-mono text-[8px] uppercase tracking-[0.18em] text-mute/60">
                    cover scan pending
                  </span>
                </div>
              ) : (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img
                ref={imgRef}
                src={src}
                alt={`${card.name}, ${card.set}`}
                loading="lazy"
                decoding="async"
                onLoad={onImgLoad}
                onError={onImgError}
                className={
                  rotated
                    ? "absolute left-1/2 top-1/2 max-w-none object-contain"
                    : "block h-full w-full object-contain"
                }
                style={
                  roundCardCorners
                    ? {
                        borderRadius: CARD_IMAGE_CORNER_RADIUS,
                        clipPath: CARD_IMAGE_CLIP,
                        height: rotated ? "71.428%" : undefined,
                        transform: rotated
                          ? "translate(-50%, -50%) rotate(90deg) scale(1.018)"
                          : "scale(1.018)",
                        transformOrigin: "center",
                        width: rotated ? "140%" : undefined,
                      }
                    : {
                        borderRadius: "0px",
                        height: rotated ? "71.428%" : undefined,
                        transform: rotated ? "translate(-50%, -50%) rotate(90deg)" : undefined,
                        transformOrigin: "center",
                        width: rotated ? "140%" : undefined,
                      }
                }
                draggable={false}
              />
              )}

              {/* foil glint sweep on hover */}
              <div
                className="pointer-events-none absolute inset-0 z-20 [transform:translateX(-150%)] group-hover:animate-[glint_0.9s_ease-out]"
                style={{
                  background:
                    "linear-gradient(100deg, transparent 30%, rgba(103,232,249,0.35) 44%, rgba(167,139,250,0.45) 54%, rgba(244,114,182,0.32) 64%, transparent 76%)",
                }}
              />

              {/* cursor-tracking sheen */}
              <div
                className="pointer-events-none absolute inset-0 z-10 opacity-0 mix-blend-soft-light transition-opacity duration-300 group-hover:opacity-100"
                style={{
                  background:
                    `radial-gradient(150px 150px at ${mx} ${my}, rgba(255,255,255,0.55), transparent 60%)`,
                }}
              />

              {/* language badge for non-english cards */}
              {card.langCode !== "EN" && (
                <span className="pointer-events-none absolute left-2 top-2 z-30 rounded-md bg-void/85 px-1.5 py-0.5 text-[8.5px] font-bold uppercase tracking-wider text-iris2 ring-1 ring-iris2/40 backdrop-blur-sm">
                  {card.langCode}
                </span>
              )}
            </div>
          </div>
        </div>
  );
}

function CardTile({
  card,
  index,
  bento = true,
  onSelect,
}: {
  card: GradedCard;
  index: number;
  bento?: boolean;
  onSelect: (id: string, rect: DOMRect) => void;
}) {
  const style = styleFor(card.gradeType);
  const tiltRef = useRef<HTMLDivElement>(null);
  const slabRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const raf = useRef<number | null>(null);
  const [src, setSrc] = useState(card.image);
  const [accent, setAccent] = useState<string | null>(null);
  const [rotated, setRotated] = useState(false);
  const [broken, setBroken] = useState(false);

  // the hover outline/glow pulls from the card's own art when we can read it,
  // otherwise it falls back to the grade accent.
  const hoverColor = accent ?? style.glow;
  const roundCardCorners = shouldRoundCardCorners(card);
  // comics get a bento footprint in the *mixed* grid (a slab is ~2x a card each
  // way); when the grid is filtered to comics only they drop back to a normal
  // 1x1 tile (bento=false from the gallery).
  const isComic = card.itemType === "comic";
  const comicBento = isComic && bento;

  // pull the accent from the art once it's decoded. node-vibrant is async, so
  // guard against the src changing before it resolves. this covers the cached
  // case (already complete here); a fresh load is handled by onLoad below.
  useEffect(() => {
    const img = imgRef.current;
    setRotated(false);
    setBroken(false);
    if (!img?.complete || img.naturalWidth === 0) return;
    setRotated(img.naturalWidth > img.naturalHeight);
    let active = true;
    dominantColor(img).then((c) => {
      if (active && c) setAccent(c);
    });
    return () => {
      active = false;
    };
  }, [src]);

  // hand the visible art's screen rect to the modal so the slab can pull out
  // from exactly where this card sits on the shelf. strip the hover tilt/lift/
  // pop first, otherwise we'd measure the tilted, lifted, scaled projection
  // (which shifts with the cursor) and the pull would start from the wrong spot.
  function handleSelect() {
    const slab = slabRef.current;
    if (!slab) return;
    const tilt = tiltRef.current;
    const prev = tilt?.style.transform ?? "";
    if (tilt) tilt.style.transform = "none";
    const r = slab.getBoundingClientRect();
    if (tilt) tilt.style.transform = prev;
    onSelect(card.id, r);
  }

  function onMove(e: PointerEvent<HTMLButtonElement>) {
    const el = tiltRef.current;
    if (!el) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    if (raf.current) cancelAnimationFrame(raf.current);
    raf.current = requestAnimationFrame(() => {
      el.style.setProperty("--rx", `${(0.5 - py) * 8}deg`);
      el.style.setProperty("--ry", `${(px - 0.5) * 11}deg`);
      el.style.setProperty("--mx", `${px * 100}%`);
      el.style.setProperty("--my", `${py * 100}%`);
    });
  }

  function reset() {
    const el = tiltRef.current;
    if (!el) return;
    el.style.setProperty("--rx", "0deg");
    el.style.setProperty("--ry", "0deg");
  }

  return (
    <button
      onClick={handleSelect}
      onPointerMove={onMove}
      onPointerLeave={reset}
      style={{ ["--d" as string]: `${Math.min(index, 36) * 20}ms`, perspective: "1200px" }}
      className={`anim-rise group relative block w-full text-left outline-none${
        comicBento ? " col-span-2 row-span-2" : ""
      }`}
      aria-label={`Spin ${card.name}, ${card.gradeLabel}`}
    >
      {/* card-colored glow behind the slab on hover */}
      <div
        className="pointer-events-none absolute -inset-2 -z-10 rounded-3xl opacity-0 blur-2xl transition-opacity duration-500 group-hover:opacity-45"
        style={{ background: `radial-gradient(60% 55% at 50% 45%, ${hoverColor}, transparent 70%)` }}
      />

      <div
        ref={tiltRef}
        className={`relative rounded-[1.45rem] border border-white/5 bg-white/[0.03] p-1.5 shadow-[0_24px_70px_-38px_rgba(0,0,0,1)] backdrop-blur-sm transition-transform duration-300 ease-out will-change-transform group-hover:[--lift:-6px] group-hover:[--pop:1.035]${
          comicBento ? " flex h-full flex-col" : ""
        }`}
        style={{
          transform:
            "translateY(var(--lift,0px)) scale(var(--pop,1)) rotateX(var(--rx,0deg)) rotateY(var(--ry,0deg))",
        }}
      >
        {/* card-colored ring that lights up on hover */}
        <div
          className="pointer-events-none absolute inset-0 z-30 rounded-[1.45rem] opacity-0 transition-opacity duration-300 group-hover:opacity-100"
          style={{ boxShadow: `inset 0 0 0 1.5px ${hoverColor}` }}
        />

        {/* the card itself */}
        <div ref={slabRef} className="h-full">
          <TileSlab
            card={card}
            style={style}
            isComic={isComic}
            bento={bento}
            roundCardCorners={roundCardCorners}
            broken={broken}
            src={src}
            imgRef={imgRef}
            rotated={rotated}
            hoverColor={hoverColor}
            onImgLoad={(e: any) => {
              setRotated(e.currentTarget.naturalWidth > e.currentTarget.naturalHeight);
              dominantColor(e.currentTarget).then((c) => {
                if (c) setAccent(c);
              });
            }}
            onImgError={() => {
              setRotated(false);
              if (src !== card.imageRemote && card.imageRemote) setSrc(card.imageRemote);
              else setBroken(true);
            }}
            mx="var(--mx,50%)"
            my="var(--my,50%)"
          />
        </div>

        {/* caption: name, set + grade chip */}
        <div className="px-1 pt-2.5">
          <p className="text-[13px] font-semibold leading-tight text-bone">
            <MarqueeText>{card.name}</MarqueeText>
          </p>
          <div className="mt-1.5 flex items-center justify-between gap-2">
            <p className="min-w-0 flex-1 text-[9px] uppercase tracking-[0.14em] text-mute/70">
              <MarqueeText>{card.set}</MarqueeText>
            </p>
            <span
              className="shrink-0 rounded-full border px-1.5 py-0.5 text-[8.5px] font-bold uppercase tracking-[0.06em]"
              style={{
                color: style.glow,
                borderColor: `${style.glow}55`,
                background: `${style.glow}1f`,
              }}
            >
              {card.gradeLabel}
            </span>
          </div>
        </div>
      </div>
    </button>
  );
}

export default memo(
  CardTile,
  (prev, next) =>
    prev.card === next.card &&
    prev.bento === next.bento &&
    prev.onSelect === next.onSelect,
);
