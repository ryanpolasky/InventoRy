"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { MeshTransmissionMaterial, RoundedBox } from "@react-three/drei";
import {
  AdditiveBlending,
  BufferAttribute,
  CanvasTexture,
  Color,
  Shape,
  ShapeGeometry,
  TextureLoader,
  SRGBColorSpace,
  Vector4,
  type Group,
  type ShaderMaterial,
  type Texture,
} from "three";
import type { GradedCard } from "@/lib/types";
import { styleFor } from "@/lib/grades";
import { holoConfigFor, type HoloType, type HoloWindow } from "@/lib/holo";
import { makeFrontLabel, makeBackLabel, makeCardBack } from "@/lib/slabTextures";

// per-item-type slab geometry (arbitrary units). cards are psa-proportioned;
// comics use a taller cgc-style case: a bigger top label + a comic-ratio cover
// filling the rest. (comic numbers are tuned blind - easy to nudge.)
const GEO = {
  card: {
    w: 3.0, h: 4.62, d: 0.34,
    labelH: 0.78, labelScaleW: 0.9, labelScaleH: 0.82,
    artW: 2.46, artH: 3.42, artY: -0.33,
  },
  comic: {
    // taller case + art shifted up so the (tall, ~0.648-aspect) cover keeps its
    // size yet clears the bottom frost border instead of poking out the bottom.
    w: 3.04, h: 5.2, d: 0.38,
    labelH: 1.02, labelScaleW: 0.94, labelScaleH: 0.74,
    artW: 2.52, artH: 3.8, artY: -0.42,
  },
} as const;

// the acrylic case is the same CLEAR, glossy plastic for every grade - only the
// printed label is company-colored. the card + label are suspended in the MIDDLE
// of the slab so you read them through real plastic (like a graded slab). CASE_COLOR
// is the faint transmissive tint; CASE_BG is the near-dark "world" the transmission
// samples, so the clear margins read as see-through (the dark room behind) rather
// than a bright fill.
const CASE_COLOR = "#eef1f7";
const CASE_BG = new Color("#16161d");
// neutral light fallback while the card art loads (never a dark rectangle).
const CARD_PLACEHOLDER = "#e7e9f0";
const CARD_CORNER_RADIUS_TO_WIDTH = 3 / 63;

