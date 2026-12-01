/** World space: one unit is 100 ft. x east, z south (so north is -z), y up. */
export const FT = 100;
/** Half-width of the diorama block (units). The lease itself is ±40. */
export const BLOCK = 48;
export const LEASE = 40;

export const toWorldX = (xFt: number) => xFt / FT;
export const toWorldZ = (yFt: number) => -yFt / FT;

/** The look of the land never changes between companies: only the rock underneath is reseeded. */
export const RENDER_SEED = "5eed0f1e1d4a2d00";

export const PALETTE = {
  soil: 0xc7aa82,
  soilRed: 0xb98a62,
  sage: 0xa8a47a,
  sageDark: 0x8f9468,
  sand: 0xd2b88f,
  caliche: 0xe7d8b8,
  cliff1: 0xa44e35,
  cliff2: 0xbd6642,
  cliff3: 0xc98259,
  caprock: 0xe8dbbd,
  mesaTop: 0xb59b6a,
  mesquite: 0x6f7a45,
  mesquiteDark: 0x56613a,
  creosote: 0x7e8a4e,
  yucca: 0x93a06a,
  trunk: 0x5a4130,
  plinth: 0x3a2a20,
  brass: 0xb8914a,
  oxblood: 0x7a2c25,
  cream: 0xeadfc6,
  steel: 0x8c8f8f,
  darkSteel: 0x3c3d3e,
  olive: 0x5d6448,
  asphalt: 0x4a4540,
} as const;
