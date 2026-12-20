import { STAGE_HEIGHT, STAGE_WIDTH, getPlate, plates, type Plate } from '../src/index';

const INSTALL_CMD = 'npm install --allow-git=root github:DavidVoitenko/labplates';
const THUMB_WIDTH = 320;
const THUMB_HEIGHT = 180;
const THUMB_INTERVAL_MS = 1000 / 15;
const MAX_ACTIVE_THUMBS = 8;
const DRAG_THRESHOLD_PX = 48;
const CODE_SYNC_INTERVAL_MS = 250;

interface DomRefs {
  installCopy: HTMLButtonElement;
  installFeedback: HTMLElement;
  stageFrame: HTMLElement;
  heroCanvas: HTMLCanvasElement;
  dragHint: HTMLElement;
  plateIndex: HTMLElement;
  plateTitle: HTMLElement;
  plateMeta: HTMLElement;
  plateAbout: HTMLElement;
  prevPlate: HTMLButtonElement;
  nextPlate: HTMLButtonElement;
  playToggle: HTMLButtonElement;
  timeScrubber: HTMLInputElement;
  timeReadout: HTMLElement;
  resetProps: HTMLButtonElement;
  propsGrid: HTMLElement;
  codeOutput: HTMLElement;
  codeCopy: HTMLButtonElement;
  catalogueCount: HTMLElement;
  catalogueList: HTMLElement;
}

interface ThumbEntry {
  index: number;
  plate: Plate<object>;
  row: HTMLAnchorElement;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  visible: boolean;
  ratio: number;
  paintedOnce: boolean;
  t: number;
}

interface AppState {
  activeIndex: number;
  heroTime: number;
  isPlaying: boolean;
  isScrubbing: boolean;
  reducedMotion: boolean;
  heroDirty: boolean;
  heroWidth: number;
  heroHeight: number;
  rafId: number;
  prevFrameMs: number;
  lastThumbTickMs: number;
  lastCodeSyncMs: number;
  propsByPlate: Map<string, Record<string, unknown>>;
  thumbs: ThumbEntry[];
}

function requireEl<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) {
    throw new Error(`Missing required element #${id}`);
  }
  return el as T;
}

function queryDom(): DomRefs {
  return {
    installCopy: requireEl<HTMLButtonElement>('install-copy'),
    installFeedback: requireEl<HTMLElement>('install-feedback'),
    stageFrame: requireEl<HTMLElement>('stage-frame'),
    heroCanvas: requireEl<HTMLCanvasElement>('hero-canvas'),
    dragHint: requireEl<HTMLElement>('drag-hint'),
    plateIndex: requireEl<HTMLElement>('plate-index'),
    plateTitle: requireEl<HTMLElement>('plate-title'),
    plateMeta: requireEl<HTMLElement>('plate-meta'),
    plateAbout: requireEl<HTMLElement>('plate-about'),
    prevPlate: requireEl<HTMLButtonElement>('prev-plate'),
    nextPlate: requireEl<HTMLButtonElement>('next-plate'),
    playToggle: requireEl<HTMLButtonElement>('play-toggle'),
    timeScrubber: requireEl<HTMLInputElement>('time-scrubber'),
    timeReadout: requireEl<HTMLElement>('time-readout'),
    resetProps: requireEl<HTMLButtonElement>('reset-props'),
    propsGrid: requireEl<HTMLElement>('props-grid'),
    codeOutput: requireEl<HTMLElement>('code-output'),
    codeCopy: requireEl<HTMLButtonElement>('code-copy'),
    catalogueCount: requireEl<HTMLElement>('catalogue-count'),
    catalogueList: requireEl<HTMLElement>('catalogue-list'),
  };
}

function safeDuration(plate: Plate<object>): number {
  return Number.isFinite(plate.duration) && plate.duration > 0 ? plate.duration : 10;
}

function wrapTime(t: number, duration: number): number {
  const wrapped = t % duration;
  return wrapped < 0 ? wrapped + duration : wrapped;
}

function staticPreviewTime(plate: Plate<object>): number {
  return Number((safeDuration(plate) * 0.22).toFixed(2));
}

