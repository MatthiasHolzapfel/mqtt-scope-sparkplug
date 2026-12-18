// The settings panel for the selected plot (laid out like Lichtblick's plot
// panel): title, plot type, time window, legend, y-axis range, an optional
// second y-axis (its range and which series it shows) and, per series,
// visibility, label, colour, display style, line width and y-axis. Changes
// go through the plot model, which validates and saves them.
//
//   renderPlotSettings(container, {
//     model, plot,           // plot: the selected plot, or null
//     openSeries,            // Set of series ids whose details are open (kept across renders)
//     onChanged(what),       // what the plot needs: 'title' (its title text), 'redraw',
//                            // 'card' (draw its card again) or 'all' (everything)
//     positionOf(series),    // a by-name series' path by position in the latest message, or null
//     onAddSeries(), onHide(),
//   });

import { el, button } from './ui.js';
import { iconButton, setIcon } from './icons.js';
import { MAX_SERIES, seriesLabel } from './plotLayouts.js';
import { KIND_LABELS, DISPLAY_LABELS, labelOf, sourceLabel, paletteVar } from './plotView.js';
import { resolvedColor, windowSelect } from './plotCard.js';
import { nameParts, pathFromSegments } from './jsonPath.js';

const LINE_WIDTHS = [1, 2, 3, 4, 5, 6];
const AXIS_OPTIONS = [
  ['y', 'Left (Y axis 1)'],
  ['y2', 'Right (Y axis 2)'],
];

export function renderPlotSettings(container, { model, plot, openSeries, onChanged, onAddSeries, onHide, positionOf = () => null }) {
  container.textContent = '';
  const heading = el('div', 'ps-heading');
  heading.append(el('span', '', 'Plot settings'), iconButton('chevrons-left', 'Hide the settings panel', onHide, 'btn icon small ps-hide'));
  container.append(heading);
  if (!plot) {
    container.append(el('div', 'placeholder small', model.plots.length ? 'Select a plot to change its settings.' : 'Add a plot to configure it here.'));
    return;
  }
  const update = (patch, what) => model.updatePlot(plot.id, patch) && onChanged(what);

  // General
  const title = Object.assign(el('input', 'input'), { value: plot.title, name: 'plot-title', spellcheck: false });
  title.addEventListener('input', () => update({ title: title.value }, 'title'));
  const kind = select('plot-kind', Object.entries(KIND_LABELS), plot.kind);
  kind.addEventListener('change', () => update({ kind: kind.value }, 'all'));
  const win = windowSelect(plot, (windowSec) => update({ windowSec }, 'card'), { name: 'plot-window', className: 'select' });

  // Legend
  const check = (label, key) => {
    const c = Object.assign(el('input'), { type: 'checkbox', checked: plot[key], name: `plot-${key}` });
    c.addEventListener('change', () => update({ [key]: c.checked }, 'card'));
    const l = el('label', 'check');
    l.append(c, document.createTextNode(` ${label}`));
    return l;
  };

  // Y axes
  const axisInput = (key) => {
    const i = Object.assign(el('input', 'input'), { type: 'number', placeholder: 'Auto', name: `plot-${key}`, value: plot[key] ?? '' });
    i.step = 'any';
    i.addEventListener('change', () => {
      const v = i.value.trim() === '' ? null : Number(i.value);
      update({ [key]: Number.isFinite(v) ? v : null }, 'redraw');
    });
    return i;
  };

  // Series
  const seriesHead = el('div', 'ps-series-head');
  const add = button('+ Add series', 'Pick more values for this plot', onAddSeries, 'btn small');
  add.disabled = plot.series.length >= MAX_SERIES;
  seriesHead.append(el('span', 'muted small', `${plot.series.length} of ${MAX_SERIES}`), add);
  const list = el('div', 'ps-series');
  for (const s of plot.series) list.append(seriesSettings(model, plot, s, { openSeries, onChanged, positionOf }));

  // A State transitions plot labels its lanes and has no y axis.
  const legend = section('Legend', check('Show legend', 'legend'), check('Show values', 'legendValues'));
  legend.hidden = plot.kind === 'states';
  // The second y-axis: a checkbox here; once on, its own section with its
  // range and which series it shows (also set per series below).
  const y2 = Object.assign(el('input'), { type: 'checkbox', checked: plot.y2, name: 'plot-y2' });
  y2.addEventListener('change', () => update({ y2: y2.checked }, 'all'));
  const y2Check = el('label', 'check');
  y2Check.title = 'Show a second y-axis on the right, for the series you assign to it';
  y2Check.append(y2, document.createTextNode(' Second y-axis (right)'));
  const yAxis = section(plot.y2 ? 'Y axis 1 (left)' : 'Y axis', row('Min', axisInput('yMin')), row('Max', axisInput('yMax')), y2Check);
  yAxis.hidden = plot.kind === 'states';
  const y2Axis = section('Y axis 2 (right)', row('Min', axisInput('y2Min')), row('Max', axisInput('y2Max')), axisAssignment(model, plot, onChanged));
  y2Axis.classList.add('ps-y2');
  y2Axis.hidden = plot.kind === 'states' || !plot.y2;
  const xAxis = section('X axis', check('Vertical lines at timestamps', 'timeGrid'));
  container.append(section('General', row('Title', title), row('Plot type', kind), row('Time window', win)), legend, xAxis, yAxis, y2Axis, section('Series', seriesHead, list));
}

