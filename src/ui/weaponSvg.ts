/**
 * C4 · The Gun Wall's art: sharp, tactile gunmetal side profiles drawn as inline SVG at runtime (no image files).
 * Fictional, grounded Rio silhouettes mounted on a faint dark pegboard rack.
 * - Lendária: brushed brass receiver inlay, fine engraved lines, muzzle collar, warm rim glow and riveted serial
 *   plate. Wear (edge scuffs, never kill-count tallies) builds deterministically from the serial and battles fought.
 * - Apreendida: desaturated steel, hanging evidence tag wire, slanted double-bordered red-ink stamp.
 * Pure string building (no DOM), so it's tested directly in Node.
 */

export interface WeaponArtOpts {
  legendary?: boolean;
  seized?: boolean;
  /** Battles fought: more of them, more wear. */
  battles?: number;
  /** Stamped on the receiver tag (legendary) or noted below the evidence stamp (seized). */
  serial?: string;
  /** The evidence stamp's word (i18n'd by the caller). */
  stamp?: string;
}

export const WEAPON_ART_IDS = ['fuzil-762', 'carabina-556', 'sub-9', 'luneta-308', 'ponto-50'] as const;

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

let uid = 0;

interface ModelMeta {
  /** Wall rack hook X positions and cradle Y heights. */
  hooks: Array<[number, number]>;
  /** Bounding box on the steel receiver/barrel where edge-wear scuffs may land. */
  wear: [x0: number, y0: number, w: number, h: number];
  /** Coordinates for legendary brass inlays, scrollwork, muzzle collar and serial plate. */
  legend: {
    rail: [x: number, y: number, w: number];
    scroll: string;
    muzzle: [x: number, y: number, h: number];
    tag: [x: number, y: number];
    bolt?: [x: number, y: number, w: number, h: number];
  };
  /** Where the seized evidence tag wire loops on the weapon. */
  tagLoop: [x: number, y: number];
}

const META: Record<string, ModelMeta> = {
  'fuzil-762': {
    hooks: [[42, 41], [164, 39]],
    wear: [60, 23, 128, 14],
    legend: {
      rail: [61, 36.2, 74],
      scroll: 'M65 27.5 Q71 25 77 27.5 T89 27.5 M65 34.2 L91 34.2',
      muzzle: [218.5, 27.6, 6.2],
      tag: [63, 28.2],
      bolt: [98, 26.8, 19, 3.2],
    },
    tagLoop: [90, 44],
  },
  'carabina-556': {
    hooks: [[48, 35], [156, 39]],
    wear: [62, 23, 122, 14],
    legend: {
      rail: [64, 35.6, 62],
      scroll: 'M67 27.2 Q73 25 79 27.2 T91 27.2 M67 33.6 L88 33.6',
      muzzle: [209.5, 28, 5.8],
      tag: [66, 28],
      bolt: [95, 26.5, 16, 3],
    },
    tagLoop: [93, 44],
  },
  'sub-9': {
    hooks: [[56, 37], [165, 39]],
    wear: [78, 24, 98, 13],
    legend: {
      rail: [80, 35.8, 70],
      scroll: 'M84 27.5 Q90 25.4 96 27.5 T108 27.5',
      muzzle: [195, 27.8, 6.2],
      tag: [82, 28.2],
      bolt: [118, 26.4, 15, 3],
    },
    tagLoop: [110, 45],
  },
  'luneta-308': {
    hooks: [[44, 43], [166, 38]],
    wear: [96, 25, 118, 11],
    legend: {
      rail: [96, 35.6, 52],
      scroll: 'M98 28.2 Q103 26.4 108 28.2 M136 28.2 Q141 26.4 146 28.2',
      muzzle: [219, 28.4, 5],
      tag: [97, 27.5],
      bolt: [120, 26.8, 14, 2.8],
    },
    tagLoop: [99, 44],
  },
  'ponto-50': {
    hooks: [[50, 44], [168, 39]],
    wear: [32, 20, 162, 19],
    legend: {
      rail: [32, 39.2, 108],
      scroll: 'M36 24.5 Q44 22 52 24.5 T68 24.5 M106 24.5 Q114 22 122 24.5 T136 24.5',
      muzzle: [216.5, 27.2, 8.6],
      tag: [46, 26.8],
      bolt: [86, 28.5, 22, 3.6],
    },
    tagLoop: [25, 38],
  },
};

/**
 * Fictional grounded weapon profiles inside 240×72 (muzzle to the right).
 * Short placeholder classes are expanded by `weaponSvg()`:
 * M upper steel · M2 dark parkerized steel · MS brushed bolt steel · P matte polymer
 * W dark bakelite/laminate · C cartridge brass (grey when seized) · O optic lens tint
 * D recessed dark cavity · L dark line · S specular bevel line · T micro groove line
 */