function readDefaults(plate: Plate<object>): Record<string, unknown> {
  const copy: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(plate.defaults as Record<string, unknown>)) {
    copy[key] = value;
  }
  return copy;
}

function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return '0';
  if (Number.isInteger(value)) return String(value);
  return String(Number(value.toFixed(5)));
}

function quoteSingle(value: string): string {
  const escaped = value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  return `'${escaped}'`;
}

function formatLiteral(value: unknown): string {
  if (typeof value === 'number') return formatNumber(value);
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'string') return quoteSingle(value);
  return String(value);
}

function formatCodeLine(plate: Plate<object>, values: Record<string, unknown>, t: number): string {
  const entries = Object.entries(values).map(([k, v]) => `${k}: ${formatLiteral(v)}`);
  const propsArg = entries.length > 0 ? `, { ${entries.join(', ')} }` : '';
  return `getPlate(${quoteSingle(plate.name)})?.draw({ ctx, width: ${STAGE_WIDTH}, height: ${STAGE_HEIGHT}, t: ${t.toFixed(2)} }${propsArg});`;
}

function numericStep(defaultVal: number): string {
  if (Number.isInteger(defaultVal)) return '1';
  if (Math.abs(defaultVal) < 1) return '0.01';
  if (Math.abs(defaultVal) < 20) return '0.1';
  return '1';
}

function propsDiffer(plate: Plate<object>, values: Record<string, unknown>): boolean {
  const defaults = plate.defaults as Record<string, unknown>;
  for (const [key, defVal] of Object.entries(defaults)) {
    const curVal = values[key];
    if (typeof defVal === 'number' && typeof curVal === 'number') {
      if (Math.abs(defVal - curVal) > 1e-6) return true;
    } else if (curVal !== defVal) {
      return true;
    }
  }
  return false;
}

async function copyText(text: string): Promise<boolean> {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to selection-based copy on restricted origins.
    }
  }
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } finally {
    document.body.removeChild(area);
  }
  return ok;
}

function renderPlateSafe(
  plate: Plate<object>,
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  t: number,
  props?: Record<string, unknown>,
): void {
  ctx.save();
  try {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, width, height);
    plate.draw({ ctx, width, height, t }, props);
  } catch {
    // Keep the animation loop resilient against extreme manual inputs.
  } finally {
    ctx.restore();
  }
}

function getActivePlate(state: AppState): Plate<object> {
  return plates[state.activeIndex];
}

function getPlateProps(state: AppState, plate: Plate<object>): Record<string, unknown> {
  const existing = state.propsByPlate.get(plate.name);
  if (existing) return existing;
  const fresh = readDefaults(plate);
  state.propsByPlate.set(plate.name, fresh);
  return fresh;
}

function resizeHeroCanvas(dom: DomRefs, state: AppState): void {
  const rect = dom.stageFrame.getBoundingClientRect();
  if (rect.width < 1 || rect.height < 1) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const targetW = Math.min(STAGE_WIDTH, Math.max(320, Math.round(rect.width * dpr)));
  const targetH = Math.max(180, Math.round((targetW * STAGE_HEIGHT) / STAGE_WIDTH));
  if (dom.heroCanvas.width !== targetW || dom.heroCanvas.height !== targetH) {
    dom.heroCanvas.width = targetW;
    dom.heroCanvas.height = targetH;
  }
  state.heroWidth = targetW;
  state.heroHeight = targetH;
}

function renderHero(dom: DomRefs, state: AppState): void {
  const ctx = dom.heroCanvas.getContext('2d');
  if (!ctx) return;
  const plate = getActivePlate(state);
  const props = getPlateProps(state, plate);
  renderPlateSafe(plate, ctx, state.heroWidth, state.heroHeight, state.heroTime, props);
}

function isSelectingNode(node: HTMLElement): boolean {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || !sel.anchorNode) return false;
  return node.contains(sel.anchorNode);
}

function syncCodeOutput(dom: DomRefs, state: AppState, force: boolean, nowMs: number): void {
  if (!force && nowMs - state.lastCodeSyncMs < CODE_SYNC_INTERVAL_MS) return;
  if (!force && isSelectingNode(dom.codeOutput)) return;
  const plate = getActivePlate(state);
  dom.codeOutput.textContent = formatCodeLine(plate, getPlateProps(state, plate), state.heroTime);
  state.lastCodeSyncMs = nowMs;
}