// A y-axis menu for a series (one in the Y axis 2 section, one in the
// series' details); every menu of a series shows the same choice.
function axisSelect(model, plot, s, onChanged) {
  const sel = select('series-axis', AXIS_OPTIONS, s.axis === 'y2' ? 'y2' : 'y');
  sel.dataset.axisOf = s.id;
  sel.disabled = s.display === 'state';
  sel.title = sel.disabled ? 'A state lane is drawn below the axes' : 'The y-axis this series is drawn against';
  sel.addEventListener('change', () => {
    if (!model.updateSeries(plot.id, s.id, { axis: sel.value })) return;
    const panel = sel.closest('.plot-settings') || document;
    for (const other of panel.querySelectorAll(`select[data-axis-of="${CSS.escape(s.id)}"]`)) other.value = sel.value;
    onChanged('card');
  });
  return sel;
}

// Every series of the plot with the y-axis it is drawn against.
function axisAssignment(model, plot, onChanged) {
  const box = el('div', 'ps-axis-list');
  box.append(el('div', 'ps-axis-head muted small', 'Series on each axis'));
  if (!plot.series.length) box.append(el('div', 'muted small', 'Add series to assign them to an axis.'));
  for (const s of plot.series) {
    const r = el('label', 'ps-row ps-axis-row');
    const name = el('span', 'ps-label ps-axis-name');
    const sw = el('span', 'swatch');
    sw.style.background = resolvedColor(s);
    const text = el('span', 'ps-axis-text', labelOf(s));
    text.dataset.labelOf = s.id;
    name.title = sourceLabel(s.topic, s.segs);
    name.append(sw, text);
    r.append(name, axisSelect(model, plot, s, onChanged));
    box.append(r);
  }
  return box;
}

