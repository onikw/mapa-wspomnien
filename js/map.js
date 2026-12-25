/* global d3, topojson */
// Mapa-zdrapka: nieodwiedzone miejsca są pod złotą folią, odwiedzone odsłaniają kolor.
const INKS = ['#ff7a66', '#ffd04f', '#63cfa8', '#7fbdf5', '#f7a3c4', '#b7a2f2'];
const calm = matchMedia('(prefers-reduced-motion: reduce)');

function paint(objects) {
  const near = topojson.neighbors(objects);
  objects.forEach((g, i) => {
    const used = new Set(near[i].map(j => objects[j].ink));
    const start = i % INKS.length;
    g.ink = INKS.map((_, k) => INKS[(start + k) % INKS.length]).find(c => !used.has(c)) || INKS[start];
  });
  return new Map(objects.map(g => [g.id, g.ink]));
}

export async function createMap(svgNode, onPick) {
  const [world, us] = await Promise.all(['world', 'states'].map(async n => {
    const r = await fetch(`data/${n}.json`);
    if (!r.ok) throw new Error('Nie udało się wczytać mapy. Odśwież stronę.');
    return r.json();
  }));
  const countries = world.objects.countries, states = us.objects.states;
  const inks = new Map([...paint(countries.geometries), ...paint(states.geometries)]);
  const features = [
    ...topojson.feature(world, countries).features.filter(f => f.id !== 'US'),
    ...topojson.feature(us, states).features,
  ];
  const places = features.map(f => ({ id: f.id, ...f.properties }));
  const byId = new Map(features.map(f => [f.id, f]));

  const svg = d3.select(svgNode);
  const layer = svg.append('g');
  // Odwzorowanie Millera: południki są pionowe, więc stany nie wychodzą pochylone.
  const projection = d3.geoProjection((x, y) => [x, 1.25 * Math.log(Math.tan(Math.PI / 4 + 0.4 * y))]);
  const path = d3.geoPath(projection).digits(2);
  const shapes = layer.selectAll('path').data(features, f => f.id).join('path')
    .attr('class', 'place').attr('data-id', f => f.id)
    .on('click', (e, f) => onPick(f.id));
  shapes.append('title').text(f => f.properties.name);

  let size = [0, 0];
  const zoom = d3.zoom().scaleExtent([1, 60]).on('zoom', e => layer.attr('transform', e.transform));
  svg.call(zoom).on('dblclick.zoom', null);

  function layout() {
    const { width, height } = svgNode.getBoundingClientRect();
    if (!width || (width === size[0] && height === size[1])) return;
    const first = !size[0];
    size = [width, height];
    svg.attr('viewBox', `0 0 ${width} ${height}`);
    // Na wąskim ekranie świat wypełnia wysokość bardziej niż szerokość, inaczej byłby paskiem.
    const w = Math.max(width - 24, Math.min(height * 1.1, 900));
    projection.fitExtent([[(width - w) / 2, 70], [(width + w) / 2, height - 20]], { type: 'Sphere' });
    shapes.attr('d', path);
    zoom.extent([[0, 0], [width, height]]).translateExtent([[Math.min(0, (width - w) / 2) - 40, -40], [Math.max(width, (width + w) / 2) + 40, height + 40]]);
    if (first) svg.call(zoom.transform, d3.zoomIdentity);
    else svg.call(zoom.scaleBy, 1);
  }
  new ResizeObserver(layout).observe(svgNode);
  layout();

  const go = t => (calm.matches ? svg : svg.transition().duration(700)).call(zoom.transform, t);
  function frame([[x0, y0], [x1, y1]], max = 9, fill = 0.6) {
    const [w, h] = size;
    const wide = w > 760, open = document.body.classList.contains('panel-open');
    const free = [open && wide ? w - 400 : w, open && !wide ? h * 0.45 : h];
    const k = Math.max(1, Math.min(max, fill / Math.max((x1 - x0) / free[0], (y1 - y0) / free[1])));
    go(d3.zoomIdentity.translate(free[0] / 2, free[1] / 2 + (open && !wide ? 50 : 0)).scale(k).translate(-(x0 + x1) / 2, -(y0 + y1) / 2));
  }

  let visited = new Set();
  function scratch(node, f) {
    const [[x0, y0], [x1, y1]] = path.bounds(f);
    const rows = 7, step = (y1 - y0) / rows, id = 'clip-' + f.id;
    const clip = layer.append('clipPath').attr('id', id);
    clip.append('path').attr('d', path(f));
    const points = d3.range(rows + 2).map(i => [i % 2 ? x1 : x0, y0 + step * (i - 0.5)]);
    const line = layer.append('g').attr('clip-path', `url(#${id})`).attr('pointer-events', 'none')
      .append('path').attr('d', 'M' + points.join('L')).attr('fill', 'none').attr('stroke', inks.get(f.id)).attr('stroke-width', step * 2.4);
    const len = line.node().getTotalLength();
    line.attr('stroke-dasharray', len).attr('stroke-dashoffset', len)
      .transition().duration(750).ease(d3.easeCubicInOut).attr('stroke-dashoffset', 0)
      .on('end interrupt', function () {
        d3.select(node).style('fill', visited.has(f.id) ? inks.get(f.id) : null);
        this.parentNode.remove(); clip.remove();
      });
  }

  return {
    places,
    ink: id => inks.get(id),
    setVisited(next, animate = false) {
      const before = visited;
      visited = new Set(next);
      shapes.each(function (f) {
        const on = visited.has(f.id);
        if (on === before.has(f.id)) return;
        if (on && animate && !calm.matches) scratch(this, f);
        else d3.select(this).style('fill', on ? inks.get(f.id) : null);
      });
    },
    select(id) { shapes.classed('selected', f => f.id === id).filter(f => f.id === id).raise(); },
    focus(id) { frame(path.bounds(byId.get(id))); },
    showUsa() { frame(path.bounds({ type: 'MultiPoint', coordinates: [[-125, 49], [-67, 47], [-81, 25], [-117, 32]] }), 9, 0.85); },
    showWorld() { go(d3.zoomIdentity); },
    zoomBy(k) { (calm.matches ? svg : svg.transition().duration(250)).call(zoom.scaleBy, k); },
  };
}