function syncTimeUi(dom: DomRefs, state: AppState, forceCode: boolean, nowMs: number): void {
  const duration = safeDuration(getActivePlate(state));
  const clamped = Math.min(duration, Math.max(0, state.heroTime));
  const pct = (clamped / duration) * 100;
  dom.timeScrubber.max = String(duration);
  if (!state.isScrubbing) {
    dom.timeScrubber.value = clamped.toFixed(2);
  }
  dom.timeScrubber.style.setProperty('--progress', `${pct.toFixed(2)}%`);
  const curText = clamped.toFixed(2).padStart(5, '0');
  const durText = duration.toFixed(2).padStart(5, '0');
  dom.timeReadout.textContent = `${curText} s / ${durText} s`;
  syncCodeOutput(dom, state, forceCode, nowMs);
}

function syncPlayButton(dom: DomRefs, state: AppState): void {
  dom.playToggle.textContent = state.isPlaying ? 'Pause' : 'Play';
  dom.playToggle.setAttribute('aria-pressed', state.isPlaying ? 'true' : 'false');
}

function createNumberField(
  key: string,
  defaultVal: number,
  currentVal: number,
  onChange: (value: number) => void,
): HTMLLabelElement {
  const field = document.createElement('label');
  field.className = 'prop-field';

  const label = document.createElement('span');
  label.className = 'prop-label';
  label.textContent = key;

  const input = document.createElement('input');
  input.className = 'prop-input';
  input.type = 'number';
  input.step = numericStep(defaultVal);
  input.value = formatNumber(currentVal);

  let lastValid = currentVal;
  input.addEventListener('input', () => {
    const raw = input.value.trim();
    if (raw === '') return;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return;
    lastValid = parsed;
    onChange(parsed);
  });
  input.addEventListener('blur', () => {
    const parsed = Number(input.value.trim());
    if (input.value.trim() === '' || !Number.isFinite(parsed)) {
      input.value = formatNumber(lastValid);
    }
  });

  field.append(label, input);
  return field;
}

function createBooleanField(
  key: string,
  currentVal: boolean,
  onChange: (value: boolean) => void,
): HTMLLabelElement {
  const field = document.createElement('label');
  field.className = 'prop-field';

  const label = document.createElement('span');
  label.className = 'prop-label';
  label.textContent = key;

  const box = document.createElement('span');
  box.className = 'prop-toggle';

  const input = document.createElement('input');
  input.type = 'checkbox';
  input.checked = currentVal;

  const text = document.createElement('span');
  text.textContent = currentVal ? 'true' : 'false';

  input.addEventListener('change', () => {
    text.textContent = input.checked ? 'true' : 'false';
    onChange(input.checked);
  });

  box.append(input, text);
  field.append(label, box);
  return field;
}

function createStringField(
  key: string,
  currentVal: string,
  onChange: (value: string) => void,
): HTMLLabelElement {
  const field = document.createElement('label');
  field.className = 'prop-field';

  const label = document.createElement('span');
  label.className = 'prop-label';
  label.textContent = key;

  const input = document.createElement('input');
  input.className = 'prop-input';
  input.type = 'text';
  input.value = currentVal;
  input.addEventListener('input', () => onChange(input.value));

  field.append(label, input);
  return field;
}

function buildPropsEditor(dom: DomRefs, state: AppState, onUpdate: () => void): void {
  const plate = getActivePlate(state);
  const defaults = plate.defaults as Record<string, unknown>;
  const values = getPlateProps(state, plate);
  dom.propsGrid.replaceChildren();

  for (const [key, defVal] of Object.entries(defaults)) {
    const curVal = values[key];
    if (typeof defVal === 'number') {
      const num = typeof curVal === 'number' ? curVal : defVal;
      dom.propsGrid.appendChild(
        createNumberField(key, defVal, num, (next) => {
          values[key] = next;
          onUpdate();
        }),
      );
    } else if (typeof defVal === 'boolean') {
      const flag = typeof curVal === 'boolean' ? curVal : defVal;
      dom.propsGrid.appendChild(
        createBooleanField(key, flag, (next) => {
          values[key] = next;
          onUpdate();
        }),
      );
    } else if (typeof defVal === 'string') {
      const str = typeof curVal === 'string' ? curVal : defVal;
      dom.propsGrid.appendChild(
        createStringField(key, str, (next) => {
          values[key] = next;
          onUpdate();
        }),
      );
    }
  }
  dom.resetProps.disabled = !propsDiffer(plate, values);
}

