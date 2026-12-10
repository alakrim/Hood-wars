import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { WEAPON_MODELS } from '../src/content/weapons';
import { EN } from '../src/i18n/en';
import { PT } from '../src/i18n/pt';
import { VOICE_PT } from '../src/i18n/voice.pt';
import { LINK_HEX } from '../src/render/strategic';
import { createCampaign, type ChronicleEntry, type MorroState } from '../src/sim/strategic/index';
import { assignTemplate } from '../src/ui/deploy';
import { STING_MAX, stingersFor, stingSnapshot } from '../src/ui/stinger';
import { WEAPON_ART_IDS, weaponSvg } from '../src/ui/weaponSvg';

/** Every tag's attributes, so a doubled attribute (invalid SVG, silently dropped by parsers) fails the test. */
function dupAttrs(svg: string): string[] {
  const bad: string[] = [];
  for (const tag of svg.match(/<[a-zA-Z][^>]*>/g) ?? []) {
    const names = [...tag.matchAll(/\s([a-zA-Z:-]+)="/g)].map((m) => m[1]);
    if (new Set(names).size !== names.length) bad.push(tag.slice(0, 60));
  }
  return bad;
}

const marks = (svg: string) => {
  const d = svg.match(/class="wear" d="([^"]*)"/);
  return d ? (d[1].match(/M/g) ?? []).length : 0;
};

describe('C4 · Gun Wall art (weaponSvg)', () => {
  it('draws every weapon model, with no placeholder classes left and no doubled attributes', () => {
    expect([...WEAPON_ART_IDS].sort()).toEqual(Object.keys(WEAPON_MODELS).sort());
    for (const id of WEAPON_ART_IDS) {
      const svg = weaponSvg(id);
      expect(svg.startsWith('<svg class="gun-art')).toBe(true);
      expect(svg.endsWith('</svg>')).toBe(true);
      expect(svg).toContain('viewBox="0 0 240 72"');
      expect(svg).not.toMatch(/class="[MPDL]"/);
      expect(dupAttrs(svg)).toEqual([]);
    }
  });

  it('gives each drawing its own gradient ids, so two cards never share defs', () => {
    const a = weaponSvg('fuzil-762').match(/id="(vg\d+)m"/)![1];
    const b = weaponSvg('fuzil-762').match(/id="(vg\d+)m"/)![1];
    expect(a).not.toBe(b);
  });

  it('marks a Lendária with brass, a glow and its serial; an Apreendida with a stamp and no brass', () => {
    const leg = weaponSvg('carabina-556', { legendary: true, serial: 'CB-0042', battles: 3 });
    expect(leg).toContain('class="brass"');
    expect(leg).toContain('feDropShadow');
    expect(leg).toContain('CB-0042');
    expect(leg).toContain('gun-art legend');
    const seized = weaponSvg('carabina-556', { legendary: true, seized: true, stamp: 'apreendida' });
    expect(seized).toContain('class="stamp"');
    expect(seized).toContain('APREENDIDA');
    expect(seized).not.toContain('class="brass"');
    expect(seized).toContain('seized');
  });

  it('escapes the serial and the stamp text', () => {
    const svg = weaponSvg('sub-9', { legendary: true, serial: '<x&"y>' });
    expect(svg).not.toContain('<x');
    expect(svg).toContain('&#60;x&#38;&#34;y&#62;');
    const st = weaponSvg('sub-9', { seized: true, stamp: '</svg><script>' });
    expect(st).not.toMatch(/<script/i);
    expect(st.match(/<svg/gi)?.length).toBe(1);
  });

  it('wears with battles: none when new, more later, capped, the same for the same serial', () => {
    expect(marks(weaponSvg('fuzil-762', { serial: 'A', battles: 0 }))).toBe(0);
    const two = marks(weaponSvg('fuzil-762', { serial: 'A', battles: 2 }));
    const six = marks(weaponSvg('fuzil-762', { serial: 'A', battles: 6 }));
    expect(two).toBeGreaterThan(0);
    expect(six).toBeGreaterThan(two);
    expect(marks(weaponSvg('fuzil-762', { serial: 'A', battles: 400 }))).toBe(12);
    const strip = (s: string) => s.replace(/vg\d+/g, 'vg');
    expect(strip(weaponSvg('fuzil-762', { serial: 'A', battles: 5 }))).toBe(strip(weaponSvg('fuzil-762', { serial: 'A', battles: 5 })));
  });
});

describe('C4 · Stingers', () => {
  const morro = (): MorroState => createCampaign({ seed: 7 });
  const entry = (m: MorroState, kind: ChronicleEntry['kind'], sector: string): ChronicleEntry =>
    ({ turn: m.turn, day: m.day, tod: m.tod, kind, params: { sector } });

  it('plays only the day card when the campaign opens', () => {
    const m = morro();
    const s = stingersFor(undefined, m);
    expect(s.map((x) => x.kind)).toEqual(['day']);
    expect(s[0].params).toEqual({ day: m.day, tod: m.tod });
  });

  it('stays quiet when nothing changed', () => {
    const m = morro();
    expect(stingersFor(stingSnapshot(m), m)).toEqual([]);
  });

  it('turns new Crônica entries into one card per kind, most serious first, with every sector named', () => {
    const m = morro();
    const prev = stingSnapshot(m);
    m.chronicle.push(entry(m, 'baile', 'Quadra'), entry(m, 'operacao', 'Largo'), entry(m, 'mutirao', 'Feira'), entry(m, 'operacao', 'Curva'));
    const s = stingersFor(prev, m);
    expect(s.map((x) => x.kind)).toEqual(['operacao', 'baile']);
    expect(s[0].where).toEqual(['Largo', 'Curva']);
  });

  it(`never queues more than ${STING_MAX}, and the Hora do Baque always makes it, last`, () => {
    const m = morro();
    const prev = stingSnapshot(m);
    m.tod = m.tod === 'noite' ? 'madrugada' : 'noite';
    m.chronicle.push(entry(m, 'ocupacao', 'A'), entry(m, 'operacao', 'B'), entry(m, 'convoySpawn', 'C'), entry(m, 'baile', 'D'));
    m.phase = 'baque';
    const s = stingersFor(prev, m);
    expect(s.length).toBe(STING_MAX);
    expect(s.map((x) => x.kind)).toEqual(['day', 'ocupacao', 'baque']);
  });

  it('has nothing to say once the war is over', () => {
    const m = morro();
    m.phase = 'ended';
    expect(stingersFor(undefined, m)).toEqual([]);
  });
});

describe('C4 · Auto-posicionar', () => {
  type P = Parameters<typeof assignTemplate>[1][number];
  const sp = (kit: P['kit'], anchor: number, reserve = false): P =>
    ({ id: `${kit}${anchor}`, kit, anchor, facing: 0, posture: 'segurar', heroes: [], reserve }) as P;
  /** Node 20 is a laje only climbers can leave. */
  const fits = (p: P, kit: P['kit'], taken: ReadonlySet<number>) =>
    !!p.reserve || (!taken.has(p.anchor) && (p.anchor !== 20 || kit === 'cria' || kit === 'olheiro'));

  it('matches by kit first, in the plan\'s order', () => {
    const out = assignTemplate([{ kit: 'cria' }, { kit: 'contencao' }, { kit: 'contencao' }],
      [sp('contencao', 10), sp('cria', 20), sp('contencao', 30)], fits);
    expect(out.map((p) => p?.anchor)).toEqual([20, 10, 30]);
  });

  it('falls back to any spot the kit can leave, and never puts a non-climber on a climber\'s laje', () => {
    const out = assignTemplate([{ kit: 'contencao' }, { kit: 'barricadeiro' }], [sp('cria', 20), sp('olheiro', 40)], fits);
    expect(out[0]?.anchor).toBe(40);
    expect(out[1]).toBeNull();
  });

  it('never gives two squads the same spot, and hands out the plan\'s Reforço slots', () => {
    const out = assignTemplate([{ kit: 'contencao' }, { kit: 'contencao' }, { kit: 'cria' }],
      [sp('contencao', 10), sp('contencao', 10), sp('cria', 0, true)], fits);
    expect(out[0]?.anchor).toBe(10);
    expect(out[1]).toBeNull();
    expect(out[2]?.reserve).toBe(true);
  });
});

describe('C4 · strings and legend', () => {
  const keys = [
    'arsenal.stamp', 'camp.res', 'camp.atencao', 'camp.atencao.d', 'camp.dono', 'camp.dono.d', 'camp.topo', 'camp.heatBar.d',
    'camp.heatBar.ticks', 'camp.legend', 'camp.panel.hide', 'camp.panel.show', 'camp.hint.first', 'hint.dismiss',
    'sting.day', 'sting.baque', 'sting.baque.sub', 'sting.operacao', 'sting.ocupacao', 'sting.convoy', 'sting.baile',
    'sting.baileBroken', 'deploy.auto', 'deploy.hint.first', 'kbd.hints', 'kbd.hints.live', 'hud.paused',
    'tpl.escadaria', 'tpl.becos', 'tpl.lajes', 'tpl.fechaEntrada', 'tpl.lajesAltas', 'tpl.defesaElastica',
  ];
  it('has every C4 key in Carioca and in English', () => {
    const pt = PT as Record<string, string>;
    const en = EN as Record<string, string>;
    for (const k of keys) {
      expect(pt[k], k).toBeTruthy();
      expect(en[k], k).toBeTruthy();
    }
  });

  it('explains every route kind, in the colours the morro draws them', () => {
    const pt = PT as Record<string, string>;
    const en = EN as Record<string, string>;
    for (const k of Object.keys(LINK_HEX)) {
      expect(pt[`camp.link.${k}`]).toBeTruthy();
      expect(pt[`camp.link.${k}.d`]).toBeTruthy();
      expect(en[`camp.link.${k}.d`]).toBeTruthy();
      expect(LINK_HEX[k as keyof typeof LINK_HEX].color).toMatch(/^#[0-9a-f]{6}$/);
    }
  });
});

describe('i18n · every key the code asks for exists', () => {
  it('each literal t(\'…\') key in the UI, render, content and audio code has a pt and an en string', () => {
    const pt = { ...PT, ...VOICE_PT } as Record<string, string>;
    const en = EN as Record<string, string>;
    const missing: string[] = [];
    for (const dir of ['src/ui', 'src/render', 'src/content', 'src/audio']) {
      for (const f of readdirSync(dir)) {
        if (!f.endsWith('.ts')) continue;
        const src = readFileSync(`${dir}/${f}`, 'utf8');
        for (const m of src.matchAll(/\bt\(\s*'([a-zA-Z0-9_.]+)'/g)) {
          if (!(m[1] in pt) || !(m[1] in en)) missing.push(`${dir}/${f}: ${m[1]}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });
});