function seriesSettings(model, plot, s, { openSeries, onChanged, positionOf }) {
  const item = el('details', 'ps-series-item' + (s.visible ? '' : ' off'));
  item.dataset.seriesId = s.id;
  item.open = openSeries.has(s.id);
  item.addEventListener('toggle', () => (item.open ? openSeries.add(s.id) : openSeries.delete(s.id)));
  const update = (patch, what = 'card') => model.updateSeries(plot.id, s.id, patch) && onChanged(what);

  const summary = el('summary', 'ps-series-summary');
  const eye = iconButton(s.visible ? 'eye' : 'eye-off', s.visible ? 'Hide' : 'Show', (e) => {
    e.preventDefault();
    update({ visible: !s.visible });
    setIcon(eye, s.visible ? 'eye' : 'eye-off');
    eye.title = s.visible ? 'Hide' : 'Show';
    eye.setAttribute('aria-label', eye.title);
    item.classList.toggle('off', !s.visible);
  }, 'btn icon small ps-eye');
  const sw = el('span', 'swatch');
  sw.style.background = resolvedColor(s);
  const name = el('span', 'ps-series-name', labelOf(s));
  name.title = sourceLabel(s.topic, s.segs);
  const remove = iconButton('x', 'Remove series', (e) => {
    e.preventDefault();
    if (model.removeSeries(plot.id, s.id)) onChanged('all');
  }, 'btn icon small');
  summary.append(eye, sw, name, remove);

  const body = el('div', 'ps-series-body');
  const source = el('div', 'ps-source-row');
  source.append(el('code', 'ps-source', sourceLabel(s.topic, s.segs)));
  if (nameParts(s.segs)) {
    // For names that change every message (event ids): follow the place instead.
    const at = positionOf(s);
    const byPlace = button(
      'Follow by position',
      at ? `Follow ${pathFromSegments(at)} (its place in the latest message) instead of the name — for names that change every message, like event ids` : 'No kept message has this entry',
      () => at && update({ segs: at }, 'all'),
      'btn small',
    );
    byPlace.disabled = !at;
    source.append(byPlace);
  }
  // A div, not row()'s label: a click on the path must not press the button.
  const sourceRow = el('div', 'ps-row');
  sourceRow.append(el('span', 'ps-label', 'Source'), source);
  body.append(sourceRow);

  const alias = Object.assign(el('input', 'input'), { value: s.alias || '', placeholder: seriesLabel(s.topic, s.segs), name: 'series-alias', spellcheck: false });
  alias.addEventListener('input', () => {
    update({ alias: alias.value });
    name.textContent = labelOf(s);
    const panel = item.closest('.plot-settings') || document;
    for (const t of panel.querySelectorAll(`[data-label-of="${CSS.escape(s.id)}"]`)) t.textContent = labelOf(s);
  });
  body.append(row('Label', alias));

  // Colour: any colour from the picker, or one of the palette colours.
  const colors = el('div', 'ps-colors');
  const picker = Object.assign(el('input', 'ps-color'), { type: 'color', value: resolvedColor(s), name: 'series-color', title: 'Pick any colour' });
  const showColor = () => {
    sw.style.background = resolvedColor(s);
    picker.value = resolvedColor(s);
    for (const b of colors.querySelectorAll('.ps-palette')) b.classList.toggle('on', !s.color && Number(b.dataset.slot) === s.slot);
  };
  picker.addEventListener('input', () => {
    update({ color: picker.value });
    showColor();
  });
  colors.append(picker);
  for (let slot = 0; slot < MAX_SERIES; slot++) {
    const b = button('', `Palette colour ${slot + 1}`, () => {
      update({ slot });
      showColor();
    }, 'ps-palette' + (!s.color && s.slot === slot ? ' on' : ''));
    b.dataset.slot = String(slot);
    b.style.background = `var(${paletteVar(slot)})`;
    colors.append(b);
  }
  body.append(row('Colour', colors));

  // In a state-transitions plot every series is a lane, so style does not apply.
  const display = select('series-display', DISPLAY_LABELS, s.display);
  const width = select('series-width', LINE_WIDTHS.map((w) => [String(w), `${w} px`]), String(s.width));
  const displayRow = row('Display', display);
  displayRow.hidden = plot.kind === 'states';
  const widthRow = row('Line width', width);
  widthRow.hidden = plot.kind === 'states' || s.display === 'state';
  // The y-axis, while the plot has a second one.
  const axisRow = row('Y axis', axisSelect(model, plot, s, onChanged));
  axisRow.hidden = plot.kind === 'states' || !plot.y2 || s.display === 'state';
  display.addEventListener('change', () => {
    update({ display: display.value }, 'card');
    widthRow.hidden = s.display === 'state';
    axisRow.hidden = plot.kind === 'states' || !plot.y2 || s.display === 'state';
    // A state lane has no y-axis.
    const panel = item.closest('.plot-settings') || document;
    for (const sel of panel.querySelectorAll(`select[data-axis-of="${CSS.escape(s.id)}"]`)) {
      sel.disabled = s.display === 'state';
      sel.title = sel.disabled ? 'A state lane is drawn below the axes' : 'The y-axis this series is drawn against';
    }
  });
  width.addEventListener('change', () => update({ width: Number(width.value) }, 'redraw'));
  body.append(displayRow, widthRow, axisRow);
  item.append(summary, body);
  return item;
}

function section(name, ...children) {
  const d = el('details', 'ps-section');
  d.open = true;
  d.append(el('summary', '', name), ...children);
  return d;
}

function row(label, control) {
  const r = el('label', 'ps-row');
  r.append(el('span', 'ps-label', label), control);
  return r;
}

function select(name, options, value) {
  const s = el('select', 'select');
  s.name = name;
  for (const [v, l] of options) s.append(Object.assign(el('option', '', l), { value: v, selected: v === value }));
  return s;
}