function buildCatalogue(dom: DomRefs, state: AppState, onSelect: (index: number) => void): void {
  const count = plates.length;
  dom.catalogueCount.textContent = `${count} ${count === 1 ? 'plate' : 'plates'}`;
  dom.catalogueList.replaceChildren();
  state.thumbs = [];

  for (let i = 0; i < plates.length; i += 1) {
    const plate = plates[i];
    const row = document.createElement('a');
    row.className = 'ledger-row';
    row.href = `#${encodeURIComponent(plate.name)}`;
    row.setAttribute('role', 'listitem');

    const num = document.createElement('span');
    num.className = 'ledger-no';
    num.textContent = String(i + 1).padStart(2, '0');

    const thumbWrap = document.createElement('div');
    thumbWrap.className = 'thumb-wrap';
    const canvas = document.createElement('canvas');
    canvas.className = 'thumb-canvas';
    canvas.width = THUMB_WIDTH;
    canvas.height = THUMB_HEIGHT;
    canvas.setAttribute('aria-hidden', 'true');
    thumbWrap.appendChild(canvas);

    const nameCol = document.createElement('div');
    nameCol.className = 'ledger-name';
    const title = document.createElement('span');
    title.className = 'ledger-title';
    title.textContent = plate.title;
    const slug = document.createElement('span');
    slug.className = 'ledger-slug';
    slug.textContent = `${plate.name} · ${plate.surface}`;
    nameCol.append(title, slug);

    const about = document.createElement('p');
    about.className = 'ledger-about';
    about.textContent = plate.about;

    const cycle = document.createElement('span');
    cycle.className = 'ledger-cycle';
    cycle.textContent = `${safeDuration(plate)} s`;

    row.append(num, thumbWrap, nameCol, about, cycle);
    row.addEventListener('click', (event) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
        return;
      }
      event.preventDefault();
      onSelect(i);
    });

    dom.catalogueList.appendChild(row);
    const ctx = canvas.getContext('2d');
    if (ctx) {
      state.thumbs.push({
        index: i,
        plate,
        row,
        canvas,
        ctx,
        visible: false,
        ratio: 0,
        paintedOnce: false,
        t: staticPreviewTime(plate),
      });
    }
  }
}

function selectThumbBatch(thumbs: ThumbEntry[]): ThumbEntry[] {
  const visible = thumbs.filter((item) => item.visible);
  visible.sort((a, b) => {
    if (a.paintedOnce !== b.paintedOnce) return a.paintedOnce ? 1 : -1;
    if (b.ratio !== a.ratio) return b.ratio - a.ratio;
    return a.index - b.index;
  });
  return visible.slice(0, MAX_ACTIVE_THUMBS);
}

function paintVisibleStaticThumbs(state: AppState): void {
  const batch = selectThumbBatch(state.thumbs).filter((item) => !item.paintedOnce);
  for (const item of batch) {
    renderPlateSafe(item.plate, item.ctx, THUMB_WIDTH, THUMB_HEIGHT, item.t);
    item.paintedOnce = true;
  }
}

function tickThumbs(state: AppState, nowMs: number): void {
  if (nowMs - state.lastThumbTickMs < THUMB_INTERVAL_MS) return;
  const dtSec =
    state.lastThumbTickMs === 0 ? 0 : Math.min((nowMs - state.lastThumbTickMs) / 1000, 0.25);
  state.lastThumbTickMs = nowMs;

  const batch = selectThumbBatch(state.thumbs);
  for (const item of batch) {
    if (item.paintedOnce) {
      item.t = wrapTime(item.t + dtSec, safeDuration(item.plate));
    }
    renderPlateSafe(item.plate, item.ctx, THUMB_WIDTH, THUMB_HEIGHT, item.t);
    item.paintedOnce = true;
  }
}