function shouldRoundCardCorners(card: GradedCard): boolean {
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

function makeRoundedPlaneGeometry(width: number, height: number, radius: number) {
  const halfW = width / 2;
  const halfH = height / 2;
  const r = Math.min(radius, halfW, halfH);
  const shape = new Shape();

  if (r <= 0) {
    shape.moveTo(-halfW, -halfH);
    shape.lineTo(halfW, -halfH);
    shape.lineTo(halfW, halfH);
    shape.lineTo(-halfW, halfH);
    shape.lineTo(-halfW, -halfH);
  } else {
    shape.moveTo(-halfW + r, -halfH);
    shape.lineTo(halfW - r, -halfH);
    shape.quadraticCurveTo(halfW, -halfH, halfW, -halfH + r);
    shape.lineTo(halfW, halfH - r);
    shape.quadraticCurveTo(halfW, halfH, halfW - r, halfH);
    shape.lineTo(-halfW + r, halfH);
    shape.quadraticCurveTo(-halfW, halfH, -halfW, halfH - r);
    shape.lineTo(-halfW, -halfH + r);
    shape.quadraticCurveTo(-halfW, -halfH, -halfW + r, -halfH);
  }

  const geometry = new ShapeGeometry(shape, 12);
  const positions = geometry.attributes.position;
  const uv = new Float32Array(positions.count * 2);
  for (let i = 0; i < positions.count; i += 1) {
    uv[i * 2] = (positions.getX(i) + halfW) / width;
    uv[i * 2 + 1] = (positions.getY(i) + halfH) / height;
  }
  geometry.setAttribute("uv", new BufferAttribute(uv, 2));
  return geometry;
}

function orientTexture(texture: Texture, targetAspect: number): Texture {
  const image = texture.image as HTMLImageElement | undefined;
  const sourceW = image?.naturalWidth || image?.width || 0;
  const sourceH = image?.naturalHeight || image?.height || 0;
  if (!image || sourceW <= sourceH) return texture;

  const rotated = document.createElement("canvas");
  rotated.width = sourceH;
  rotated.height = sourceW;
  const rotatedCtx = rotated.getContext("2d");
  if (!rotatedCtx) return texture;
  rotatedCtx.translate(rotated.width, 0);
  rotatedCtx.rotate(Math.PI / 2);
  rotatedCtx.drawImage(image, 0, 0, sourceW, sourceH);

  const canvas = document.createElement("canvas");
  canvas.width = 1200;
  canvas.height = Math.round(canvas.width / targetAspect);
  const ctx = canvas.getContext("2d");
  if (!ctx) return texture;
  const scale = Math.max(canvas.width / rotated.width, canvas.height / rotated.height);
  const drawW = rotated.width * scale;
  const drawH = rotated.height * scale;
  ctx.drawImage(
    rotated,
    (canvas.width - drawW) / 2,
    (canvas.height - drawH) / 2,
    drawW,
    drawH,
  );

  const oriented = new CanvasTexture(canvas);
  oriented.colorSpace = SRGBColorSpace;
  oriented.anisotropy = 8;
  oriented.needsUpdate = true;
  texture.dispose();
  return oriented;
}

// load an image (card front, or a comic's back cover), preferring the local copy
// and falling back to a remote url if the file hasn't been downloaded yet. when
// neither source is set it resolves null, so callers can fall back to procedural
// art (the slab's generated back).
function useImageTexture(src: string, remote: string, targetAspect: number): { texture: Texture | null; loading: boolean } {
  const [state, setState] = useState<{ texture: Texture | null; loading: boolean }>({
    texture: null,
    loading: !!(src || remote),
  });
  useEffect(() => {
    if (!src && !remote) {
      setState({ texture: null, loading: false });
      return;
    }
    setState((s) => ({ ...s, loading: true }));
    let dead = false;
    let made: Texture | null = null;
    const loader = new TextureLoader();
    loader.setCrossOrigin("anonymous");
    const apply = (t: Texture) => {
      if (dead) {
        t.dispose();
        return;
      }
      t.colorSpace = SRGBColorSpace;
      t.anisotropy = 16;
      const oriented = orientTexture(t, targetAspect);
      made = oriented;
      setState({ texture: oriented, loading: false });
    };
    const tryRemote = () => {
      if (remote) {
        loader.load(remote, apply, undefined, () => {
          if (!dead) setState({ texture: null, loading: false });
        });
      } else if (!dead) {
        setState({ texture: null, loading: false });
      }
    };
    if (src) loader.load(src, apply, undefined, tryRemote);
    else tryRemote();
    return () => {
      dead = true;
      if (made) made.dispose();
    };
  }, [src, remote, targetAspect]);
  return state;
}

const HOLO_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

// additive foil, a HYBRID holographic look: a full-spectrum diffraction rainbow
// that sweeps with view angle (like a real grating splitting light) is blended
// TOWARD the card's own colours so it harmonizes with the art, plus a fine
// 'cosmos' sparkle of twinkling flecks. the whole thing is gated by view tilt
// (near-invisible head-on, blooms as the slab turns). uType + uWindow restrict
// the foil to a region: 1 = whole card, 2 = the artwork window only, 3 = all but.
const HOLO_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uIntensity;
  uniform float uType;
  uniform vec4 uWindow; // (minX, minY, maxX, maxY) in uv space
  uniform sampler2D uMap;
  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;

  vec3 rgb2hsv(vec3 c) {
    vec4 K = vec4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
    vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
    vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
    float d = q.x - min(q.w, q.y);
    float e = 1.0e-10;
    return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + e)), d / (q.x + e), q.x);
  }
  vec3 hsv2rgb(vec3 c) {
    vec4 K = vec4(1.0, 2.0 / 3.0, 1.0 / 3.0, 3.0);
    vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
    return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y);
  }
  // full-spectrum rainbow (the diffraction prism) + a cheap value hash (sparkle).
  vec3 spectrum(float h) {
    h = fract(h);
    return clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0);
  }
  float hash21(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }

  void main() {
    // region mask (feathered) - which part of the card is foil.
    float e = 0.012;
    float fx = smoothstep(uWindow.x - e, uWindow.x + e, vUv.x) *
               (1.0 - smoothstep(uWindow.z - e, uWindow.z + e, vUv.x));
    float fy = smoothstep(uWindow.y - e, uWindow.y + e, vUv.y) *
               (1.0 - smoothstep(uWindow.w - e, uWindow.w + e, vUv.y));
    float inWin = fx * fy;
    float region = uType < 1.5 ? 1.0 : (uType < 2.5 ? inWin : 1.0 - inWin);
    if (region <= 0.002) discard;

    vec3 N = normalize(vWorldNormal);
    vec3 V = normalize(cameraPosition - vWorldPos);
    // how far the slab is tilted from face-on: 0 looking straight at it, toward 1
    // at grazing angles. the WHOLE foil is gated by this, so it's near-invisible
    // head-on and only blooms as you turn the slab (like real foil in the light).
    float tilt = 1.0 - clamp(dot(N, V), 0.0, 1.0);
    float flare = smoothstep(0.05, 0.42, tilt);
    float edge = pow(tilt, 3.0);

    // view tilt drives the shimmer shift.
    float slide = dot(vec2(V.x, V.y), vec2(0.7, 0.7));

    // broad interference bands: the sweeping body of the sheen.
    float b1 = sin((vUv.x + vUv.y) * 22.0 + slide * 18.0 + uTime * 0.6);
    float b2 = sin((vUv.x - vUv.y) * 30.0 - slide * 14.0 - uTime * 0.4);
    float bands = (b1 * 0.5 + 0.5) * (b2 * 0.5 + 0.5);

    // fine 'cosmos' sparkle: scattered flecks over a dense grid, sharpened so only
    // the brightest points glint, twinkling as the slab moves (view + time).
    vec2 cell = floor(vUv * vec2(150.0, 210.0));
    float hp = hash21(cell);
    float spark = pow(hp, 16.0) * (0.5 + 0.5 * sin(uTime * 2.5 + hp * 60.0 + slide * 28.0));

    vec3 art = texture2D(uMap, vUv).rgb;
    vec3 artHsv = rgb2hsv(art);

    // diffraction rainbow: a full spectrum that SWEEPS with view angle (slide) and
    // across the surface, the way a real grating splits light. the art's local hue
    // biases the phase, so the rainbow leans toward the card's palette.
    float hue = slide * 1.5
              + (vUv.x * 1.6 + vUv.y * 1.1)
              + bands * 0.35
              + artHsv.x * 0.45
              + uTime * 0.03;
    vec3 rainbow = spectrum(hue);

    // the 'hybrid': pull the prism toward the card's colours by blending it with a
    // bright tint of the art beneath, so the foil harmonizes with the artwork.
    vec3 artTint = hsv2rgb(vec3(artHsv.x, clamp(artHsv.y * 1.1 + 0.15, 0.0, 1.0), 1.0));
    vec3 foil = mix(rainbow, artTint, 0.32);
    foil = mix(foil, vec3(1.0), spark * 0.7); // flecks flash white-hot

    float lum = dot(art, vec3(0.299, 0.587, 0.114));
    float lumMask = mix(0.62, 1.0, lum); // keep dark borders from blowing out

    // gated by tilt: invisible head-on, blooms as you turn it. bands are the body,
    // spark adds twinkle, edge a grazing rim.
    float body = bands * 0.5 + 0.16;
    float strength = (body * flare + spark * 1.3 * flare + edge * 0.4) * region * lumMask * uIntensity;
    gl_FragColor = vec4(foil, clamp(strength, 0.0, 1.0));
  }
