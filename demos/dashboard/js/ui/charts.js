/**
 * Hand-drawn SVG charts — no charting library.
 *
 * The drawing functions (`lineChartSvg`, `sparklineSvg`, `donutSvg`) are pure:
 * numbers in, SVG string out, so they can be checked in Node. `mountLineChart`
 * adds what needs a browser: responsive re-draw, crosshair, tooltip, keyboard.
 *
 * Conventions:
 *  - Time runs left→right even though the UI is RTL. Numbers and maths read
 *    left-to-right in Arabic too, and this is what Arabic analytics tools
 *    do — so the chart area is explicitly `direction: ltr`.
 *  - Marks stay thin and quiet (2px line, ~10% area wash, hairline grid);
 *    colours come from CSS custom properties so both themes are covered.
 */

import { fmtNumber } from '../core/format.js';
import { esc } from './dom.js';

const f = (n) => (Math.round(n * 100) / 100).toString();

/** Round the axis maximum up to a "nice" number and return its ticks. */
export function niceScale(maxValue, intervals = 4) {
  if (!(maxValue > 0)) return { max: 100, ticks: [0, 25, 50, 75, 100] };
  const rough = maxValue / intervals;
  const magnitude = Math.pow(10, Math.floor(Math.log10(rough)));
  const normalized = rough / magnitude;
  const nice = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 2.5 ? 2.5 : normalized <= 5 ? 5 : 10;
  const step = nice * magnitude;
  const count = Math.ceil(maxValue / step - 1e-9);
  const ticks = [];
  for (let i = 0; i <= count; i++) ticks.push(Math.round(i * step * 100) / 100);
  return { max: ticks[ticks.length - 1], ticks };
}

/**
 * Monotone cubic interpolation (Fritsch–Carlson): a smooth curve through the
 * points that never overshoots them — important for money, where a spline
 * dipping below zero between two days would be a lie.
 * @param {{x: number, y: number}[]} points sorted by x
 */
export function smoothPath(points) {
  const n = points.length;
  if (n === 0) return '';
  let d = `M${f(points[0].x)},${f(points[0].y)}`;
  if (n === 1) return d;
  if (n === 2) return `${d} L${f(points[1].x)},${f(points[1].y)}`;

  const dx = [];
  const slope = [];
  for (let i = 0; i < n - 1; i++) {
    dx.push(points[i + 1].x - points[i].x);
    slope.push((points[i + 1].y - points[i].y) / dx[i]);
  }
  const tangent = [slope[0]];
  for (let i = 1; i < n - 1; i++) {
    if (slope[i - 1] * slope[i] <= 0) {
      tangent.push(0); // local extremum: flat tangent keeps the curve inside the data
    } else {
      const w1 = 2 * dx[i] + dx[i - 1];
      const w2 = dx[i] + 2 * dx[i - 1];
      tangent.push((w1 + w2) / (w1 / slope[i - 1] + w2 / slope[i]));
    }
  }
  tangent.push(slope[n - 2]);

  for (let i = 0; i < n - 1; i++) {
    const c1x = points[i].x + dx[i] / 3;
    const c1y = points[i].y + (tangent[i] * dx[i]) / 3;
    const c2x = points[i + 1].x - dx[i] / 3;
    const c2y = points[i + 1].y - (tangent[i + 1] * dx[i]) / 3;
    d += ` C${f(c1x)},${f(c1y)} ${f(c2x)},${f(c2y)} ${f(points[i + 1].x)},${f(points[i + 1].y)}`;
  }
  return d;
}

/**
 * Line + area chart with an optional comparison series.
 * @param {object} options
 * @param {number} options.width   pixel width (the SVG is drawn 1:1, never stretched)
 * @param {number} [options.height]
 * @param {number[]} options.current
 * @param {number[]|null} [options.previous] same length as `current`
 * @param {string[]} options.labels x-axis label per point (only some are drawn)
 * @returns {{svg: string, geometry: object}} geometry maps point index → pixels
 */