function observeThumbs(state: AppState): void {
  if (typeof IntersectionObserver === 'undefined') {
    for (let i = 0; i < Math.min(state.thumbs.length, MAX_ACTIVE_THUMBS); i += 1) {
      state.thumbs[i].visible = true;
      state.thumbs[i].ratio = 1;
    }
    paintVisibleStaticThumbs(state);
    return;
  }

  const byCanvas = new Map<Element, ThumbEntry>();
  for (const item of state.thumbs) {
    byCanvas.set(item.canvas, item);
  }

  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        const item = byCanvas.get(entry.target);
        if (!item) continue;
        item.visible = entry.isIntersecting;
        item.ratio = entry.intersectionRatio;
      }
      if (state.reducedMotion) {
        paintVisibleStaticThumbs(state);
      }
    },
    { threshold: 0.01 },
  );

  for (const item of state.thumbs) {
    observer.observe(item.canvas);
  }
}

function indexFromHash(): number {
  const raw = window.location.hash.replace(/^#/, '').trim();
  if (!raw) return 0;
  let name = raw;
  try {
    name = decodeURIComponent(raw);
  } catch {
    name = raw;
  }
  const found = getPlate(name);
  if (!found) return 0;
  const idx = plates.indexOf(found);
  return idx >= 0 ? idx : 0;
}

function bindCopyAction(
  button: HTMLButtonElement,
  labelTarget: HTMLElement,
  getText: () => string,
): void {
  let resetTimer = 0;
  const idleText = labelTarget.textContent ?? 'Copy';

  button.addEventListener('click', () => {
    void copyText(getText()).then((ok) => {
      window.clearTimeout(resetTimer);
      labelTarget.textContent = ok ? 'Copied' : 'Failed';
      resetTimer = window.setTimeout(() => {
        labelTarget.textContent = idleText;
      }, 1400);
    });
  });
}

function bindStageDrag(dom: DomRefs, state: AppState, onStep: (delta: number) => void): void {
  let activePointerId: number | null = null;
  let startX = 0;
  let startY = 0;
  let lastDx = 0;
  let axis: 'none' | 'x' | 'y' = 'none';

  const resetVisual = (): void => {
    dom.stageFrame.classList.remove('is-dragging');
    dom.heroCanvas.style.transform = '';
    dom.dragHint.classList.remove('is-visible', 'is-armed');
  };

  dom.stageFrame.addEventListener('pointerdown', (event) => {
    if (plates.length <= 1) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    activePointerId = event.pointerId;
    startX = event.clientX;
    startY = event.clientY;
    lastDx = 0;
    axis = 'none';
    dom.stageFrame.setPointerCapture(event.pointerId);
  });

  dom.stageFrame.addEventListener('pointermove', (event) => {
    if (activePointerId !== event.pointerId) return;
    const dx = event.clientX - startX;
    const dy = event.clientY - startY;

    if (axis === 'none' && Math.hypot(dx, dy) > 8) {
      axis = Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y';
      if (axis === 'y') {
        if (dom.stageFrame.hasPointerCapture(event.pointerId)) {
          dom.stageFrame.releasePointerCapture(event.pointerId);
        }
        activePointerId = null;
        return;
      }
      dom.stageFrame.classList.add('is-dragging');
    }

    if (axis !== 'x') return;
    lastDx = dx;
    const shift = Math.max(-72, Math.min(72, dx * 0.24));
    dom.heroCanvas.style.transform = `translateX(${shift.toFixed(1)}px)`;

    const delta = dx < 0 ? 1 : -1;
    const targetIdx = (state.activeIndex + delta + plates.length) % plates.length;
    const targetTitle = plates[targetIdx].title;
    dom.dragHint.textContent = delta > 0 ? `${targetTitle} →` : `← ${targetTitle}`;
    dom.dragHint.classList.add('is-visible');
    dom.dragHint.classList.toggle('is-armed', Math.abs(dx) >= DRAG_THRESHOLD_PX);
  });

  const finishDrag = (event: PointerEvent, commit: boolean): void => {
    if (activePointerId !== event.pointerId) return;
    if (dom.stageFrame.hasPointerCapture(event.pointerId)) {
      dom.stageFrame.releasePointerCapture(event.pointerId);
    }
    const shouldSwitch = commit && axis === 'x' && Math.abs(lastDx) >= DRAG_THRESHOLD_PX;
    const delta = lastDx < 0 ? 1 : -1;
    activePointerId = null;
    axis = 'none';
    lastDx = 0;
    resetVisual();
    if (shouldSwitch) {
      onStep(delta);
    }
  };

  dom.stageFrame.addEventListener('pointerup', (event) => finishDrag(event, true));
  dom.stageFrame.addEventListener('pointercancel', (event) => finishDrag(event, false));
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement
  );
}

