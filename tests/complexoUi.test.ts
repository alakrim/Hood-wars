import { describe, expect, it } from 'vitest';
import { campHeard } from '../src/content/banter';
import { createCampaign, MORRO_LADEIRA_TORTA, type ChronicleEntry, type MorroState } from '../src/sim/strategic/index';
import { createNewCampaignBundle } from '../src/ui/campaign';
import { summarizeSave } from '../src/ui/storage';
import { stingersFor, stingSnapshot } from '../src/ui/stinger';

const entry = (m: MorroState, kind: ChronicleEntry['kind'], sectorId: string, faction?: ChronicleEntry['faction']): ChronicleEntry => ({
  turn: m.turn, day: m.day, tod: m.tod, kind, sectorId, faction, params: { sector: sectorId },
});

describe('E4 · the campaign UI on the Complexo', () => {
  it('a new campaign starts the bonde small on the Complexo; the M1 hill is still there to pick', () => {
    const b = createNewCampaignBundle(7);
    expect(b.morro.graphId).toBe('complexo');
    expect(b.morro.factionOrder.length).toBe(5);
    const mine = Object.values(b.morro.sectors).filter((s) => s.owner === 'bonde').length;
    expect(mine).toBe(2);
    // the bonde's two heroes are on the morro with it
    expect(b.morro.squads.filter((q) => q.faction === 'bonde').flatMap((q) => q.heroes.map((h) => h.id)).sort()).toEqual(['gato', 'mira']);
    const old = createNewCampaignBundle(7, MORRO_LADEIRA_TORTA);
    expect(old.morro.graphId).toBe('ladeira-torta');
    expect(old.morro.factionOrder).toEqual(['bonde', 'firma']);
  });

  it('the save card counts the bonde against the whole morro', () => {
    const b = createNewCampaignBundle(3);
    const s = summarizeSave({ version: 1, slot: 'autosave', savedAt: 1, morro: b.morro, arsenal: b.arsenal, heroes: {} });
    expect(s.bondeSectors).toBe(2);
    expect(s.totalSectors).toBe(33);
  });

  it('a rival Carregamento or baile across the hill waits for the Crônica; near the bonde it still plays', () => {
    const m = createNewCampaignBundle(5).morro;
    const prev = stingSnapshot(m);
    m.chronicle.push(entry(m, 'convoySpawn', 'ent-linha', 'firma'), entry(m, 'baile', 'samba', 'velha'));
    const near = (e: ChronicleEntry) => e.faction === 'bonde' || ['boca-sul', 'beco-sapo', 'feira'].includes(e.sectorId ?? '');
    expect(stingersFor(prev, m, near).map((s) => s.kind)).toEqual([]);
    // without a filter (the M1 hill) every convoy still gets its stinger
    expect(stingersFor(prev, m).map((s) => s.kind).sort()).toEqual(['baile', 'convoy']);
    m.chronicle.push(entry(m, 'convoySpawn', 'feira', 'areal'));
    expect(stingersFor(prev, m, near).map((s) => s.kind)).toEqual(['convoy']);
    // an Operação is everyone's business
    m.chronicle.push(entry(m, 'operacao', 'topo'));
    expect(stingersFor(prev, m, near).map((s) => s.kind)).toContain('operacao');
  });

  it('the radio claims a clean Denúncia only when it can be sure whose it was', () => {
    const m = createNewCampaignBundle(9).morro;
    const prev = { tod: m.tod, chron: m.chronicle.length };
    // a call on a rival's sector, five crews on the hill: could have been anyone
    m.chronicle.push(entry(m, 'denuncia', 'jaqueira'));
    expect(campHeard(prev, m, 'bonde')).toEqual([]);
    // a call on ours: somebody did it to us
    m.chronicle.push(entry(m, 'denuncia', 'boca-sul'));
    expect(campHeard(prev, m, 'bonde').map((h) => `${h.cue}.${h.side}`)).toEqual(['denuncia.them']);
    // two crews (the M1 hill): one that didn't land on us was ours, as before
    const two = createCampaign({ seed: 2 });
    const p2 = { tod: two.tod, chron: two.chronicle.length };
    two.chronicle.push(entry(two, 'denuncia', 'boca-leste'));
    expect(campHeard(p2, two, 'bonde').map((h) => `${h.cue}.${h.side}`)).toEqual(['denuncia.us']);
  });
});
