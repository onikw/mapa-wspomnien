import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { folderName, plural, search, stats, upsertMemory } from '../js/places.js';

const read = (f, o) => JSON.parse(readFileSync(new URL(`../data/${f}.json`, import.meta.url))).objects[o].geometries.map(g => ({ id: g.id, ...g.properties }));
const world = read('world', 'countries'), states = read('states', 'states');

test('mapa ma wszystkie 50 stanów i DC, każde miejsce ma unikalne id i nazwę', () => {
  assert.equal(states.filter(s => s.id !== 'US-DC').length, 50);
  const all = [...world, ...states];
  assert.equal(new Set(all.map(p => p.id)).size, all.length);
  assert.ok(all.every(p => p.name && p.en));
  assert.equal(new Set(all.map(folderName)).size, all.length);
});
test('szuka po polsku, bez ogonków i po angielsku', () => {
  const all = [...world, ...states];
  assert.equal(search(all, 'kaliforn')[0].id, 'US-CA');
  assert.equal(search(all, 'california')[0].id, 'US-CA');
  assert.equal(search(all, 'wlochy')[0].id, 'IT');
  assert.deepEqual(search(all, '  '), []);
});
test('stany liczą się razem jako jeden kraj, DC nie jest stanem', () => {
  assert.deepEqual(stats(['PL', 'US-UT', 'US-NV', 'US-DC']), { countries: 2, states: 2 });
  assert.deepEqual(stats([]), { countries: 0, states: 0 });
});
test('polska odmiana', () => {
  assert.deepEqual([1, 3, 5, 12, 22].map(n => plural(n, 'a', 'b', 'c')), ['a', 'b', 'c', 'c', 'b']);
});
test('edycja wspomnienia zachowuje autora', () => {
  assert.deepEqual(upsertMemory([{ id: 1, title: 'a', author: 'X' }], { id: 1, title: 'b' }), [{ id: 1, title: 'b', author: 'X' }]);
});