function init(): void {
  if (plates.length === 0) return;

  const dom = queryDom();
  const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  const initialIndex = indexFromHash();
  const initialPlate = plates[initialIndex];

  const state: AppState = {
    activeIndex: initialIndex,
    heroTime: motionQuery.matches ? staticPreviewTime(initialPlate) : 0,
    isPlaying: !motionQuery.matches,
    isScrubbing: false,
    reducedMotion: motionQuery.matches,
    heroDirty: true,
    heroWidth: 960,
    heroHeight: 540,
    rafId: 0,
    prevFrameMs: 0,
    lastThumbTickMs: 0,
    lastCodeSyncMs: 0,
    propsByPlate: new Map(),
    thumbs: [],
  };

  const stopLoop = (): void => {
    if (state.rafId !== 0) {
      window.cancelAnimationFrame(state.rafId);
      state.rafId = 0;
    }
    state.prevFrameMs = 0;
    state.lastThumbTickMs = 0;
  };

  const tick = (nowMs: number): void => {
    state.rafId = 0;
    if (document.hidden) return;

    const dtSec = state.prevFrameMs === 0 ? 0 : Math.min((nowMs - state.prevFrameMs) / 1000, 0.1);
    state.prevFrameMs = nowMs;

    if (state.isPlaying && !state.isScrubbing) {
      state.heroTime = wrapTime(state.heroTime + dtSec, safeDuration(getActivePlate(state)));
      renderHero(dom, state);
      syncTimeUi(dom, state, false, nowMs);
      state.heroDirty = false;
    } else if (state.heroDirty) {
      renderHero(dom, state);
      state.heroDirty = false;
    }

    if (!state.reducedMotion) {
      tickThumbs(state, nowMs);
    }

    if (state.isPlaying || !state.reducedMotion) {
      state.rafId = window.requestAnimationFrame(tick);
    }
  };

  const ensureLoop = (): void => {
    if (document.hidden) return;
    if (!state.isPlaying && state.reducedMotion) {
      stopLoop();
      return;
    }
    if (state.rafId === 0) {
      state.rafId = window.requestAnimationFrame(tick);
    }
  };

  const refreshAfterEdit = (): void => {
    const plate = getActivePlate(state);
    dom.resetProps.disabled = !propsDiffer(plate, getPlateProps(state, plate));
    renderHero(dom, state);
    syncTimeUi(dom, state, true, Date.now());
  };

  const selectPlate = (
    nextIndex: number,
    hashMode: 'none' | 'replace' | 'push',
    scrollToStage: boolean,
  ): void => {
    const count = plates.length;
    state.activeIndex = ((nextIndex % count) + count) % count;
    const plate = getActivePlate(state);
    state.heroTime = state.reducedMotion ? staticPreviewTime(plate) : 0;

    if (hashMode !== 'none') {
      const nextHash = `#${encodeURIComponent(plate.name)}`;
      if (window.location.hash !== nextHash) {
        if (hashMode === 'push') {
          window.history.pushState(null, '', nextHash);
        } else {
          window.history.replaceState(null, '', nextHash);
        }
      }
    }

    dom.plateIndex.textContent = `${String(state.activeIndex + 1).padStart(2, '0')} / ${String(count).padStart(2, '0')}`;
    dom.plateTitle.textContent = plate.title;
    dom.plateMeta.textContent = `${plate.surface} · ${plate.theme}`;
    dom.plateAbout.textContent = plate.about;
    dom.prevPlate.disabled = count <= 1;
    dom.nextPlate.disabled = count <= 1;

    for (const item of state.thumbs) {
      const active = item.index === state.activeIndex;
      item.row.classList.toggle('is-active', active);
      if (active) {
        item.row.setAttribute('aria-current', 'true');
      } else {
        item.row.removeAttribute('aria-current');
      }
    }

    buildPropsEditor(dom, state, refreshAfterEdit);
    renderHero(dom, state);
    syncTimeUi(dom, state, true, Date.now());
    syncPlayButton(dom, state);

    if (scrollToStage) {
      dom.stageFrame.scrollIntoView({
        behavior: state.reducedMotion ? 'auto' : 'smooth',
        block: 'start',
      });
    }
  };

  const stepPlate = (delta: number): void => {
    selectPlate(state.activeIndex + delta, 'replace', false);
  };

  const togglePlay = (): void => {
    state.isPlaying = !state.isPlaying;
    syncPlayButton(dom, state);
    if (!state.isPlaying) {
      syncCodeOutput(dom, state, true, Date.now());
    }
    ensureLoop();
  };

  buildCatalogue(dom, state, (index) => selectPlate(index, 'push', true));
  observeThumbs(state);

  resizeHeroCanvas(dom, state);
  const resizeObserver = new ResizeObserver(() => {
    resizeHeroCanvas(dom, state);
    renderHero(dom, state);
  });
  resizeObserver.observe(dom.stageFrame);

  dom.prevPlate.addEventListener('click', () => stepPlate(-1));
  dom.nextPlate.addEventListener('click', () => stepPlate(1));
  dom.playToggle.addEventListener('click', togglePlay);

  dom.timeScrubber.addEventListener('pointerdown', () => {
    state.isScrubbing = true;
  });
  const endScrub = (): void => {
    state.isScrubbing = false;
  };
  dom.timeScrubber.addEventListener('pointerup', endScrub);
  dom.timeScrubber.addEventListener('pointercancel', endScrub);
  dom.timeScrubber.addEventListener('change', endScrub);
  dom.timeScrubber.addEventListener('input', () => {
    const val = Number(dom.timeScrubber.value);
    if (!Number.isFinite(val)) return;
    state.heroTime = val;
    renderHero(dom, state);
    syncTimeUi(dom, state, true, Date.now());
  });

  dom.resetProps.addEventListener('click', () => {
    const plate = getActivePlate(state);
    state.propsByPlate.set(plate.name, readDefaults(plate));
    buildPropsEditor(dom, state, refreshAfterEdit);
    renderHero(dom, state);
    syncTimeUi(dom, state, true, Date.now());
  });

  bindCopyAction(dom.installCopy, dom.installFeedback, () => INSTALL_CMD);
  bindCopyAction(dom.codeCopy, dom.codeCopy, () => dom.codeOutput.textContent ?? '');
  bindStageDrag(dom, state, stepPlate);

  window.addEventListener('keydown', (event) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (isEditableTarget(event.target)) return;

    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      stepPlate(-1);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      stepPlate(1);
    } else if (
      event.key === ' ' &&
      !(event.target instanceof HTMLButtonElement) &&
      !(event.target instanceof HTMLAnchorElement)
    ) {
      event.preventDefault();
      togglePlay();
    }
  });

  const syncFromHash = (): void => {
    const idx = indexFromHash();
    if (idx !== state.activeIndex) {
      selectPlate(idx, 'none', false);
    }
  };
  window.addEventListener('hashchange', syncFromHash);
  window.addEventListener('popstate', syncFromHash);

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      stopLoop();
    } else {
      ensureLoop();
    }
  });

  motionQuery.addEventListener('change', (event) => {
    state.reducedMotion = event.matches;
    if (state.reducedMotion) {
      state.isPlaying = false;
      syncPlayButton(dom, state);
      paintVisibleStaticThumbs(state);
      stopLoop();
    } else {
      state.isPlaying = true;
      syncPlayButton(dom, state);
      ensureLoop();
    }
  });

  selectPlate(initialIndex, 'none', false);
  ensureLoop();
}

init();
