// the slab case style. drives both the dom grade chip and the 3d slab.
export type GradeType =
  | "psa"
  | "cgc_blue"
  | "cgc_black"
  | "cgc_pristine"
  | "bgs"
  | "sgc"
  | "generic";

// one graded card, as baked by scripts/prepare-collection.mjs.
export type GradedCard = {
  id: string; // collectr user_owned_product_id (unique per owned copy)
  productId: string;
  name: string;
  set: string;
  category: string; // raw collectr category (Pokemon | YuGiOh | Marvel | ...)
  franchise: string; // clean filter label (Pokémon | Yu-Gi-Oh! | One Piece | Comics | ...)
  number: string;
  rarity: string;
  subType: string; // Holofoil, 1st Edition, Shadowless, ...
  language: string; // full word: English | Japanese | ...
  langCode: string; // short badge: EN | JP | KR | ...
  itemType: "card" | "comic"; // drives the 3d slab geometry
  gradeId: string;
  company: string; // PSA | CGC | ... | GRADED (unconfirmed)
  gradeNumber: string; // "10", "9.5", "" (unconfirmed)
  gradeWord: string; // GEM MT, MINT, PRISTINE, ...
  gradeLabel: string; // "PSA 10"
  gradeType: GradeType;
  gradeConfirmed: boolean;
  cert: string;
  valueRank: number; // 0 = most valuable; derived at build time, no dollar figure shipped
  image: string; // local "/cards/<id>.webp"
  imageRemote: string; // collectr cdn fallback
  imageBack: string; // comics: local back-cover path, else ""
  imageBackRemote: string; // comics: back-cover url cached at build, else ""
};
