import { describe, expect, it } from 'vitest';
import { ALL_PROMPTS } from '../src/data/index.ts';
import { normalizeText } from '../src/engine/matcher.ts';
import { CATEGORIES } from '../src/engine/constants.ts';
import type { CategoryId } from '../src/types.ts';

describe('football prompt dataset integrity', () => {
  it('contains 35 unique prompts evenly distributed across all 5 categories', () => {
    expect(ALL_PROMPTS).toHaveLength(35);

    const ids = new Set(ALL_PROMPTS.map((p) => p.id));
    expect(ids.size).toBe(35);

    for (const catId of Object.keys(CATEGORIES) as CategoryId[]) {
      const count = ALL_PROMPTS.filter((p) => p.category === catId).length;
      expect(count).toBe(7);
    }
  });

  it('gives every prompt balanced tiers including tap-in, too-clever, deep-cut, and at least two krillions', () => {
    for (const prompt of ALL_PROMPTS) {
      const tiers = new Set(prompt.answers.map((a) => a.tier));
      expect(tiers.has('tap-in'), `${prompt.id} missing tap-in`).toBe(true);
      expect(tiers.has('too-clever'), `${prompt.id} missing too-clever`).toBe(true);
      expect(tiers.has('deep-cut'), `${prompt.id} missing deep-cut`).toBe(true);
      expect(tiers.has('krillion'), `${prompt.id} missing krillion`).toBe(true);
      const krillionCount = prompt.answers.filter((a) => a.tier === 'krillion').length;
      expect(krillionCount, `${prompt.id} needs >=2 krillions`).toBeGreaterThanOrEqual(2);
      expect(prompt.answers.length, `${prompt.id} too few answers`).toBeGreaterThanOrEqual(13);
      expect(prompt.hint, `${prompt.id} must not contain spoiler hints`).toBeUndefined();
    }
  });

  it('has no duplicate normalized display names or colliding aliases within any prompt', () => {
    for (const prompt of ALL_PROMPTS) {
      const seen = new Map<string, string>();
      for (const entry of prompt.answers) {
        const forms = [entry.display, ...(entry.aliases ?? [])];
        for (const form of forms) {
          const norm = normalizeText(form);
          expect(norm.length, `Empty form in ${prompt.id}`).toBeGreaterThan(0);
          const prev = seen.get(norm);
          if (prev && prev !== entry.display) {
            throw new Error(
              `Collision in prompt "${prompt.id}": normalized "${norm}" maps to both "${prev}" and "${entry.display}"`,
            );
          }
          seen.set(norm, entry.display);
        }
      }
    }
  });
});
