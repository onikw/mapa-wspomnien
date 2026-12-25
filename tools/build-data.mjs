// Generuje data/world.json i data/states.json. Potrzebne tylko przy aktualizacji map:
//   npm i --no-save world-atlas@2 us-atlas@3 i18n-iso-countries@7 && node tools/build-data.mjs
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
const require = createRequire(process.env.MODULES_FROM || import.meta.url);
const iso = require('i18n-iso-countries');
iso.registerLocale(require('i18n-iso-countries/langs/pl.json'));

const NO_ISO = {
  Kosovo: ['XK', 'Kosowo'],
  Somaliland: ['X-SOMALILAND', 'Somaliland'],
  'N. Cyprus': ['X-NCYPRUS', 'Cypr Północny'],
};
const RENAME = { US: 'USA', GB: 'Wielka Brytania' };

const STATES = `01 AL Alabama|02 AK Alaska|04 AZ Arizona|05 AR Arkansas|06 CA Kalifornia|08 CO Kolorado|09 CT Connecticut|10 DE Delaware|11 DC Dystrykt Kolumbii (Waszyngton)|12 FL Floryda|13 GA Georgia|15 HI Hawaje|16 ID Idaho|17 IL Illinois|18 IN Indiana|19 IA Iowa|20 KS Kansas|21 KY Kentucky|22 LA Luizjana|23 ME Maine|24 MD Maryland|25 MA Massachusetts|26 MI Michigan|27 MN Minnesota|28 MS Missisipi|29 MO Missouri|30 MT Montana|31 NE Nebraska|32 NV Nevada|33 NH New Hampshire|34 NJ New Jersey|35 NM Nowy Meksyk|36 NY Nowy Jork|37 NC Karolina Północna|38 ND Dakota Północna|39 OH Ohio|40 OK Oklahoma|41 OR Oregon|42 PA Pensylwania|44 RI Rhode Island|45 SC Karolina Południowa|46 SD Dakota Południowa|47 TN Tennessee|48 TX Teksas|49 UT Utah|50 VT Vermont|51 VA Wirginia|53 WA Waszyngton (stan)|54 WV Wirginia Zachodnia|55 WI Wisconsin|56 WY Wyoming`;
const states = Object.fromEntries(STATES.split('|').map(s => {
  const [, fips, code, name] = s.match(/^(\d\d) (..) (.+)$/);
  return [fips, { code, name }];
}));

const world = structuredClone(require('world-atlas/countries-50m.json'));
delete world.objects.land;
const seen = new Set();
world.objects.countries.geometries = world.objects.countries.geometries.flatMap(g => {
  const en = g.properties.name;
  if (en.startsWith('Ashmore')) return [];
  const alpha = g.id && iso.numericToAlpha2(g.id);
  const [id, name] = alpha ? [alpha, RENAME[alpha] || iso.getName(alpha, 'pl')] : NO_ISO[en] || [];
  if (!id) return [];
  if (seen.has(id)) throw new Error('Powtórzone id ' + id);
  seen.add(id);
  return [{ ...g, id, properties: { name, en } }];
});

const us = structuredClone(require('us-atlas/states-10m.json'));
delete us.objects.nation; delete us.objects.counties;
us.objects.states.geometries = us.objects.states.geometries.filter(g => states[g.id]).map(g => ({
  ...g, id: 'US-' + states[g.id].code, properties: { name: states[g.id].name, en: g.properties.name },
}));

const out = (name, data) => writeFileSync(new URL(`../data/${name}.json`, import.meta.url), JSON.stringify(data));
out('world', world); out('states', us);
console.log(world.objects.countries.geometries.length, 'krajów i terytoriów,', us.objects.states.geometries.length, 'stanów (z DC)');
