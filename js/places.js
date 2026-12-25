export const normalize = s => s.toLowerCase().replace(/ł/g, 'l').normalize('NFD').replace(/\p{M}/gu, '').trim();

export const folderName = place => (place.id.startsWith('US-') ? `USA – ${place.name}` : place.name);

export function search(places, query, limit = 8) {
  const q = normalize(query);
  if (!q) return [];
  const rank = p => {
    const names = [normalize(p.name), normalize(p.en)];
    if (names.some(n => n.startsWith(q))) return 0;
    if (names.some(n => n.split(/[\s-]+/).some(w => w.startsWith(q)))) return 1;
    return names.some(n => n.includes(q)) ? 2 : 3;
  };
  return places.map(p => [rank(p), p]).filter(([r]) => r < 3)
    .sort((a, b) => a[0] - b[0] || a[1].name.localeCompare(b[1].name, 'pl'))
    .slice(0, limit).map(([, p]) => p);
}

// DC nie jest stanem, ale liczy się jako pobyt w USA.
export function stats(visitedIds) {
  const ids = [...visitedIds];
  const us = ids.filter(id => id.startsWith('US-'));
  return {
    countries: ids.length - us.length + (us.length ? 1 : 0),
    states: us.filter(id => id !== 'US-DC').length,
  };
}

export function plural(n, one, few, many) {
  if (n === 1) return one;
  const d = n % 10, h = n % 100;
  return d >= 2 && d <= 4 && (h < 12 || h > 14) ? few : many;
}

export function upsertMemory(list, memory) {
  const i = list.findIndex(m => m.id === memory.id);
  return i < 0 ? [...list, memory] : list.with(i, { ...list[i], ...memory });
}

export const sortMemories = list => [...list].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