export function lineChartSvg({ width, height = 280, current, previous = null, labels }) {
  const pad = { top: 14, right: 24, bottom: 30, left: 54 };
  const plotW = Math.max(10, width - pad.left - pad.right);
  const plotH = Math.max(10, height - pad.top - pad.bottom);
  const baseY = pad.top + plotH;
  const n = current.length;

  const scale = niceScale(Math.max(0, ...current, ...(previous || [])));
  const xAt = (i) => pad.left + (n === 1 ? plotW / 2 : (i / (n - 1)) * plotW);
  const yAt = (value) => baseY - (value / scale.max) * plotH;

  const xs = current.map((_, i) => xAt(i));
  const ys = current.map((value) => yAt(value));
  const prevYs = previous ? previous.map((value) => yAt(value)) : null;

  // Horizontal gridlines + y-axis ticks (solid hairlines; the baseline is a touch stronger).
  const grid = scale.ticks
    .map((tick) => {
      const y = f(yAt(tick));
      return `<line class="${tick === 0 ? 'lc__base' : 'lc__grid'}" x1="${pad.left}" x2="${f(pad.left + plotW)}" y1="${y}" y2="${y}"/>
        <text class="lc__tick" x="${pad.left - 10}" y="${y}" dy="0.35em" text-anchor="end">${fmtNumber(tick)}</text>`;
    })
    .join('');

  // X-axis labels: as many as fit without touching, always anchored on the latest point.
  const maxLabels = Math.max(2, Math.floor(plotW / 84));
  const every = Math.max(1, Math.ceil(n / maxLabels));
  const xLabels = labels
    .map((label, i) =>
      (n - 1 - i) % every === 0
        ? `<text class="lc__tick lc__tick--x" x="${f(xs[i])}" y="${f(baseY + 20)}" text-anchor="middle" direction="rtl">${esc(label)}</text>`
        : '',
    )
    .join('');

  const linePath = smoothPath(xs.map((x, i) => ({ x, y: ys[i] })));
  const areaPath = n > 1 ? `${linePath} L${f(xs[n - 1])},${f(baseY)} L${f(xs[0])},${f(baseY)} Z` : '';
  const prevPath = prevYs ? smoothPath(xs.map((x, i) => ({ x, y: prevYs[i] }))) : '';

  const svg = `
    <svg class="lc" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="lc-wash" x1="0" y1="0" x2="0" y2="1">
          <stop class="lc__stop-a" offset="0"/>
          <stop class="lc__stop-b" offset="1"/>
        </linearGradient>
      </defs>
      ${grid}
      ${xLabels}
      ${prevPath ? `<path class="lc__prev" d="${prevPath}"/>` : ''}
      ${areaPath ? `<path class="lc__area" d="${areaPath}" fill="url(#lc-wash)"/>` : ''}
      <path class="lc__line" d="${linePath}"/>
      <circle class="lc__end" cx="${f(xs[n - 1])}" cy="${f(ys[n - 1])}" r="4"/>
      <line class="lc__cursor" x1="0" x2="0" y1="${pad.top}" y2="${f(baseY)}"/>
      <circle class="lc__dot lc__dot--prev" r="4"/>
      <circle class="lc__dot" r="5"/>
    </svg>`;

  return { svg, geometry: { xs, ys, prevYs, width, height, pad } };
}

/** Tiny trend line for KPI cards. Stretches to its box (stroke stays 1.5px). */
export function sparklineSvg(values, { width = 96, height = 32 } = {}) {
  const n = values.length;
  if (!n) return '';
  const max = Math.max(...values, 0) || 1;
  const points = values.map((value, i) => ({
    x: n === 1 ? width / 2 : 1 + (i / (n - 1)) * (width - 2),
    y: height - 2 - (Math.max(0, value) / max) * (height - 6),
  }));
  const line = smoothPath(points);
  const area = `${line} L${f(points[n - 1].x)},${height} L${f(points[0].x)},${height} Z`;
  return `<svg class="spark" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" aria-hidden="true" focusable="false"><path class="spark__area" d="${area}"/><path class="spark__line" d="${line}" vector-effect="non-scaling-stroke"/></svg>`;
}

/**
 * Donut chart. Segments are separated by a small gap in the surface colour
 * (never by an outline), and start at 12 o'clock going clockwise.
 * @param {{id: string, label: string, value: number, color: string}[]} segments
 *        `color` is any CSS colour, typically `var(--st-new)`.
 */
export function donutSvg(segments, { size = 168, thickness = 20, gap = 2 } = {}) {
  const center = size / 2;
  const outer = center - 1;
  const inner = outer - thickness;
  const mid = (outer + inner) / 2;
  const total = segments.reduce((sum, s) => sum + Math.max(0, s.value), 0);
  const visible = segments.filter((s) => s.value > 0);
  const open = `<svg class="donut__svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-hidden="true" focusable="false">`;

  if (!total) {
    return `${open}<circle class="donut__empty" cx="${center}" cy="${center}" r="${f(mid)}" stroke-width="${thickness}"/></svg>`;
  }
  if (visible.length === 1) {
    // A full ring cannot be drawn as an arc (start == end), so use a stroked circle.
    const s = visible[0];
    return `${open}<circle class="donut__ring" data-k="${esc(s.id)}" style="--seg:${s.color}" cx="${center}" cy="${center}" r="${f(mid)}" stroke-width="${thickness}"/></svg>`;
  }

  const point = (radius, angle) => `${f(center + radius * Math.cos(angle))},${f(center + radius * Math.sin(angle))}`;
  const gapAngle = gap / mid;
  let angle = -Math.PI / 2;
  const paths = visible
    .map((s) => {
      const sweep = (s.value / total) * Math.PI * 2;
      let a0 = angle + gapAngle / 2;
      let a1 = angle + sweep - gapAngle / 2;
      if (a1 <= a0) {
        // Too thin for a gap: keep the sliver visible rather than dropping it.
        a0 = angle;
        a1 = angle + sweep;
      }
      angle += sweep;
      const large = a1 - a0 > Math.PI ? 1 : 0;
      const d = `M${point(outer, a0)} A${f(outer)},${f(outer)} 0 ${large} 1 ${point(outer, a1)} L${point(inner, a1)} A${f(inner)},${f(inner)} 0 ${large} 0 ${point(inner, a0)} Z`;
      return `<path class="donut__seg" data-k="${esc(s.id)}" style="--seg:${s.color}" d="${d}"><title>${esc(s.label)}: ${fmtNumber(s.value)}</title></path>`;
    })
    .join('');
  return `${open}${paths}</svg>`;
}

