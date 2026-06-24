"use client";

import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type ReactNode,
} from "react";
import type { GradedCard } from "@/lib/types";
import { holoTypeFor, type HoloType } from "@/lib/holo";

// keep in sync with LANG_CODE in the /api/admin/*-collectible routes + prepare.
const LANGUAGES = [
  "English",
  "Japanese",
  "Korean",
  "Chinese",
  "German",
  "French",
  "Italian",
  "Spanish",
];
const FRANCHISES = [
  "Pokémon",
  "Yu-Gi-Oh!",
  "One Piece",
  "Dragon Ball",
  "Lorcana",
  "Riftbound",
  "Marvel",
  "Comics",
  "Other",
];
const COMPANIES = ["PSA", "CGC", "BGS", "SGC"];
const GRADE_TYPE_OPTIONS = [
  { value: "", label: "Auto (from company)" },
  { value: "psa", label: "PSA" },
  { value: "cgc_blue", label: "CGC blue" },
  { value: "cgc_black", label: "CGC black (white)" },
  { value: "cgc_pristine", label: "CGC black - Pristine 10 (gold)" },
  { value: "bgs", label: "BGS" },
  { value: "sgc", label: "SGC" },
  { value: "generic", label: "Generic" },
];
// foil layout (cards only). "" = auto: fall back to the rarity heuristic. these
// mirror /admin/holo so a card can be marked the moment it's added.
const HOLO_TYPE_OPTIONS: { value: "" | HoloType; label: string }[] = [
  { value: "", label: "Auto (from rarity)" },
  { value: "full", label: "Full art" },
  { value: "window", label: "Window" },
  { value: "reverse", label: "Reverse" },
  { value: "none", label: "None (matte)" },
];

type Msg = { kind: "ok" | "err"; text: string };

