import { describe, expect, it } from 'vitest';
import { createCampaign, hashMorroState } from '../src/sim/strategic/index';
import { createStarterArsenal } from '../src/sim/strategic/arsenal';
import {
  createMemoryStore,
  deleteCampaignSave,
  listCampaignSaves,
  loadCampaign,
  SAVE_VERSION,
  saveCampaign,
} from '../src/ui/storage';

describe('B8 campaign storage', () => {
  it('saves, loads, summarizes, lists, and deletes versioned campaigns cleanly', async () => {
    const store = createMemoryStore();
    const morro1 = createCampaign({ seed: 101 });
    const arsenal1 = createStarterArsenal(morro1);

    const morro2 = createCampaign({ seed: 202 });
    morro2.day = 3;
    morro2.turn = 9;
    const arsenal2 = createStarterArsenal(morro2);

    await saveCampaign('slot-a', { morro: morro1, arsenal: arsenal1, savedAt: 1000 }, store);
    await saveCampaign('slot-b', { morro: morro2, arsenal: arsenal2, heroes: { gato: { xp: 40 } }, savedAt: 2000 }, store);

    const loadedA = await loadCampaign('slot-a', store);
    expect(loadedA).not.toBeNull();
    expect(loadedA!.version).toBe(SAVE_VERSION);
    expect(hashMorroState(loadedA!.morro)).toBe(hashMorroState(morro1));
    expect(Object.keys(loadedA!.arsenal.weapons)).toEqual(Object.keys(arsenal1.weapons));

    // Sorted newest first
    const list = await listCampaignSaves(store);
    expect(list.map((s) => s.slot)).toEqual(['slot-b', 'slot-a']);
    expect(list[0].day).toBe(3);
    expect(list[0].bondeSectors).toBe(4);

    // Corrupt / wrong-version records return null gracefully
    await store.set('bad-slot', '{"version":999}');
    expect(await loadCampaign('bad-slot', store)).toBeNull();

    await deleteCampaignSave('slot-a', store);
    expect(await loadCampaign('slot-a', store)).toBeNull();
    expect((await listCampaignSaves(store)).map((s) => s.slot)).toEqual(['slot-b']);
  });
});