const SHAPES: Record<string, string> = {
  // Rugged folding-stock 7.62 rifle (stamped receiver, deeply curved ribbed mag, vented handguard, slanted brake).
  'fuzil-762': `
    <!-- Rubber buttpad & tubular side-folding skeleton stock -->
    <path class="P" d="M8 27.5 L12.5 27.2 L12.5 46.8 L8 46.2 Q6.6 37 8 27.5 Z"/>
    <path class="T" d="M8.4 30.5 L11.5 30.5 M8.2 34 L11.5 34 M8.2 37.5 L11.5 37.5 M8.2 41 L11.5 41 M8.4 44.2 L11.5 44.2" stroke-width="0.65"/>
    <path class="M2" d="M12.5 27.5 L57 24.5 L58.5 38.2 L51 39.2 L16.5 46.5 L12.5 46.5 Z M18.5 30.8 L51.5 28.4 L51.5 34.4 L19.5 41.2 Z" fill-rule="evenodd"/>
    <path class="S" d="M13 28.1 L56.5 25.1 M19.5 40.8 L51.2 34.1" stroke-width="0.55"/>
    <rect class="M" x="54.2" y="24.2" width="4.4" height="14.4" rx="0.8"/>
    <circle class="D" cx="56.4" cy="27.2" r="0.9"/><circle class="D" cx="56.4" cy="35.6" r="0.9"/>
    <!-- Trigger guard, curved trigger & mag release paddle -->
    <path class="L" d="M84 38.5 Q86.5 46.5 96.5 46.2 L106.5 45.2 L108.5 38.5" stroke-width="1.45"/>
    <path class="M2" d="M92.5 38.8 Q91.2 42.8 93.4 44.3 L94.8 43.7 Q93.2 41.8 94.1 38.8 Z"/>
    <path class="M2" d="M107.2 38.8 L109.2 44.6 L111.2 44.2 L109.4 38.8 Z"/>
    <!-- Angled checkered pistol grip -->
    <path class="P" d="M71.5 38.2 L84.5 38.2 L78.6 58.6 L67.4 56.8 Q69.2 47.5 71.5 38.2 Z"/>
    <path class="T" d="M72.4 42.2 L81.8 44.6 M71.4 45.6 L80.8 48 M70.4 49 L79.8 51.4 M69.4 52.4 L78.8 54.8 M75.8 40.4 L71.4 55.4 M79.4 41.2 L75 56.2" stroke-width="0.48"/>
    <rect class="M2" x="67.2" y="56.4" width="11.4" height="2.2" rx="0.5"/>
    <!-- Deeply curved ribbed 7.62 magazine with floorplate -->
    <path class="M2" d="M110.5 38.4 L127.8 38.4 Q129.8 52.2 138.2 64.8 L123.6 69.2 Q113.4 56.2 110.5 38.4 Z"/>
    <path class="T" d="M114.6 39.8 Q117.4 53.2 126.4 66.8 M119.2 39.8 Q121.8 52.8 130.6 65.5 M123.6 39.8 Q126.2 51.8 134.5 64.2" stroke-width="0.75"/>
    <path class="S" d="M111.5 40 Q114.2 53.8 123.3 67.2" stroke-width="0.5"/>
    <path class="M" d="M122.2 68.4 L138.8 63.4 L140.1 65.7 L123.5 70.6 Z"/>
    <!-- Stamped upper dust cover + lower receiver split -->
    <path class="M" d="M58.5 23.8 L63 21.6 L136.5 21.6 L138.5 25 L138.5 38.5 L58.5 38.5 Z"/>
    <path class="M2" d="M58.5 30.8 L138.5 30.8 L138.5 38.5 L58.5 38.5 Z"/>
    <path class="T" d="M62.5 24.4 L121 24.4 M58.5 30.8 L138.5 30.8" stroke-width="0.65"/>
    <path class="S" d="M63.5 22.3 L135.8 22.3" stroke-width="0.6"/>
    <!-- Rear tangent sight block & low optic rail lip -->
    <path class="M2" d="M124 21.6 L126.5 18.4 L138 18.4 L139 21.6 Z"/>
    <rect class="D" x="69" y="20.4" width="46" height="1.4" rx="0.3"/>
    <!-- Ejection port, polished bolt carrier, hooked charging handle & selector lever -->
    <rect class="D" x="97" y="25.6" width="29" height="4.8" rx="0.7"/>
    <path class="MS" d="M98.5 26.2 L120.5 26.2 L120.5 29.8 L98.5 29.8 Z"/>
    <path class="M" d="M117.5 26.8 L122.8 26.8 L124.2 28.4 L122.4 29.5 L117.5 29.5 Z"/>
    <path class="L" d="M77.5 32.8 L106 31.6 L109.2 32.6" stroke-width="1.35"/>
    <circle class="D" cx="77.5" cy="32.8" r="1.4"/>
    <!-- Receiver dimple & trunnion rivets -->
    <rect class="D" x="112" y="33.2" width="11" height="2.4" rx="1"/>
    <circle class="D" cx="62" cy="33.2" r="0.85"/><circle class="D" cx="62" cy="36.2" r="0.85"/>
    <circle class="D" cx="132" cy="33" r="0.85"/><circle class="D" cx="135.4" cy="36" r="0.85"/>
    <circle class="D" cx="89" cy="35.6" r="0.75"/><circle class="D" cx="99" cy="35.6" r="0.75"/>
    <!-- Gas tube, dark bakelite/laminate upper & lower vented handguard -->
    <rect class="M2" x="138.5" y="22.4" width="47" height="4.2" rx="0.8"/>
    <path class="W" d="M138.5 23.4 L177 23.4 L178.5 29.6 L138.5 29.6 Z"/>
    <path class="W" d="M138.5 30 L181.5 30 L179.5 38.4 L141 38.4 L138.5 36.2 Z"/>
    <rect class="D" x="145" y="28.7" width="8.5" height="1.5" rx="0.6"/>
    <rect class="D" x="157" y="28.7" width="8.5" height="1.5" rx="0.6"/>
    <rect class="D" x="168.5" y="28.7" width="6.5" height="1.5" rx="0.6"/>
    <path class="T" d="M144 33.8 L175 33.8 M146 36 L172 36" stroke-width="0.55"/>
    <path class="S" d="M139.5 24.2 L176 24.2" stroke-width="0.45"/>
    <!-- Handguard retainer ferrule & sling swivel -->
    <rect class="M" x="177.5" y="28.8" width="4.5" height="9.2" rx="0.5"/>
    <path class="L" d="M174.5 38.2 Q178 44.2 182.2 38.2" stroke-width="1.4"/>
    <!-- Angled gas block, stepped barrel & cleaning rod -->
    <path class="M" d="M183.5 22 L189.2 22 L194.2 29.5 L194.2 34 L183.5 34 Z"/>
    <rect class="M" x="182" y="28.6" width="38" height="4.2"/>
    <path class="S" d="M182.5 29.3 L219.5 29.3" stroke-width="0.5"/>
    <line class="L" x1="181.5" y1="34.2" x2="213" y2="34.2" stroke-width="1.05"/>
    <!-- Hooded front sight tower & slanted compensator brake -->
    <path class="M2" d="M209 28.6 L211.2 17.6 L215.6 17.6 L217.5 28.6 L217.5 35 L209 35 Z"/>
    <line class="S" x1="213.4" y1="18.6" x2="213.4" y2="23.2" stroke-width="0.8"/>
    <path class="M2" d="M219.8 27.6 L234.2 26.8 L231.2 33.8 L219.8 33.8 Z"/>
    <rect class="D" x="223.2" y="28.7" width="3.6" height="3.8" rx="0.4"/>
    <rect class="D" x="228.2" y="28.7" width="2.4" height="3.8" rx="0.4"/>`,

  // Compact tactical 5.56 carbine (buffer tube, 6-pos stock, split upper/lower, full Picatinny rail, A-frame sight).
  'carabina-556': `
    <!-- Buffer tube & castle nut -->
    <rect class="M" x="34" y="25.2" width="28.5" height="6.8" rx="0.8"/>
    <path class="S" d="M35 26.2 L61.5 26.2" stroke-width="0.55"/>
    <rect class="M2" x="59" y="24.6" width="3.5" height="8" rx="0.4"/>
    <!-- Collapsible tactical stock with latch & sling slot -->
    <path class="P" d="M11 24.4 L43.5 24.4 L47.5 31.8 L41.5 36.6 L33.5 36.6 L15.5 46.8 L11 45.6 Z M20.5 36 L34.5 32.8 L34.5 35.6 L21.2 42.2 Z" fill-rule="evenodd"/>
    <path class="D" d="M9.4 24.6 L11.4 24.6 L11.4 45.8 L9.4 45.2 Z"/>
    <path class="P" d="M24 36.2 L38 35.2 L37.2 38.6 L24.8 39.2 Z"/>
    <rect class="D" x="14.2" y="27.2" width="2.4" height="8.6" rx="0.8"/>
    <path class="S" d="M12.2 25.3 L42.8 25.3" stroke-width="0.45"/>
    <!-- Trigger guard, trigger & ergonomic stippled pistol grip -->
    <path class="L" d="M84.5 38.6 Q88.5 46.6 101 45.2 L102.5 38.6" stroke-width="1.35"/>
    <path class="M2" d="M91.8 38.6 Q90.6 42.4 92.8 43.8 L94 43.2 Q92.4 41.4 93.3 38.6 Z"/>
    <path class="P" d="M71.5 38.2 L84.2 38.2 L77.8 59 L66.8 57.2 L70.2 44.5 Q69.2 41.8 71.5 38.2 Z"/>
    <path class="T" d="M71.5 42.8 L81.2 44.6 M70.6 46.4 L80.2 48.2 M69.6 50 L79.2 51.8 M68.6 53.6 L78.2 55.4" stroke-width="0.55"/>
    <path class="M2" d="M67 56.8 L77.8 58.6 L77.4 60.2 L66.6 58.4 Z"/>
    <!-- Gently curved 5.56 ribbed magazine with bumper floorplate -->
    <path class="M2" d="M104.2 39.6 L120.2 39.6 Q121.6 52.2 128.4 63.6 L114.6 67.2 Q106.4 54.4 104.2 39.6 Z"/>
    <path class="T" d="M108.4 41.2 Q110.2 52.8 117.6 65 M113.2 41.2 Q115 52.4 122.2 64.2 M106.2 47.5 L120.8 46.2 M108.4 53.8 L122.8 52.2" stroke-width="0.58"/>
    <path class="P" d="M113.2 66.2 L129.2 62.2 L130.6 64.8 L114.4 69 Z"/>
    <!-- Full top Picatinny rail + flip-up rear aperture sight -->
    <rect class="D" x="62.5" y="19.6" width="66" height="2.6" rx="0.4"/>
    <path class="S" d="M65 20.1 L67.5 20.1 M70 20.1 L72.5 20.1 M75 20.1 L77.5 20.1 M80 20.1 L82.5 20.1 M85 20.1 L87.5 20.1 M90 20.1 L92.5 20.1 M95 20.1 L97.5 20.1 M100 20.1 L102.5 20.1 M105 20.1 L107.5 20.1 M110 20.1 L112.5 20.1 M115 20.1 L117.5 20.1 M120 20.1 L122.5 20.1 M125 20.1 L127.5 20.1" stroke-width="0.9"/>
    <path class="M2" d="M64 19.6 L66 15.8 L74 15.8 L75.5 19.6 Z"/>
    <circle class="D" cx="70" cy="17.6" r="1"/>
    <!-- Forged split upper & lower receiver + charging handle + forward assist + brass deflector -->
    <path class="M" d="M58.8 22.8 L62.5 22.2 L128.5 22.2 L128.5 31.2 L62.5 31.2 L62.5 24.4 L58.8 24.4 Z"/>
    <path class="M2" d="M62.5 31.2 L128.5 31.2 L128.5 35.4 L123 39.8 L102.5 39.8 L101 38.4 L67 38.4 L62.5 34.4 Z"/>
    <path class="T" d="M62.5 31.2 L128.5 31.2" stroke-width="0.7"/>
    <path class="S" d="M63.2 22.9 L127.8 22.9 M103.5 38.8 L122.2 38.8" stroke-width="0.5"/>
    <!-- Brass deflector, forward assist, recessed ejection port + bolt carrier -->
    <path class="M2" d="M77 25.4 L82.8 26.8 L81.8 29.8 L76 28.4 Z"/>
    <path class="M" d="M84.5 25 L88.6 25.6 L87.8 29.6 L84.5 29.6 Z"/>
    <rect class="D" x="92" y="25.2" width="22.5" height="4.8" rx="0.6"/>
    <rect class="MS" x="94" y="26" width="16.5" height="3.2" rx="0.3"/>
    <line class="T" x1="99" y1="26.2" x2="99" y2="29" stroke-width="0.7"/>
    <line class="T" x1="103" y1="26.2" x2="103" y2="29" stroke-width="0.7"/>
    <!-- Takedown pins, rotary safety selector & mag catch -->
    <circle class="MS" cx="68.5" cy="32.6" r="1.15"/><circle class="MS" cx="122.5" cy="32.6" r="1.15"/>
    <circle class="D" cx="77.5" cy="35.2" r="1.45"/>
    <line class="SL" x1="77.5" y1="35.2" x2="81.4" y2="34.2" stroke-width="1"/>
    <rect class="M" x="108.5" y="33.8" width="5.2" height="2.4" rx="0.7"/>
    <!-- Delta ring & free-float vented tactical handguard with angled handstop -->
    <path class="M2" d="M128.2 22.6 L133.2 23.6 L133.2 37.8 L128.2 38.6 Z"/>
    <rect class="P" x="133" y="23.2" width="44.5" height="14.6" rx="1.6"/>
    <rect class="D" x="134" y="21.4" width="42.5" height="1.9" rx="0.3"/>
    <path class="S" d="M136 22 L139 22 M142 22 L145 22 M148 22 L151 22 M154 22 L157 22 M160 22 L163 22 M166 22 L169 22 M172 22 L175 22" stroke-width="0.8"/>
    <rect class="D" x="137.5" y="26.5" width="7.2" height="2.6" rx="1.2"/>
    <rect class="D" x="147.8" y="26.5" width="7.2" height="2.6" rx="1.2"/>
    <rect class="D" x="158.1" y="26.5" width="7.2" height="2.6" rx="1.2"/>
    <rect class="D" x="168.2" y="26.5" width="6" height="2.6" rx="1.2"/>
    <rect class="D" x="139.5" y="32.4" width="6.2" height="2.2" rx="1"/>
    <rect class="D" x="149.2" y="32.4" width="6.2" height="2.2" rx="1"/>
    <rect class="D" x="159" y="32.4" width="6.2" height="2.2" rx="1"/>
    <path class="P" d="M150 37.8 L167 37.8 L163.5 42.4 L154 41.2 Z"/>
    <path class="L" d="M170.5 37.8 Q173.5 43.2 176.8 37.8" stroke-width="1.3"/>
    <!-- Gas tube, A-frame front sight triangle tower, stepped carbine barrel & birdcage flash hider -->
    <line class="SL" x1="177.2" y1="25.2" x2="181.5" y2="25.2" stroke-width="0.9"/>
    <path class="M" d="M178.5 29 L183 13.8 L187.4 13.8 L190 29 L190 34.4 L178.5 34.4 Z M182.8 25.4 L184.5 18.8 L186.2 25.4 Z" fill-rule="evenodd"/>
    <rect class="M2" x="184" y="34.2" width="4.5" height="2.2" rx="0.4"/>
    <path class="M" d="M177.5 29 L201 29 L201 29.7 L205.5 29.7 L205.5 29 L211 29 L211 33 L205.5 33 L205.5 32.3 L201 32.3 L201 33 L177.5 33 Z"/>
    <path class="S" d="M190.5 29.7 L210.5 29.7" stroke-width="0.5"/>
    <rect class="M2" x="210.5" y="27.8" width="14.5" height="6.4" rx="0.8"/>
    <rect class="D" x="214.2" y="29" width="2.4" height="4" rx="0.4"/>
    <rect class="D" x="218" y="29" width="2.4" height="4" rx="0.4"/>
    <rect class="D" x="221.6" y="29" width="1.8" height="4" rx="0.4"/>`,

  // Compact folding-wire 9mm alley SMG (dual wire stock, straight stick mag, vented shroud, micro-brake).
  'sub-9': `
    <!-- Folding / telescoping dual-strut wire stock -->
    <path class="M2" d="M25.5 26.2 L30.2 26.2 Q28.8 35.8 30.8 45.4 L26 45.4 Q23.2 35.8 25.5 26.2 Z"/>
    <line class="L" x1="29.5" y1="28.6" x2="77" y2="28.6" stroke-width="2.3"/>
    <line class="S" x1="29.5" y1="27.8" x2="76.5" y2="27.8" stroke-width="0.55"/>
    <line class="L" x1="30.2" y1="43.2" x2="77" y2="35.6" stroke-width="2.1"/>
    <line class="S" x1="30.5" y1="42.4" x2="76.5" y2="34.9" stroke-width="0.45"/>
    <rect class="M" x="72.5" y="25" width="5.8" height="14" rx="1"/>
    <circle class="D" cx="75.4" cy="28.5" r="0.9"/><circle class="D" cx="75.4" cy="35.8" r="0.9"/>
    <!-- Trigger bow, curved trigger & raked ribbed polymer grip -->
    <path class="L" d="M101 38.6 Q104.5 47 116.5 45.4 L118 38.6" stroke-width="1.35"/>
    <path class="M2" d="M108.4 38.6 Q107.2 42.4 109.2 43.8 L110.5 43.1 Q109 41.2 109.9 38.6 Z"/>
    <path class="P" d="M89.2 38.2 L101.8 38.2 L95.6 59.8 L84.8 57.6 Z"/>
    <path class="T" d="M89.4 42.5 L98.8 44.5 M88.4 46.2 L97.8 48.2 M87.4 49.9 L96.8 51.9 M86.4 53.6 L95.8 55.6" stroke-width="0.6"/>
    <path class="M2" d="M84.6 57.2 L95.6 59.5 L95.2 61.1 L84.2 58.8 Z"/>
    <!-- Straight vertical 9mm stick magazine with witness holes & flanged floorplate -->
    <path class="M2" d="M126.5 42 L137.4 42 L138.8 66.8 L127.8 66.8 Z"/>
    <path class="S" d="M127.8 43 L129 65.8" stroke-width="0.5"/>
    <circle class="D" cx="135.2" cy="48.5" r="0.75"/><circle class="D" cx="135.5" cy="54" r="0.75"/>
    <circle class="D" cx="135.8" cy="59.5" r="0.75"/><circle class="D" cx="136.1" cy="64" r="0.75"/>
    <rect class="P" x="126.4" y="66.2" width="13.8" height="2.9" rx="0.6"/>
    <!-- Dedicated flared magwell housing & paddle release -->
    <path class="M2" d="M124 37.2 L139.6 37.2 L138.8 43.6 L124.8 43.6 Z"/>
    <path class="M" d="M122.4 39.2 L124.6 44.2 L126.2 43.6 L124.2 38.6 Z"/>
    <!-- Compact stamped SMG upper & lower receiver -->
    <path class="M" d="M77.5 23.6 Q77.5 22 79.5 22 L152.5 22 Q154.5 22 154.5 24 L154.5 31.4 L77.5 31.4 Z"/>
    <path class="P" d="M77.5 31.4 L154.5 31.4 L154.5 36.2 L140 38.6 L82 38.6 L77.5 35.6 Z"/>
    <path class="T" d="M77.5 31.4 L154.5 31.4" stroke-width="0.7"/>
    <path class="S" d="M79.8 22.8 L152 22.8" stroke-width="0.55"/>
    <!-- Low rail + shrouded rear drum peep sight -->
    <rect class="D" x="92" y="19.6" width="46" height="2.4" rx="0.4"/>
    <path class="S" d="M95 20.1 L98 20.1 M101 20.1 L104 20.1 M107 20.1 L110 20.1 M113 20.1 L116 20.1 M119 20.1 L122 20.1 M125 20.1 L128 20.1 M131 20.1 L134 20.1" stroke-width="0.8"/>
    <path class="M2" d="M81 22 L82.6 17.6 L89 17.6 L90.6 22 Z"/>
    <circle class="D" cx="85.8" cy="19.6" r="1.2"/>
    <!-- Ejection port, bolt face, forward charging slot & selector switch -->
    <rect class="D" x="116" y="25.2" width="21" height="4.8" rx="0.7"/>
    <rect class="MS" x="117.5" y="25.9" width="15" height="3.2" rx="0.3"/>
    <rect class="D" x="142" y="24.6" width="16" height="1.8" rx="0.8"/>
    <circle class="M" cx="151" cy="25.4" r="1.9"/>
    <circle class="D" cx="96" cy="34.8" r="1.45"/>
    <line class="SL" x1="96" y1="34.8" x2="100.2" y2="33.4" stroke-width="1"/>
    <circle class="MS" cx="83.5" cy="33.2" r="0.95"/><circle class="MS" cx="145" cy="33.2" r="0.95"/>
    <!-- Stubby ribbed polymer forend / vented shroud + front handstop -->
    <path class="P" d="M154.5 23.6 L181.5 25 L181.5 36.8 L154.5 37.8 Z"/>
    <path class="T" d="M159 26.8 L159 35.2 M163.5 27 L163.5 35 M168 27.2 L168 34.8 M172.5 27.4 L172.5 34.6" stroke-width="0.65"/>
    <path class="P" d="M174.5 36.8 L180.5 36.8 L179.5 41.2 L175.8 40.4 Z"/>
    <path class="L" d="M161 37.6 Q164 42.6 167 37.6" stroke-width="1.25"/>
    <!-- Hooded front sight post, stub barrel & 3-lug micro-brake -->
    <path class="M2" d="M174.8 24.6 L176.6 17.4 L181.2 17.4 L182.8 25.2 Z"/>
    <circle class="D" cx="179" cy="19.8" r="1.2"/>
    <rect class="M" x="181.5" y="28.2" width="15.5" height="5.2"/>
    <path class="S" d="M182 29 L196.5 29" stroke-width="0.5"/>
    <rect class="M2" x="196.5" y="27.2" width="11.5" height="7.2" rx="0.9"/>
    <rect class="D" x="199.5" y="28.6" width="2.4" height="4.4" rx="0.4"/>
    <rect class="D" x="203.5" y="28.6" width="2.2" height="4.4" rx="0.4"/>`,

  // Precision rooftop .308 bolt-action / DMR (adjustable cheek riser, thumbhole stock, turret scope + lens glint, bipod).
  'luneta-308': `
    <!-- Adjustable cheek riser posts & padded rest -->
    <rect class="M2" x="28" y="23.5" width="2.6" height="6.2"/>
    <rect class="M2" x="44" y="23.5" width="2.6" height="6.2"/>
    <path class="P" d="M21 23 Q37 21.4 53 23.4 L51.5 26.8 L22.5 26.8 Z"/>
    <path class="S" d="M23 23.6 Q37 22.3 51 23.9" stroke-width="0.45"/>
    <!-- Sculpted tactical thumbhole chassis stock with recoil pad -->
    <path class="D" d="M5 28.4 L8.4 28.4 L8.4 49.4 L5 48.6 Z"/>
    <path class="T" d="M5.4 31.8 L8 31.8 M5.4 36 L8 36 M5.4 40.2 L8 40.2 M5.4 44.4 L8 44.4" stroke-width="0.55"/>
    <path class="P" d="M8.4 28.4 L56 26.8 L67 29.4 L96 27.6 L98 38.8 L87 38.8 L82.8 55.6 L73.2 54.4 L74.6 46.2 L48 45.2 L12.5 49.8 L8.4 49.4 Z M53 33.4 Q64 31.8 70.5 34.8 Q71.2 40.8 66.2 42.4 L52.5 41.2 Q50 37.2 53 33.4 Z M17.5 41.5 L39 40.2 L39 43.2 L17.5 45.8 Z" fill-rule="evenodd"/>
    <path class="S" d="M9.2 29.2 L55.5 27.6 M18.2 45.4 L38.5 42.8" stroke-width="0.45"/>
    <!-- Trigger guard, match trigger & short 10-round .308 box mag -->
    <path class="L" d="M85.5 38.8 Q89.2 46.2 103.5 44.8 L105 38.8" stroke-width="1.3"/>
    <line class="SL" x1="94.5" y1="38.8" x2="94.1" y2="43.5" stroke-width="1.05"/>
    <rect class="M2" x="112" y="38.6" width="18.5" height="12.4" rx="0.9"/>
    <path class="T" d="M116.5 40 L116.5 49.5 M121.2 40 L121.2 49.5 M126 40 L126 49.5" stroke-width="0.65"/>
    <rect class="P" x="111" y="50.4" width="20.5" height="2.6" rx="0.6"/>
    <!-- Heavy machined receiver, bedding seam, ejection port & oversized bolt handle -->
    <path class="M" d="M94 24.4 L149.5 24.4 L149.5 38.8 L94 38.8 Z"/>
    <path class="M2" d="M94 33 L149.5 33 L149.5 38.8 L94 38.8 Z"/>
    <path class="T" d="M94 33 L149.5 33" stroke-width="0.65"/>
    <path class="S" d="M94.8 25.1 L148.8 25.1" stroke-width="0.55"/>
    <rect class="D" x="116" y="26.2" width="21" height="4.4" rx="1"/>
    <rect class="MS" x="118.5" y="26.9" width="15.5" height="3" rx="0.7"/>
    <path class="L" d="M111.5 28.6 L106.2 34.4 L103 36.2" stroke-width="2.1"/>
    <path class="S" d="M111.5 28.4 L106.4 34" stroke-width="0.6"/>
    <circle class="MS" cx="102.5" cy="36.6" r="2.5"/>
    <circle class="D" cx="102.5" cy="36.6" r="0.8"/>
    <!-- Canted rail, dual bolted scope rings & high-power variable optic with turrets & lens glint -->
    <rect class="D" x="98" y="22" width="49" height="2.4" rx="0.3"/>
    <rect class="M2" x="104" y="18.2" width="5.2" height="4.4" rx="0.5"/>
    <rect class="M2" x="137" y="18.2" width="5.2" height="4.4" rx="0.5"/>
    <circle class="MS" cx="106.6" cy="20.4" r="0.7"/><circle class="MS" cx="139.6" cy="20.4" r="0.7"/>
    <!-- Scope body, magnification ring, ocular bell & flared sunshade objective -->
    <rect class="M2" x="101" y="12.2" width="48" height="6.2" rx="1"/>
    <path class="M2" d="M84 9.2 L97.5 10.6 L101.8 12.2 L101.8 18.4 L97.5 20 L84 21.4 Z"/>
    <path class="M2" d="M148 12.2 L156.5 9.2 L176 8.2 L176 22.4 L156.5 21.4 L148 18.4 Z"/>
    <path class="S" d="M85.2 10.3 L97 11.4 M102 13.1 L147.8 13.1 M157 10.1 L174.5 9.2" stroke-width="0.55"/>
    <rect class="P" x="97.2" y="10.4" width="3.8" height="9.8" rx="0.5"/>
    <!-- Elevation & windage scope turret drums -->
    <rect class="M" x="120.5" y="7.6" width="8.6" height="4.8" rx="0.7"/>
    <path class="T" d="M122.6 8.2 L122.6 11.8 M124.8 8.2 L124.8 11.8 M127 8.2 L127 11.8" stroke-width="0.55"/>
    <circle class="M" cx="124.8" cy="15.3" r="3"/>
    <circle class="D" cx="124.8" cy="15.3" r="1.4"/>
    <!-- Scope coated objective & ocular lens glint -->
    <path class="O" d="M174.4 9.2 L176.2 9.2 L176.2 21.4 L174.4 21.4 Z"/>
    <path class="O" d="M83.6 10.2 L85 10.2 L85 20.4 L83.6 20.4 Z"/>
    <line class="S" x1="172.2" y1="10.4" x2="174.8" y2="14.2" stroke-width="0.65"/>
    <!-- Ventilated free-float forearm chassis -->
    <path class="P" d="M149.5 25.6 L187.5 27.4 L186.5 36.8 L149.5 38.4 Z"/>
    <rect class="D" x="154" y="30.6" width="6.5" height="2.4" rx="1"/>
    <rect class="D" x="163.5" y="30.8" width="6.5" height="2.4" rx="1"/>
    <rect class="D" x="173" y="31" width="6.5" height="2.4" rx="1"/>
    <!-- Deployed telescoping bipod with spring coil & rubber feet -->
    <rect class="M2" x="174.5" y="36.8" width="9.5" height="3.8" rx="0.7"/>
    <line class="L" x1="177.2" y1="40.4" x2="167.2" y2="61.6" stroke-width="2.2"/>
    <line class="L" x1="181.2" y1="40.4" x2="191.2" y2="61.6" stroke-width="2.2"/>
    <line class="S" x1="177.2" y1="40.4" x2="171.6" y2="52.4" stroke-width="0.55"/>
    <line class="S" x1="181.2" y1="40.4" x2="186.8" y2="52.4" stroke-width="0.55"/>
    <line class="T" x1="175" y1="45" x2="178.2" y2="41.2" stroke-width="0.75"/>
    <line class="T" x1="183.4" y1="45" x2="180.2" y2="41.2" stroke-width="0.75"/>
    <rect class="M" x="170.5" y="51.2" width="3.6" height="2.2" rx="0.4"/>
    <rect class="M" x="184.3" y="51.2" width="3.6" height="2.2" rx="0.4"/>
    <path class="P" d="M163.8 61 L170 61 L170.4 63.8 L163.2 63.8 Z"/>
    <path class="P" d="M188.4 61 L194.6 61 L195.2 63.8 L188 63.8 Z"/>
    <!-- Long fluted free-float match barrel & dual-chamber rectangular muzzle brake -->
    <path class="M" d="M187 28.4 L220 29 L220 32.8 L187 33.4 Z"/>
    <path class="S" d="M187.5 29.2 L219.5 29.6" stroke-width="0.5"/>
    <path class="T" d="M191 31 L216 31" stroke-width="0.55"/>
    <rect class="M2" x="219.8" y="27.2" width="15.2" height="7.4" rx="0.8"/>
    <rect class="D" x="223.2" y="28.6" width="3.8" height="4.6" rx="0.5"/>
    <rect class="D" x="229" y="28.6" width="3.6" height="4.6" rx="0.5"/>`,

  // Heavy tripod-mounted .50 rooftop HMG (spade grips, feed tray, ammo box + brass belt links, perforated jacket, tank brake).
  'ponto-50': `
    <!-- Heavy 3-leg rooftop tripod, pintle cradle & T&E elevation bar -->
    <rect class="M2" x="111.5" y="42" width="14" height="5.5" rx="0.9"/>
    <circle class="MS" cx="118.5" cy="44.8" r="1.3"/>
    <line class="L" x1="115.5" y1="46.8" x2="94" y2="68.5" stroke-width="3.2"/>
    <line class="L" x1="121.5" y1="46.8" x2="146" y2="68.5" stroke-width="3.2"/>
    <line class="L" x1="118.5" y1="46.8" x2="122" y2="65.5" stroke-width="2.3"/>
    <line class="S" x1="115" y1="47.2" x2="96" y2="66.5" stroke-width="0.55"/>
    <line class="S" x1="122" y1="47.2" x2="144" y2="66.5" stroke-width="0.55"/>
    <line class="L" x1="103" y1="59.4" x2="136.5" y2="59.4" stroke-width="1.6"/>
    <path class="M2" d="M89.5 68 L98 68 L98.5 70.6 L88.5 70.6 Z"/>
    <path class="M2" d="M142 68 L150.5 68 L151.5 70.6 L141.5 70.6 Z"/>
    <path class="M2" d="M118.5 64.8 L125.5 64.8 L126 67 L118 67 Z"/>
    <!-- Twin vertical spade / butterfly backplate grips & thumb trigger -->
    <rect class="M2" x="21.5" y="21.5" width="7.2" height="19.5" rx="0.8"/>
    <rect class="M" x="16" y="27.2" width="5.8" height="8" rx="0.8"/>
    <path class="L" d="M10.8 20.5 L22.2 22.8 M10.8 41.8 L22.2 39.5" stroke-width="2.1"/>
    <rect class="P" x="8.8" y="19.4" width="4.4" height="10.2" rx="1.6"/>
    <rect class="P" x="8.8" y="32.6" width="4.4" height="10.2" rx="1.6"/>
    <path class="T" d="M9.4 22.2 L12.6 22.2 M9.4 25 L12.6 25 M9.4 27.6 L12.6 27.6 M9.4 35.4 L12.6 35.4 M9.4 38.2 L12.6 38.2 M9.4 40.8 L12.6 40.8" stroke-width="0.55"/>
    <rect class="MS" x="14.5" y="29.4" width="4" height="3.2" rx="0.6"/>
    <!-- Massive riveted rectangular .50 receiver + hinged top feed tray cover -->
    <path class="M" d="M28.5 19.6 L143.5 19.6 L144.8 24 L144.8 42.4 L28.5 42.4 Z"/>
    <path class="M2" d="M28.5 34.4 L144.8 34.4 L144.8 42.4 L28.5 42.4 Z"/>
    <path class="M2" d="M40 15.6 L128 15.6 L132 19.6 L36 19.6 Z"/>
    <path class="S" d="M41 16.4 L127 16.4 M29.5 20.5 L142.8 20.5" stroke-width="0.6"/>
    <!-- Flip-up ladder rear sight -->
    <path class="M" d="M35.5 15.6 L37 8.4 L42.5 8.4 L43.5 15.6 Z M38.4 14.4 L38.8 10.2 L40.8 10.2 L41.2 14.4 Z" fill-rule="evenodd"/>
    <!-- Side reinforcing plate, charging handle rod channel & rivets -->
    <rect class="D" x="72" y="28.2" width="52" height="4.2" rx="0.8"/>
    <rect class="MS" x="88" y="28.9" width="18" height="2.8" rx="0.4"/>
    <rect class="M" x="103" y="26.4" width="5.2" height="7.4" rx="1"/>
    <circle class="D" cx="33.5" cy="23.5" r="0.95"/><circle class="D" cx="33.5" cy="38.2" r="0.95"/>
    <circle class="D" cx="56" cy="23.5" r="0.95"/><circle class="D" cx="56" cy="38.2" r="0.95"/>
    <circle class="D" cx="137.5" cy="23.5" r="0.95"/><circle class="D" cx="137.5" cy="38.2" r="0.95"/>
    <path class="T" d="M28.5 34.4 L144.8 34.4 M69 20 L69 42 M131 20 L131 42" stroke-width="0.6"/>
    <!-- Side-mounted heavy ammo box can with embossed X-rib & looped brass .50 belt -->
    <rect class="P" x="69" y="42.6" width="33" height="20" rx="1.2"/>
    <rect class="M2" x="68" y="42.2" width="35" height="3.2" rx="0.6"/>
    <path class="T" d="M72.5 47.2 L98.5 60.2 M98.5 47.2 L72.5 60.2" stroke-width="0.9"/>
    <rect class="M" x="82.5" y="43.8" width="6" height="3.4" rx="0.4"/>
    <!-- Brass .50 cartridge belt feeding up into receiver tray -->
    <path class="L" d="M98 43.2 Q105 46.8 110.5 36.2" stroke-width="5.2"/>
    <rect class="C" x="97.5" y="38.8" width="2.4" height="6.8" rx="0.6"/>
    <rect class="C" x="101.2" y="39.4" width="2.4" height="6.8" rx="0.6"/>
    <rect class="C" x="104.8" y="37.8" width="2.4" height="6.8" rx="0.6"/>
    <rect class="C" x="108.2" y="35.2" width="2.4" height="6.8" rx="0.6"/>
    <path class="T" d="M97 42.2 L111.2 38.2" stroke-width="1.2"/>
    <!-- Top quick-change carry handle & perforated barrel cooling jacket -->
    <path class="L" d="M148 24.4 L152 17.8 L167 17.8 L169 24.4" stroke-width="1.5"/>
    <rect class="P" x="153.5" y="16.4" width="11.5" height="2.8" rx="1"/>
    <rect class="M" x="144.8" y="24.2" width="46.5" height="14.2" rx="1.4"/>
    <path class="S" d="M145.6 25.1 L190.5 25.1" stroke-width="0.6"/>
    <!-- Staggered twin-row cooling jacket perforations -->
    <rect class="D" x="148.5" y="26.8" width="5.2" height="3.2" rx="1.5"/>
    <rect class="D" x="157" y="26.8" width="5.2" height="3.2" rx="1.5"/>
    <rect class="D" x="165.5" y="26.8" width="5.2" height="3.2" rx="1.5"/>
    <rect class="D" x="174" y="26.8" width="5.2" height="3.2" rx="1.5"/>
    <rect class="D" x="182.5" y="26.8" width="5.2" height="3.2" rx="1.5"/>
    <rect class="D" x="152.5" y="32.4" width="5.2" height="3.2" rx="1.5"/>
    <rect class="D" x="161" y="32.4" width="5.2" height="3.2" rx="1.5"/>
    <rect class="D" x="169.5" y="32.4" width="5.2" height="3.2" rx="1.5"/>
    <rect class="D" x="178" y="32.4" width="5.2" height="3.2" rx="1.5"/>
    <rect class="M2" x="189.8" y="23.4" width="3.8" height="15.8" rx="0.6"/>
    <!-- Fluted heavy quick-change barrel & dual-baffle tank muzzle brake -->
    <path class="M" d="M193.5 27.6 L218.5 28.4 L218.5 34.4 L193.5 35.2 Z"/>
    <path class="S" d="M194 28.5 L218 29.1" stroke-width="0.55"/>
    <path class="T" d="M196 31.4 L215.5 31.4 M196 33.2 L215.5 33.2" stroke-width="0.55"/>
    <path class="M2" d="M218 25.2 L236 24.4 L236 38.4 L218 37.6 Z"/>
    <rect class="D" x="221.6" y="27.2" width="4.4" height="8.4" rx="0.6"/>
    <rect class="D" x="228.6" y="27.2" width="4.4" height="8.4" rx="0.6"/>
    <path class="S" d="M218.8 26 L235.2 25.3" stroke-width="0.55"/>`,
};

