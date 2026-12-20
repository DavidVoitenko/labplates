export interface DrawCall {
  op: string;
  args: readonly unknown[];
}

export interface RecordingCtx {
  readonly calls: DrawCall[];
  readonly textFontSizes: number[];
  asCanvasCtx(): CanvasRenderingContext2D;
}

interface StateSnapshot {
  fillStyle: unknown;
  strokeStyle: unknown;
  lineWidth: number;
  font: string;
  textAlign: string;
  textBaseline: string;
  globalAlpha: number;
}

function parseFontPx(font: string): number {
  const match = /(\d+(?:\.\d+)?)px/.exec(font);
  return match ? Number(match[1]) : 26;
}

export function createRecordingCtx(): RecordingCtx {
  const calls: DrawCall[] = [];
  const textFontSizes: number[] = [];
  const stack: StateSnapshot[] = [];

  const state: StateSnapshot = {
    fillStyle: '#000000',
    strokeStyle: '#000000',
    lineWidth: 1,
    font: '26px sans-serif',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    globalAlpha: 1,
  };

  const record = (op: string, args: readonly unknown[]): void => {
    calls.push({ op, args });
  };

  const makeGradient = (kind: string, coords: readonly number[]): CanvasGradient => {
    record(kind, coords);
    return {
      addColorStop(offset: number, color: string): void {
        record('addColorStop', [offset, color]);
      },
    };
  };

  const fake = {
    get fillStyle(): unknown {
      return state.fillStyle;
    },
    set fillStyle(v: unknown) {
      state.fillStyle = v;
    },
    get strokeStyle(): unknown {
      return state.strokeStyle;
    },
    set strokeStyle(v: unknown) {
      state.strokeStyle = v;
    },
    get lineWidth(): number {
      return state.lineWidth;
    },
    set lineWidth(v: number) {
      state.lineWidth = v;
      record('set:lineWidth', [v]);
    },
    get font(): string {
      return state.font;
    },
    set font(v: string) {
      state.font = v;
    },
    get textAlign(): string {
      return state.textAlign;
    },
    set textAlign(v: string) {
      state.textAlign = v;
    },
    get textBaseline(): string {
      return state.textBaseline;
    },
    set textBaseline(v: string) {
      state.textBaseline = v;
    },
    get globalAlpha(): number {
      return state.globalAlpha;
    },
    set globalAlpha(v: number) {
      state.globalAlpha = v;
      record('set:globalAlpha', [v]);
    },
    lineCap: 'butt',
    lineJoin: 'miter',
    globalCompositeOperation: 'source-over',
    save(): void {
      stack.push({ ...state });
      record('save', []);
    },
    restore(): void {
      const prev = stack.pop();
      if (prev) Object.assign(state, prev);
      record('restore', []);
    },
    translate(x: number, y: number): void {
      record('translate', [x, y]);
    },
    rotate(angle: number): void {
      record('rotate', [angle]);
    },
    scale(x: number, y: number): void {
      record('scale', [x, y]);
    },
    beginPath(): void {
      record('beginPath', []);
    },
    closePath(): void {
      record('closePath', []);
    },
    moveTo(x: number, y: number): void {
      record('moveTo', [x, y]);
    },
    lineTo(x: number, y: number): void {
      record('lineTo', [x, y]);
    },
    arc(x: number, y: number, r: number, s: number, e: number, ccw = false): void {
      record('arc', [x, y, r, s, e, ccw]);
    },
    arcTo(x1: number, y1: number, x2: number, y2: number, r: number): void {
      record('arcTo', [x1, y1, x2, y2, r]);
    },
    ellipse(
      x: number,
      y: number,
      rx: number,
      ry: number,
      rot: number,
      s: number,
      e: number,
      ccw = false,
    ): void {
      record('ellipse', [x, y, rx, ry, rot, s, e, ccw]);
    },
    quadraticCurveTo(cpx: number, cpy: number, x: number, y: number): void {
      record('quadraticCurveTo', [cpx, cpy, x, y]);
    },
    bezierCurveTo(
      cp1x: number,
      cp1y: number,
      cp2x: number,
      cp2y: number,
      x: number,
      y: number,
    ): void {
      record('bezierCurveTo', [cp1x, cp1y, cp2x, cp2y, x, y]);
    },
    rect(x: number, y: number, w: number, h: number): void {
      record('rect', [x, y, w, h]);
    },
    fill(): void {
      record('fill', []);
    },
    stroke(): void {
      record('stroke', []);
    },
    clip(): void {
      record('clip', []);
    },
    fillRect(x: number, y: number, w: number, h: number): void {
      record('fillRect', [x, y, w, h]);
    },
    strokeRect(x: number, y: number, w: number, h: number): void {
      record('strokeRect', [x, y, w, h]);
    },
    clearRect(x: number, y: number, w: number, h: number): void {
      record('clearRect', [x, y, w, h]);
    },
    drawImage(image: unknown, ...coords: number[]): void {
      record('drawImage', [
        typeof image === 'object' && image !== null ? 'canvas' : image,
        ...coords,
      ]);
    },
    setLineDash(segments: number[]): void {
      record('setLineDash', [...segments]);
    },
    fillText(text: string, x: number, y: number): void {
      textFontSizes.push(parseFontPx(state.font));
      record('fillText', [text, x, y]);
    },
    strokeText(text: string, x: number, y: number): void {
      textFontSizes.push(parseFontPx(state.font));
      record('strokeText', [text, x, y]);
    },
    measureText(text: string): TextMetrics {
      const px = parseFontPx(state.font);
      return { width: text.length * px * 0.58 } as unknown as TextMetrics;
    },
    createLinearGradient(x0: number, y0: number, x1: number, y1: number): CanvasGradient {
      return makeGradient('createLinearGradient', [x0, y0, x1, y1]);
    },
    createRadialGradient(
      x0: number,
      y0: number,
      r0: number,
      x1: number,
      y1: number,
      r1: number,
    ): CanvasGradient {
      return makeGradient('createRadialGradient', [x0, y0, r0, x1, y1, r1]);
    },
  };

  return {
    calls,
    textFontSizes,
    asCanvasCtx(): CanvasRenderingContext2D {
      return fake as unknown as CanvasRenderingContext2D;
    },
  };
}