export default function CollectibleEditor({
  pw,
  item,
  onSaved,
}: {
  pw: string;
  item: GradedCard | null; // null => create a brand-new collectible
  onSaved?: (id: string) => void;
}) {
  const editing = !!item;

  const [itemType, setItemType] = useState<"comic" | "card">("comic");
  const [name, setName] = useState("");
  const [series, setSeries] = useState("");
  const [number, setNumber] = useState("");
  const [franchise, setFranchise] = useState("Comics");
  const [rarity, setRarity] = useState("");
  const [variant, setVariant] = useState(""); // stored as subType
  const [company, setCompany] = useState("CGC");
  const [gradeNumber, setGradeNumber] = useState("");
  const [gradeWord, setGradeWord] = useState("");
  const [gradeType, setGradeType] = useState("");
  const [language, setLanguage] = useState("English");
  const [price, setPrice] = useState("");
  const [cert, setCert] = useState("");
  // foil layout override (cards only). "" = auto (use the rarity heuristic).
  const [holoType, setHoloType] = useState<"" | HoloType>("");
  const [holoOverrides, setHoloOverrides] = useState<Record<string, { type?: string }>>({});

  const [front, setFront] = useState<File | null>(null);
  const [back, setBack] = useState<File | null>(null);
  const [frontUrl, setFrontUrl] = useState<string | null>(null);
  const [backUrl, setBackUrl] = useState<string | null>(null);
  const [ver, setVer] = useState(0); // cache-bust the current art after a replace

  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg | null>(null);

  const seriesRef = useRef<HTMLInputElement>(null);
  const canBack = itemType === "comic";
  // the heuristic guess shown next to "Auto" so you know what auto resolves to.
  const holoHeuristic = holoTypeFor({ itemType, subType: variant, rarity });

  // load the selected item's fields (or reset to blanks for a new one). prices
  // are never shipped to the client, so price stays blank - on edit, blank means
  // "leave the current price untouched".
  useEffect(() => {
    setMsg(null);
    setFront(null);
    setBack(null);
    setPrice("");
    setVer(0);
    if (item) {
      setItemType(item.itemType === "card" ? "card" : "comic");
      setName(item.name ?? "");
      setSeries(item.set ?? "");
      setNumber(item.number ?? "");
      setFranchise(item.franchise || "Other");
      setRarity(item.rarity ?? "");
      setVariant(item.subType ?? "");
      setCompany((item.company || "CGC").toUpperCase());
      setGradeNumber(item.gradeNumber ?? "");
      setGradeWord(item.gradeWord ?? "");
      setGradeType(item.gradeType ?? "");
      setLanguage(item.language || "English");
      setCert(item.cert ?? "");
    } else {
      setItemType("comic");
      setName("");
      setSeries("");
      setNumber("");
      setFranchise("Comics");
      setRarity("");
      setVariant("");
      setCompany("CGC");
      setGradeNumber("");
      setGradeWord("");
      setGradeType("");
      setLanguage("English");
      setCert("");
    }
  }, [item]);

  // object-url lifecycle for the chosen-file thumbnails.
  useEffect(() => {
    if (!front) return setFrontUrl(null);
    const u = URL.createObjectURL(front);
    setFrontUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [front]);
  useEffect(() => {
    if (!back) return setBackUrl(null);
    const u = URL.createObjectURL(back);
    setBackUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [back]);
  // a card has no separate back face - drop any chosen back when switching.
  useEffect(() => {
    if (!canBack && back) setBack(null);
  }, [canBack, back]);

  // load the saved holo overrides once (same source as /admin/holo) so the
  // selector can prefill the current foil layout when editing a card.
  useEffect(() => {
    let live = true;
    fetch("/api/admin/holo-bounds")
      .then((r) => r.json())
      .then((d: { bounds?: Record<string, { type?: string }> }) => {
        if (live && d.bounds) setHoloOverrides(d.bounds);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  // prefill the foil selector from the saved override for this card ("" = auto).
  useEffect(() => {
    const t = item ? holoOverrides[item.id]?.type : undefined;
    setHoloType(
      t === "full" || t === "window" || t === "reverse" || t === "none" ? t : "",
    );
  }, [item, holoOverrides]);

  // insert the " · " separator at the caret (company · year), the quick button.
  function insertDot() {
    const el = seriesRef.current;
    if (!el) {
      setSeries((s) => `${s} · `);
      return;
    }
    const start = el.selectionStart ?? series.length;
    const end = el.selectionEnd ?? series.length;
    setSeries(series.slice(0, start) + " · " + series.slice(end));
    requestAnimationFrame(() => {
      el.focus();
      const pos = start + 3;
      el.setSelectionRange(pos, pos);
    });
  }

  async function uploadImage(id: string, side: "front" | "back", file: File) {
    const body = new FormData();
    body.set("password", pw);
    body.set("id", id);
    body.set("side", side);
    body.set("file", file);
    const res = await fetch("/api/admin/upload", { method: "POST", body });
    const data = (await res.json()) as { ok?: boolean; error?: string };
    if (!res.ok || !data.ok) throw new Error(data.error || `Image upload failed (${res.status}).`);
  }

  // keep the local override map in sync after a save so re-selecting the item
  // (without a full reload) still reflects the foil layout just chosen.
  function rememberHolo(id: string) {
    setHoloOverrides((o) => {
      const next = { ...o };
      if (itemType === "card" && holoType) next[id] = { ...next[id], type: holoType };
      else if (next[id]) {
        const e = { ...next[id] };
        delete e.type;
        next[id] = e;
      }
      return next;
    });
  }

  async function save() {
    if (!pw) return setMsg({ kind: "err", text: "Enter the admin password first." });
    if (!name.trim()) return setMsg({ kind: "err", text: "Name is required." });
    if (!editing && !front) return setMsg({ kind: "err", text: "A front image is required." });

    setBusy(true);
    setMsg(null);
    try {
      if (editing && item) {
        const res = await fetch("/api/admin/update-collectible", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            password: pw,
            id: item.id,
            itemType,
            name: name.trim(),
            series: series.trim(),
            number: number.trim(),
            franchise: franchise.trim(),
            rarity: rarity.trim(),
            subType: variant.trim(),
            company: company.trim(),
            gradeNumber: gradeNumber.trim(),
            gradeWord: gradeWord.trim(),
            gradeType,
            language,
            cert: cert.trim(),
            holoType: itemType === "card" ? holoType : "",
            ...(price.trim() ? { price: price.trim() } : {}),
          }),
        });
        const data = (await res.json()) as { ok?: boolean; name?: string; error?: string };
        if (!res.ok || !data.ok) {
          setMsg({ kind: "err", text: data.error || `Save failed (${res.status}).` });
          return;
        }
        const replaced: string[] = [];
        if (front) {
          await uploadImage(item.id, "front", front);
          replaced.push("front");
        }
        if (back && canBack) {
          await uploadImage(item.id, "back", back);
          replaced.push("back");
        }
        setFront(null);
        setBack(null);
        if (replaced.length) setVer(Date.now());
        rememberHolo(item.id);
        setMsg({
          kind: "ok",
          text: `Saved ${data.name ?? name}${
            replaced.length ? ` (replaced ${replaced.join(" + ")})` : ""
          }. Reload the gallery to see it.`,
        });
        onSaved?.(item.id);
      } else {
        const body = new FormData();
        body.set("password", pw);
        body.set("itemType", itemType);
        body.set("name", name.trim());
        body.set("series", series.trim());
        body.set("number", number.trim());
        body.set("franchise", franchise.trim());
        body.set("rarity", rarity.trim());
        body.set("subType", variant.trim());
        body.set("company", company.trim());
        body.set("gradeNumber", gradeNumber.trim());
        body.set("gradeWord", gradeWord.trim());
        body.set("gradeType", gradeType);
        body.set("language", language);
        body.set("price", price.trim());
        body.set("cert", cert.trim());
        body.set("holoType", itemType === "card" ? holoType : "");
        if (front) body.set("front", front);
        if (back && canBack) body.set("back", back);
        const res = await fetch("/api/admin/add-collectible", { method: "POST", body });
        const data = (await res.json()) as { ok?: boolean; id?: string; name?: string; error?: string };
        if (!res.ok || !data.ok) {
          setMsg({ kind: "err", text: data.error || `Add failed (${res.status}).` });
          return;
        }
        setMsg({
          kind: "ok",
          text: `Added \u201c${data.name}\u201d (${data.id}). Reload the gallery to see it.`,
        });
        if (data.id) {
          rememberHolo(data.id);
          onSaved?.(data.id);
        }
        setName("");
        setSeries("");
        setNumber("");
        setGradeNumber("");
        setGradeWord("");
        setRarity("");
        setVariant("");
        setCert("");
        setPrice("");
        setFront(null);
        setBack(null);
      }
    } catch (err) {
      setMsg({ kind: "err", text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  const curFront = item ? `${item.image}${ver ? `?v=${ver}` : ""}` : "";
  const curBack = item && item.imageBack ? `${item.imageBack}${ver ? `?v=${ver}` : ""}` : "";

  return (
    <section className="rounded-2xl border border-edge bg-panel/60 p-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 className="truncate font-display text-xl font-semibold">
            {editing ? name || item?.name : "New collectible"}
          </h2>
          <p className="truncate font-mono text-[10px] uppercase tracking-[0.18em] text-mute">
            {editing ? item?.id : "writes data/manual-items.json + cards.json"}
          </p>
        </div>
        {/* item type */}
        <div className="inline-flex rounded-xl border border-edge bg-ink/40 p-1">
          {(["comic", "card"] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setItemType(t)}
              className={`rounded-lg px-4 py-1.5 font-mono text-[11px] uppercase tracking-[0.18em] transition-colors ${
                itemType === t ? "bg-iris text-void" : "text-mute hover:text-bone"
              }`}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <Field label="Name" required className="sm:col-span-2">
          <Input value={name} onChange={setName} placeholder="Dark Dragonite" />
        </Field>

        <Field label={itemType === "comic" ? "Series" : "Set"} className="sm:col-span-2">
          <div className="flex gap-2">
            <input
              ref={seriesRef}
              value={series}
              onChange={(e) => setSeries(e.target.value)}
              placeholder={itemType === "comic" ? "Epic Comics · 1991" : "Base Set"}
              spellCheck={false}
              className={inputClass}
            />
            <button
              type="button"
              onClick={insertDot}
              title="Insert · separator"
              className="shrink-0 rounded-lg border border-edge bg-ink px-3 font-mono text-base text-bone transition-colors hover:border-iris hover:text-iris"
            >
              ·
            </button>
          </div>
        </Field>

        <Field label={itemType === "comic" ? "Issue #" : "Card #"}>
          <Input value={number} onChange={setNumber} placeholder={itemType === "comic" ? "27" : "5/82"} />
        </Field>
        <Field label="Franchise">
          <input
            list="franchise-list"
            value={franchise}
            onChange={(e) => setFranchise(e.target.value)}
            className={inputClass}
            spellCheck={false}
          />
          <datalist id="franchise-list">
            {FRANCHISES.map((f) => (
              <option key={f} value={f} />
            ))}
          </datalist>
        </Field>

        <Field label="Rarity">
          <Input value={rarity} onChange={setRarity} placeholder={itemType === "comic" ? "Key issue" : "Secret Rare"} />
        </Field>
        <Field label="Variant">
          <Input
            value={variant}
            onChange={setVariant}
            placeholder={itemType === "comic" ? "Newsstand / 1:25" : "Alternate Art"}
          />
        </Field>

        <Field label="Grader">
          <Select value={company} onChange={setCompany} options={COMPANIES} />
        </Field>
        <Field label="Language">
          <Select value={language} onChange={setLanguage} options={LANGUAGES} />
        </Field>

        <Field label="Grade #">
          <Input value={gradeNumber} onChange={setGradeNumber} placeholder="9" />
        </Field>
        <Field label="Grade word">
          <Input value={gradeWord} onChange={setGradeWord} placeholder="MINT" />
        </Field>

        <Field label="Slab style">
          <select
            value={gradeType}
            onChange={(e) => setGradeType(e.target.value)}
            className={inputClass}
          >
            {GRADE_TYPE_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label={`Price (USD${editing ? " - blank keeps current" : ", for value rank"})`}>
          <Input value={price} onChange={setPrice} placeholder="60" inputMode="decimal" />
        </Field>

        <Field label="Cert / ref (optional)" className="sm:col-span-2">
          <Input value={cert} onChange={setCert} placeholder="auto" />
        </Field>

        {itemType === "card" && (
          <Field label="Holo / foil" className="sm:col-span-2">
            <select
              value={holoType}
              onChange={(e) => setHoloType(e.target.value as "" | HoloType)}
              className={inputClass}
            >
              {HOLO_TYPE_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.value === "" ? `Auto \u2014 resolves to \u201c${holoHeuristic}\u201d` : o.label}
                </option>
              ))}
            </select>
          </Field>
        )}
      </div>

      {/* images */}
      <div className={`mt-5 grid gap-3 ${canBack ? "sm:grid-cols-2" : ""}`}>
        <ImageSlot
          label={editing ? "Front image - drop to replace" : "Front image"}
          required={!editing}
          current={curFront}
          previewUrl={frontUrl}
          file={front}
          onFile={setFront}
        />
        {canBack && (
          <ImageSlot
            label={editing ? "Back image - drop to replace" : "Back image (optional)"}
            current={curBack}
            previewUrl={backUrl}
            file={back}
            onFile={setBack}
          />
        )}
      </div>

      {msg && (
        <p
          className={`mt-4 rounded-lg border px-3 py-2 text-sm ${
            msg.kind === "ok"
              ? "border-iris2/40 bg-iris2/10 text-iris2"
              : "border-psa/50 bg-psa/10 text-psa"
          }`}
        >
          {msg.text}
        </p>
      )}

      <button
        type="button"
        onClick={save}
        disabled={busy || !name.trim() || (!editing && !front)}
        className="mt-5 inline-flex w-fit items-center gap-2 rounded-xl bg-iris px-5 py-2.5 text-sm font-semibold text-void transition-all hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
      >
        {busy ? "Saving…" : editing ? "Save changes" : "Add collectible"}
      </button>
    </section>
  );
}

// ---- small presentational helpers -----------------------------------------

const inputClass =
  "w-full rounded-lg border border-edge bg-ink px-3 py-2 text-sm text-bone outline-none transition-colors placeholder:text-mute/50 focus:border-iris";

function Field({
  label,
  required,
  className,
  children,
}: {
  label: string;
  required?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <label className={`block ${className ?? ""}`}>
      <span className="mb-1.5 block font-mono text-[9px] uppercase tracking-[0.2em] text-mute">
        {label}
        {required && <span className="text-psa"> *</span>}
      </span>
      {children}
    </label>
  );
}

function Input({
  value,
  onChange,
  placeholder,
  inputMode,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  inputMode?: "decimal" | "text";
}) {
  return (
    <input
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      inputMode={inputMode}
      spellCheck={false}
      className={inputClass}
    />
  );
}

function Select({
  value,
  onChange,
  options,
}: {
  value: string;
  onChange: (v: string) => void;
  options: string[];
}) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} className={inputClass}>
      {options.map((o) => (
        <option key={o} value={o}>
          {o}
        </option>
      ))}
    </select>
  );
}

function ImageSlot({
  label,
  required,
  current,
  previewUrl,
  file,
  onFile,
}: {
  label: string;
  required?: boolean;
  current?: string;
  previewUrl: string | null;
  file: File | null;
  onFile: (f: File | null) => void;
}) {
  function onInput(e: ChangeEvent<HTMLInputElement>) {
    onFile(e.target.files?.[0] ?? null);
  }
  function onDrop(e: DragEvent<HTMLLabelElement>) {
    e.preventDefault();
    const f = e.dataTransfer.files?.[0];
    if (f) onFile(f);
  }
  // show the incoming file if one was chosen, otherwise the current art.
  const shown = previewUrl || current || "";
  return (
    <label
      onDragOver={(e) => e.preventDefault()}
      onDrop={onDrop}
      className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-edge bg-ink/60 p-4 text-center transition-colors hover:border-iris"
    >
      <span className="font-mono text-[9px] uppercase tracking-[0.2em] text-mute">
        {label}
        {required && <span className="text-psa"> *</span>}
      </span>
      <div className="relative flex h-36 w-full items-center justify-center overflow-hidden rounded-lg bg-void/40">
        {shown ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={shown} alt={label} className="h-full w-full object-contain" />
        ) : (
          <span className="text-xs text-mute">drop or click</span>
        )}
        {previewUrl && (
          <span className="absolute right-1.5 top-1.5 rounded-md bg-iris px-1.5 py-0.5 font-mono text-[8px] font-bold uppercase tracking-wider text-void">
            new
          </span>
        )}
      </div>
      <span className="truncate text-xs text-bone">
        {file ? file.name : "png · jpg · webp · avif"}
      </span>
      <input type="file" accept="image/*" onChange={onInput} className="hidden" />
    </label>
  );
}