/** Pre-built subtle gun-wall pegboard grid lines & micro holes (static vector backdrop). */
const PEGBOARD_BACKDROP = (() => {
  const dots: string[] = [];
  for (let y = 12; y <= 60; y += 16) {
    for (let x = 14; x <= 226; x += 16) {
      dots.push(`M${x} ${y} h0.9`);
    }
  }
  const ticks: string[] = [];
  for (let x = 12; x <= 228; x += 12) {
    const h = x % 48 === 0 ? 3.2 : 1.7;
    ticks.push(`M${x} 2 v${h} M${x} ${70 - h} v${h}`);
  }
  return `<g opacity="0.55">`
    + `<path d="M4 20 H236 M4 36 H236 M4 52 H236" stroke="rgba(255,255,255,0.035)" stroke-width="0.6" fill="none"/>`
    + `<path d="${dots.join(' ')}" stroke="rgba(255,255,255,0.085)" stroke-width="1.4" stroke-linecap="round" fill="none"/>`
    + `<path d="${ticks.join(' ')}" stroke="rgba(255,255,255,0.06)" stroke-width="0.6" fill="none"/>`
    + `</g>`;
})();

/** Small deterministic hash so the same serial always wears the same way. */
function seed(s: string): () => number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  return () => {
    h = (h + 0x6d2b79f5) >>> 0;
    let t = h;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Expand compact material token classes into concrete fill/stroke attributes (zero duplicate attrs). */
function paintShapes(raw: string, id: string, seized: boolean): string {
  const edge = seized ? '#1c1c1c' : '#12151a';
  const spec = seized ? 'rgba(215,215,215,0.28)' : 'rgba(210,222,238,0.34)';
  const steelLine = seized ? '#8c8c8c' : '#aeb7c4';
  return raw
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/class="M2"/g, `fill="url(#${id}m2)" stroke="${edge}" stroke-width="0.45"`)
    .replace(/class="MS"/g, `fill="url(#${id}ms)" stroke="${edge}" stroke-width="0.35"`)
    .replace(/class="SL"/g, `fill="none" stroke="${steelLine}" stroke-linecap="round"`)
    .replace(/class="M"/g, `fill="url(#${id}m)" stroke="${edge}" stroke-width="0.48"`)
    .replace(/class="P"/g, `fill="url(#${id}p)" stroke="#090b0e" stroke-width="0.48"`)
    .replace(/class="W"/g, `fill="url(#${id}w)" stroke="#0d0907" stroke-width="0.45"`)
    .replace(/class="C"/g, `fill="url(#${id}c)" stroke="#1b160c" stroke-width="0.3"`)
    .replace(/class="O"/g, `fill="url(#${id}o)" stroke="#0b0e12" stroke-width="0.25"`)
    .replace(/class="D"/g, 'fill="#0a0c10" stroke="none"')
    .replace(/class="L"/g, 'fill="none" stroke="#0d1015" stroke-linecap="round" stroke-linejoin="round"')
    .replace(/class="S"/g, `fill="none" stroke="${spec}" stroke-linecap="round"`)
    .replace(/class="T"/g, 'fill="none" stroke="rgba(6,8,11,0.68)" stroke-linecap="round"');
}