`;

function holoTypeCode(t: HoloType): number {
  return t === "full" ? 1 : t === "window" ? 2 : t === "reverse" ? 3 : 0;
}

// the editor stores the window top-left + size as fractions of the upright art;
// the card texture is flipped (top row at v=1), so convert to uv min/max here.
function windowToUv(w: HoloWindow): Vector4 {
  return new Vector4(w.x, 1 - (w.y + w.h), w.x + w.w, 1 - w.y);
}

function HoloFoil({
  geometry,
  map,
  position,
  type,
  holoWindow,
  intensity = 1.0,
}: {
  geometry: ShapeGeometry;
  map: Texture;
  position: [number, number, number];
  type: HoloType;
  holoWindow: HoloWindow;
  intensity?: number;
}) {
  const matRef = useRef<ShaderMaterial>(null);
  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uIntensity: { value: intensity },
      uType: { value: holoTypeCode(type) },
      uWindow: { value: windowToUv(holoWindow) },
      uMap: { value: map },
    }),
    [map, intensity, type, holoWindow],
  );
  useFrame((state) => {
    if (matRef.current) matRef.current.uniforms.uTime.value = state.clock.elapsedTime;
  });
  return (
    <mesh geometry={geometry} position={position}>
      <shaderMaterial
        ref={matRef}
        uniforms={uniforms}
        vertexShader={HOLO_VERT}
        fragmentShader={HOLO_FRAG}
        transparent
        depthWrite={false}
        blending={AdditiveBlending}
      />
    </mesh>
  );
}

export default function Slab({
  card,
  interactedRef,
  pulling = false,
  onLoaded,
}: {
  card: GradedCard;
  interactedRef?: { current: boolean };
  pulling?: boolean;
  onLoaded?: () => void;
}) {
  const style = styleFor(card.gradeType);
  const d = GEO[card.itemType] ?? GEO.card;
  const CASE_Z = d.d / 2;
  // card + label sit in the MIDDLE of the (now thicker) slab as a thin sandwich, so
  // there's real clear plastic in front of AND behind them - suspended, not stuck
  // to the surface.
  const FRONT_Z = 0.016;
  const BACK_Z = -0.016;
  const LABEL_Y = d.h / 2 - d.labelH / 2 - 0.07;
  // inner card-window frame: thin beveled bars around the card, centered in the
  // slab depth so the card reads as held in a pocket in the middle of the plastic.
  const ihw = d.artW / 2 + 0.03;
  const ihh = d.artH / 2 + 0.03;
  const ft = 0.04;
  const bars: { pos: [number, number, number]; args: [number, number, number] }[] = [
    { pos: [0, d.artY + ihh + ft / 2, 0], args: [ihw * 2 + ft * 2, ft, 0.06] },
    { pos: [0, d.artY - ihh - ft / 2, 0], args: [ihw * 2 + ft * 2, ft, 0.06] },
    { pos: [-(ihw + ft / 2), d.artY, 0], args: [ft, ihh * 2, 0.06] },
    { pos: [ihw + ft / 2, d.artY, 0], args: [ft, ihh * 2, 0.06] },
  ];
  // frosted perimeter frame that runs almost the FULL slab depth, so the slab's
  // EDGES read milky from the side instead of glassy-clear. inset from the rounded
  // corners and the front/back faces (thin clear lip). the border is kept NARROW so its
  // inner edge stays OUTSIDE the printed label - a wider border sits in front of the
  // label and hazes a band across its top (the artifacting near the top).
  const fbw = 0.08; // border width (stays clear of the label)
  const fdp = d.d - 0.04; // near-full depth
  const fox = d.w / 2 - 0.04;
  const foy = d.h / 2 - 0.04;
  const frost: { pos: [number, number, number]; args: [number, number, number] }[] = [
    { pos: [0, foy - fbw / 2, 0], args: [fox * 2, fbw, fdp] },
    { pos: [0, -(foy - fbw / 2), 0], args: [fox * 2, fbw, fdp] },
    { pos: [-(fox - fbw / 2), 0, 0], args: [fbw, foy * 2 - fbw * 2, fdp] },
    { pos: [fox - fbw / 2, 0, 0], args: [fbw, foy * 2 - fbw * 2, fdp] },
  ];
  const group = useRef<Group>(null);
  const born = useRef<number>(0);

  const { texture: cardTex, loading: cardLoading } = useImageTexture(
    card.image,
    card.imageRemote,
    d.artW / d.artH,
  );
  // comics carry a real reverse scan; everything else uses the procedural back.
  const { texture: backTex, loading: backLoading } = useImageTexture(
    card.imageBack ?? "",
    card.imageBackRemote ?? "",
    d.artW / d.artH,
  );

  useEffect(() => {
    if (!cardLoading && !backLoading) {
      onLoaded?.();
    }
  }, [cardLoading, backLoading, onLoaded]);
  const cardCornerRadius = shouldRoundCardCorners(card)
    ? d.artW * CARD_CORNER_RADIUS_TO_WIDTH
    : 0;
  const cardGeometry = useMemo(
    () => makeRoundedPlaneGeometry(d.artW, d.artH, cardCornerRadius),
    [cardCornerRadius, d.artH, d.artW],
  );
  const holoConfig = useMemo(() => holoConfigFor(card), [card]);

  const frontLabel = useMemo(
    () => makeFrontLabel(card, style, card.gradeType),
    [card, style],
  );
  const backLabel = useMemo(
    () => makeBackLabel(card, style, card.gradeType),
    [card, style],
  );
  const cardBack = useMemo(() => makeCardBack(style), [style]);

  // release canvas textures when the slab changes / unmounts.
  useEffect(
    () => () => {
      frontLabel.dispose();
      backLabel.dispose();
      cardBack.dispose();
      cardGeometry.dispose();
    },
    [frontLabel, backLabel, cardBack, cardGeometry],
  );

  // reset the entrance clock whenever the card changes (prev/next).
  useEffect(() => {
    born.current = 0;
  }, [card.id]);

  // gentle settle on open; idle is a capped back-and-forth tilt (never spins to
  // the back, since the front is the good side). the actual "pull off the shelf"
  // is the css morph on the canvas wrapper in InspectModal.
  useFrame((state) => {
    const g = group.current;
    if (!g) return;
    if (pulling) {
      born.current = 0;
      g.scale.setScalar(0.94);
      g.rotation.set(0, 0, 0);
      g.position.set(0, 0, 0);
      return;
    }
    if (born.current === 0) born.current = state.clock.elapsedTime;
    const t = Math.min((state.clock.elapsedTime - born.current) / 0.6, 1);
    const e = 1 - Math.pow(1 - t, 3);
    g.scale.setScalar(0.94 + 0.06 * e);
    // once the user grabs the slab (manual orbit), hand ALL rotation to
    // OrbitControls and ease the ambient tilt back to neutral so it doesn't fight
    // the manual spin. the front-lock is purely an ambient-state thing.
    if (interactedRef?.current) {
      g.rotation.y += (0 - g.rotation.y) * 0.12;
      g.rotation.x += (0 - g.rotation.x) * 0.12;
      g.position.y += (0 - g.position.y) * 0.12;
      return;
    }
    // rest near straight-on so the art reads clearly (and the holo doesn't wash it
    // out at glancing angles) - just a gentle ambient drift, not a big swing.
    g.rotation.y = Math.sin(state.clock.elapsedTime * 0.42) * 0.07 * e;
    g.rotation.x = Math.sin(state.clock.elapsedTime * 0.34) * 0.018 * e;
    g.position.y = Math.sin(state.clock.elapsedTime * 0.8) * 0.018 * e;
  });

  return (
    <group ref={group} scale={0.94}>
      {/* clear acrylic case - one THICK piece of glossy, see-through plastic for
          every grade (only the printed label is company-colored). the card + label
          are suspended in the MIDDLE, with real plastic in front of and behind them.
          parallax/depth is REAL: the card mesh is physically set back in Z from the
          front face, so rotating shows genuine offset. `thickness` here is kept LOW
          on purpose - high refraction smears the card (which lives in the transmission
          buffer) into a ghosted, fringed streak at grazing angles. margins stay
          see-through. */}
      <RoundedBox args={[d.w, d.h, d.d]} radius={0.07} smoothness={6}>
        <MeshTransmissionMaterial
          transmission={1}
          thickness={0.18}
          roughness={0.06}
          ior={1.34}
          chromaticAberration={0}
          anisotropicBlur={0}
          distortion={0}
          distortionScale={0}
          temporalDistortion={0}
          samples={6}
          resolution={1024}
          background={CASE_BG}
          color={CASE_COLOR}
          attenuationColor="#ffffff"
          attenuationDistance={12}
          clearcoat={1}
          clearcoatRoughness={0.06}
          envMapIntensity={0.45}
        />
      </RoundedBox>

      {/* milky interior - a TRANSLUCENT frosted shell (middle ground between a solid
          white fill and the clear, black-reading void): you still see into the plastic,
          but the uncovered areas read as a soft graded-slab body. two parts:
          (1) a thin full-face veil at the mid-plane frosts the front/back margins. it's
              inset to sit INSIDE the perimeter frame - where the two translucent layers
              overlapped they intersected and shimmered (the top artifacting);
          (2) a near-full-depth perimeter frame frosts the EDGES seen side-on, its border
              kept narrow so it never overlaps (and hazes) the label.
          both sit behind / clear of the opaque card, so the art is never veiled. */}
      <RoundedBox args={[d.w - 0.32, d.h - 0.32, 0.02]} radius={0.05} smoothness={4} position={[0, 0, 0]}>
        <meshStandardMaterial
          color="#eef1f7"
          roughness={0.85}
          metalness={0}
          transparent
          opacity={style.frost}
          depthWrite={false}
          emissive="#ffffff"
          emissiveIntensity={0.08}
          envMapIntensity={0.2}
        />
      </RoundedBox>
      {frost.map((f, i) => (
        <mesh key={`frost-${i}`} position={f.pos}>
          <boxGeometry args={f.args} />
          <meshStandardMaterial
            color="#eef1f7"
            roughness={0.85}
            metalness={0}
            transparent
            opacity={Math.min(style.frost * 1.24, 1)}
            depthWrite={false}
            emissive="#ffffff"
            emissiveIntensity={0.08}
            envMapIntensity={0.2}
          />
        </mesh>
      ))}

      {/* printed front label (suspended in the middle of the slab). its texture is
          fully opaque, so it needs no separate white backing box - that box used to
          z-fight this plane and ghost at grazing angles. */}
      <mesh position={[0, LABEL_Y, FRONT_Z]}>
        <planeGeometry args={[d.w * d.labelScaleW, d.labelH * d.labelScaleH]} />
        <meshStandardMaterial map={frontLabel} roughness={0.6} metalness={0} />
      </mesh>

      {/* the card, suspended in the middle of the slab. */}
      <mesh geometry={cardGeometry} position={[0, d.artY, FRONT_Z]}>
        {cardTex ? (
          // keyed so swapping in the texture builds a fresh material; otherwise
          // the placeholder's dark color lingers and multiplies the art to black.
          <meshPhysicalMaterial
            key="card-tex"
            map={cardTex}
            color="#ffffff"
            // self-lit a touch by its own art so it doesn't read dark through the
            // tinted acrylic (the holo used to mask this with its always-on sheen).
            emissive="#ffffff"
            emissiveMap={cardTex}
            emissiveIntensity={0.22}
            roughness={0.44}
            metalness={0.04}
            clearcoat={0.12}
            clearcoatRoughness={0.3}
            envMapIntensity={0.38}
          />
        ) : (
          <meshStandardMaterial key="card-empty" color={CARD_PLACEHOLDER} roughness={0.7} />
        )}
      </mesh>

      {/* holo foil: an additive sheen drawn from the art's own colours, masked to
          the card's foil region (full / artwork window / reverse). shifts as the
          slab is tilted (see HOLO_FRAG). sits a hair in front of the card so it
          layers on top without z-fighting. */}
      {holoConfig.type !== "none" && cardTex && (
        <HoloFoil
          geometry={cardGeometry}
          map={cardTex}
          position={[0, d.artY, FRONT_Z + 0.004]}
          type={holoConfig.type}
          holoWindow={holoConfig.window}
        />
      )}

      {/* inner chamber lip framing the card window (the recessed pocket the card
          is sealed into; seen through the clear front). */}
      {bars.map((b, i) => (
        <RoundedBox key={i} args={b.args} radius={0.01} smoothness={3} position={b.pos}>
          <meshPhysicalMaterial
            color="#dfe3ea"
            roughness={0.25}
            metalness={0}
            clearcoat={0.6}
            clearcoatRoughness={0.22}
            envMapIntensity={0.36}
          />
        </RoundedBox>
      ))}

      {/* back label + card back (rotated to read correctly from behind). */}
      <mesh position={[0, LABEL_Y, BACK_Z]} rotation={[0, Math.PI, 0]}>
        <planeGeometry args={[d.w * d.labelScaleW, d.labelH * d.labelScaleH]} />
        <meshStandardMaterial map={backLabel} roughness={0.7} metalness={0} />
      </mesh>
      <mesh geometry={cardGeometry} position={[0, d.artY, BACK_Z]} rotation={[0, Math.PI, 0]}>
        {backTex ? (
          // keyed so swapping in the real reverse scan builds a fresh material
          // (mirrors the front), otherwise the procedural back lingers.
          <meshPhysicalMaterial
            key="back-tex"
            map={backTex}
            color="#ffffff"
            // self-lit by its own scan exactly like the front (see card mesh), so
            // the comic back reads at the same brightness through the tinted acrylic
            // instead of going dark on the rear-lit side.
            emissive="#ffffff"
            emissiveMap={backTex}
            emissiveIntensity={0.22}
            roughness={0.44}
            metalness={0.04}
            clearcoat={0.12}
            clearcoatRoughness={0.3}
            envMapIntensity={0.38}
          />
        ) : (
          <meshStandardMaterial key="back-proc" map={cardBack} roughness={0.7} metalness={0.05} />
        )}
      </mesh>
    </group>
  );
}