/**
 * Mount an interactive, responsive line chart.
 *
 * @param {HTMLElement} host   focusable container (the view gives it a label)
 * @param {() => {current: number[], previous: number[]|null, labels: string[], tooltip: (index: number) => string}} getData
 *        `tooltip(i)` returns trusted HTML for point i.
 * @returns {{refresh: () => void, destroy: () => void}}
 */
export function mountLineChart(host, getData) {
  host.innerHTML = '<div class="chart__plot"></div><div class="chart__tip" hidden></div>';
  const plot = host.firstElementChild;
  const tip = host.lastElementChild;
  let geometry = null;
  let data = null;
  let width = 0;
  let active = -1;

  function render() {
    const nextWidth = Math.floor(host.clientWidth);
    if (nextWidth < 60) return; // not laid out yet (hidden tab, zero-width parent)
    width = nextWidth;
    data = getData();
    const drawn = lineChartSvg({ width, height: width < 480 ? 220 : 280, ...data });
    plot.innerHTML = drawn.svg;
    geometry = drawn.geometry;
    if (active >= 0 && active < geometry.xs.length) show(active);
    else hide();
  }

  function show(index) {
    if (!geometry) return;
    active = Math.max(0, Math.min(geometry.xs.length - 1, index));
    const x = geometry.xs[active];
    const svg = plot.firstElementChild;
    svg.classList.add('is-active');

    const cursor = svg.querySelector('.lc__cursor');
    cursor.setAttribute('x1', f(x));
    cursor.setAttribute('x2', f(x));
    const dot = svg.querySelector('.lc__dot:not(.lc__dot--prev)');
    dot.setAttribute('cx', f(x));
    dot.setAttribute('cy', f(geometry.ys[active]));
    const prevDot = svg.querySelector('.lc__dot--prev');
    if (geometry.prevYs) {
      prevDot.setAttribute('cx', f(x));
      prevDot.setAttribute('cy', f(geometry.prevYs[active]));
      prevDot.style.display = '';
    } else {
      prevDot.style.display = 'none';
    }

    tip.innerHTML = data.tooltip(active);
    tip.hidden = false;
    // Keep the tooltip beside the crosshair, flipping sides near the edges.
    const tipWidth = tip.offsetWidth;
    let left = x + 14;
    if (left + tipWidth > width - 4) left = x - 14 - tipWidth;
    tip.style.left = `${Math.max(4, left)}px`;
    tip.style.top = `${geometry.pad.top}px`;
  }

  function hide() {
    active = -1;
    tip.hidden = true;
    const svg = plot.firstElementChild;
    if (svg) svg.classList.remove('is-active');
  }

  /** The pointer only has to be near a date, never on the 2px line. */
  function indexAt(clientX) {
    const x = clientX - plot.getBoundingClientRect().left;
    let best = 0;
    for (let i = 1; i < geometry.xs.length; i++) {
      if (Math.abs(geometry.xs[i] - x) < Math.abs(geometry.xs[best] - x)) best = i;
    }
    return best;
  }

  const onPointer = (event) => {
    if (geometry) show(indexAt(event.clientX));
  };
  host.addEventListener('pointermove', onPointer);
  host.addEventListener('pointerdown', onPointer);
  host.addEventListener('pointerleave', (event) => {
    if (event.pointerType !== 'touch') hide();
  });
  host.addEventListener('blur', hide);
  // Keyboard: arrows walk through the points, Home/End jump, Esc dismisses.
  host.addEventListener('keydown', (event) => {
    if (!geometry) return;
    const last = geometry.xs.length - 1;
    const moves = {
      ArrowRight: active < 0 ? last : active + 1,
      ArrowLeft: active < 0 ? last : active - 1,
      Home: 0,
      End: last,
    };
    if (event.key in moves) {
      event.preventDefault();
      show(moves[event.key]);
    } else if (event.key === 'Escape' && active >= 0) {
      hide();
    }
  });

  // Re-draw at the real pixel width whenever the card is resized.
  let observer = null;
  if (typeof ResizeObserver === 'function') {
    observer = new ResizeObserver(() => {
      if (Math.floor(host.clientWidth) !== width) render();
    });
    observer.observe(host);
  }
  render();

  return {
    refresh: render,
    destroy() {
      if (observer) observer.disconnect();
    },
  };
}