/** Inline SVG markup for a weapon model (unknown models fall back to the 7.62 rifle). */
export function weaponSvg(modelId: string, o: WeaponArtOpts = {}): string {
  const id = `vg${++uid}`;
  const key = SHAPES[modelId] ? modelId : 'fuzil-762';
  const shapes = SHAPES[key];
  const meta = META[key];
  const seized = !!o.seized;
  const legend = !!o.legendary && !seized;

  // Palettes: realistic blued/parkerized gunmetal, dark matte polymer, subtle bakelite wood; drained when seized.
  const mTop = seized ? '#717171' : '#656e7b';
  const mHi = seized ? '#8d8d8d' : '#96a1b0';
  const mMid = seized ? '#525252' : '#4a525e';
  const mBot = seized ? '#292929' : '#1e232b';

  const m2Top = seized ? '#545454' : '#464d58';
  const m2Bot = seized ? '#212121' : '#161a20';

  const msTop = seized ? '#9a9a9a' : '#c0c8d2';
  const msBot = seized ? '#595959' : '#68717d';

  const pTop = seized ? '#464646' : '#31363f';
  const pBot = seized ? '#1e1e1e' : '#14171c';

  const wTop = seized ? '#4c4c4c' : '#5e3c2a';
  const wBot = seized ? '#252525' : '#2a1a12';

  const cTop = seized ? '#8a8a8a' : '#e5c16a';
  const cBot = seized ? '#444444' : '#8d6a22';

  const oTop = seized ? '#7c7c7c' : '#66b8b0';
  const oBot = seized ? '#383838' : '#1c3b4c';

  const parts: string[] = [];
  parts.push(`<defs>`
    + `<linearGradient id="${id}m" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${mTop}"/><stop offset="0.14" stop-color="${mHi}"/><stop offset="0.28" stop-color="${mMid}"/><stop offset="0.72" stop-color="${m2Top}"/><stop offset="1" stop-color="${mBot}"/></linearGradient>`
    + `<linearGradient id="${id}m2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${m2Top}"/><stop offset="0.22" stop-color="${mMid}"/><stop offset="1" stop-color="${m2Bot}"/></linearGradient>`
    + `<linearGradient id="${id}ms" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${msTop}"/><stop offset="1" stop-color="${msBot}"/></linearGradient>`
    + `<linearGradient id="${id}p" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${pTop}"/><stop offset="0.25" stop-color="${seized ? '#393939' : '#272b33'}"/><stop offset="1" stop-color="${pBot}"/></linearGradient>`
    + `<linearGradient id="${id}w" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${wTop}"/><stop offset="0.45" stop-color="${seized ? '#3d3d3d' : '#4a2e20'}"/><stop offset="1" stop-color="${wBot}"/></linearGradient>`
    + `<linearGradient id="${id}c" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${cBot}"/><stop offset="0.45" stop-color="${cTop}"/><stop offset="1" stop-color="${cBot}"/></linearGradient>`
    + `<linearGradient id="${id}o" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${oTop}"/><stop offset="1" stop-color="${oBot}"/></linearGradient>`
    + `<linearGradient id="${id}b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f5da91"/><stop offset="0.32" stop-color="#d8aa4a"/><stop offset="0.7" stop-color="#a87d29"/><stop offset="1" stop-color="#6b4d15"/></linearGradient>`
    + `<radialGradient id="${id}v" cx="50%" cy="46%" r="60%"><stop offset="0" stop-color="${legend ? 'rgba(242,178,72,0.14)' : 'rgba(130,152,182,0.06)'}"/><stop offset="1" stop-color="rgba(0,0,0,0)"/></radialGradient>`
    + (legend
      ? `<filter id="${id}g" x="-8%" y="-26%" width="116%" height="152%"><feDropShadow dx="0" dy="0.8" stdDeviation="2.1" flood-color="#f2aa3d" flood-opacity="0.48"/></filter>`
      : '')
    + `</defs>`);

  // Subtle pegboard rack backdrop + soft radial spotlight + two steel support hooks.
  parts.push(`<rect x="0" y="0" width="240" height="72" fill="url(#${id}v)"/>`);
  parts.push(PEGBOARD_BACKDROP);
  const hookMarkup = meta.hooks.map(([hx, hy]) =>
    `<path d="M${hx} ${hy - 4} v7.5 q0 2.6 2.6 2.6 h1.2" stroke="rgba(160,170,184,0.16)" stroke-width="1.8" stroke-linecap="round" fill="none"/>`
    + `<circle cx="${hx}" cy="${hy - 4.5}" r="1.3" fill="rgba(0,0,0,0.55)"/>`,
  ).join('');
  parts.push(`<g class="rack-hooks">${hookMarkup}</g>`);

  // Grounded contact shadow offset gently behind the steel silhouette.
  parts.push(`<ellipse cx="122" cy="65.5" rx="88" ry="3.2" fill="rgba(0,0,0,0.28)"/>`);

  // Main weapon silhouette.
  const gunMarkup = paintShapes(shapes, id, seized);
  parts.push(`<g class="gun"${legend ? ` filter="url(#${id}g)"` : ''}>${gunMarkup}</g>`);

  // Edge wear: light brushed scuffs on exposed metal, growing with battles fought (never kill-count notches).
  const wear = Math.min(12, Math.max(0, Math.floor((o.battles ?? 0) * 1.5)));
  if (wear > 0) {
    const rnd = seed(o.serial ?? modelId);
    const [wx, wy, ww, wh] = meta.wear;
    const marks: string[] = [];
    for (let i = 0; i < wear; i++) {
      const x = wx + rnd() * ww;
      const y = wy + rnd() * wh;
      const l = 2.6 + rnd() * 5.8;
      const dy = (rnd() - 0.5) * 3.2;
      marks.push(`M${x.toFixed(1)} ${y.toFixed(1)} l${l.toFixed(1)} ${dy.toFixed(1)}`);
    }
    parts.push(`<path class="wear" d="${marks.join(' ')}" stroke="rgba(226,232,240,0.32)" stroke-width="0.72" stroke-linecap="round" fill="none"/>`);
  }

  // Lendária: brushed brass inlay bar, subtle engraved scrollwork, muzzle collar, bolt sheen & riveted serial plate.
  if (legend) {
    const { rail, scroll, muzzle, tag, bolt } = meta.legend;
    parts.push(`<rect class="brass" x="${rail[0]}" y="${rail[1]}" width="${rail[2]}" height="1.9" rx="0.4" fill="url(#${id}b)" stroke="#4f380d" stroke-width="0.25"/>`);
    parts.push(`<path class="brass-scroll" d="${scroll}" stroke="url(#${id}b)" stroke-width="0.58" stroke-opacity="0.78" fill="none" stroke-linecap="round"/>`);
    parts.push(`<rect class="brass" x="${muzzle[0]}" y="${muzzle[1]}" width="2.6" height="${muzzle[2]}" rx="0.3" fill="url(#${id}b)" stroke="#4f380d" stroke-width="0.25"/>`);
    if (bolt) {
      parts.push(`<rect class="brass" x="${bolt[0]}" y="${bolt[1]}" width="${bolt[2]}" height="${bolt[3]}" rx="0.4" fill="url(#${id}b)" opacity="0.62"/>`);
    }
    if (o.serial) {
      const tw = Math.max(30, o.serial.length * 4.4 + 8);
      const [tx, ty] = tag;
      parts.push(`<g class="tag">`
        + `<rect x="${tx}" y="${ty}" width="${tw.toFixed(1)}" height="8.2" rx="1.1" fill="url(#${id}b)" stroke="#4b340c" stroke-width="0.45"/>`
        + `<circle cx="${(tx + 1.8).toFixed(1)}" cy="${(ty + 4.1).toFixed(1)}" r="0.55" fill="#4b340c"/>`
        + `<circle cx="${(tx + tw - 1.8).toFixed(1)}" cy="${(ty + 4.1).toFixed(1)}" r="0.55" fill="#4b340c"/>`
        + `<text x="${(tx + tw / 2).toFixed(1)}" y="${(ty + 5.9).toFixed(1)}" text-anchor="middle" font-family="ui-monospace, Menlo, monospace" font-size="5.6" font-weight="700" fill="#2c1e06">${esc(o.serial)}</text>`
        + `</g>`);
    }
  }

  // Apreendida: hanging paper evidence tag on thin twisted wire + slanted double-bordered red-ink police stamp.
  if (seized) {
    const [lx, ly] = meta.tagLoop;
    parts.push(`<g class="ev-tag">`
      + `<path d="M${lx} ${ly} Q${lx - 5} ${ly + 7} ${lx - 11} ${ly + 11.5}" fill="none" stroke="#9b9890" stroke-width="0.65" stroke-dasharray="1.8 0.9"/>`
      + `<g transform="rotate(14 ${lx - 11} ${ly + 11.5})">`
      + `<path d="M${lx - 11} ${ly + 11.5} l-4 -3.2 h-15 v6.4 h15 Z" fill="#cfc8b8" stroke="#5f5a4f" stroke-width="0.45"/>`
      + `<circle cx="${lx - 13.4}" cy="${ly + 11.5}" r="0.85" fill="#18191c"/>`
      + `<line x1="${lx - 27.5}" y1="${ly + 10.4}" x2="${lx - 16.5}" y2="${ly + 10.4}" stroke="#444038" stroke-width="0.6"/>`
      + `<line x1="${lx - 27.5}" y1="${ly + 12.6}" x2="${lx - 19.5}" y2="${ly + 12.6}" stroke="#8a2620" stroke-width="0.55"/>`
      + `</g></g>`);

    const word = esc((o.stamp ?? 'APREENDIDA').toUpperCase());
    const sw = Math.max(76, word.length * 8.2 + 18);
    const sx = Math.min(232 - sw, Math.max(8, 124 - sw / 2));
    parts.push(`<g class="stamp" transform="rotate(-10 124 36)" opacity="0.9">`
      + `<rect x="${sx.toFixed(1)}" y="24" width="${sw.toFixed(1)}" height="23" rx="1.8" fill="rgba(165,24,20,0.09)" stroke="#b82a22" stroke-width="2"/>`
      + `<rect x="${(sx + 2.4).toFixed(1)}" y="26.4" width="${(sw - 4.8).toFixed(1)}" height="18.2" rx="1" fill="none" stroke="#b82a22" stroke-width="0.6" stroke-dasharray="6 1.5"/>`
      + `<text x="${(sx + sw / 2).toFixed(1)}" y="40.2" text-anchor="middle" font-family="'Barlow Condensed', 'Arial Narrow', sans-serif" font-size="14.5" font-weight="800" letter-spacing="1.2" fill="#c02d24">${word}</text>`
      + `<path d="M${(sx + 10).toFixed(1)} 23 l-3 25 M${(sx + sw - 18).toFixed(1)} 23 l-2 25" stroke="rgba(16,18,22,0.28)" stroke-width="1.1" fill="none"/>`
      + `</g>`);
  }

  return `<svg class="gun-art${legend ? ' legend' : ''}${seized ? ' seized' : ''}" viewBox="0 0 240 72" role="img" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">${parts.join('')}</svg>`;
}
