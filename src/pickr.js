/*! Pickr 1.9.1 MIT | https://github.com/Simonwep/pickr */

import { pickr as pickrTpl } from '../build/templates.json';

// ============================================================
// Color utilities
// ============================================================

const clamp01 = (v) => Math.min(Math.max(v, 0), 1);

/** HSV (h: 0-360, s/v: 0-100) → RGB (0-255, 小数のまま) */
function hsvToRgb(h, s, v) {
  s /= 100;
  v /= 100;
  const f = (n) => {
    const k = (n + h / 60) % 6;
    return (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255;
  };
  return [f(5), f(3), f(1)];
}

/** RGB (0-255) → HSV (h: 0-360, s/v: 0-100) */
function rgbToHsv(r, g, b) {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const delta = max - Math.min(r, g, b);
  let h = 0;
  if (delta) {
    if (max === r) h = ((g - b) / delta + 6) % 6;
    else if (max === g) h = (b - r) / delta + 2;
    else h = (r - g) / delta + 4;
    h *= 60;
  }
  return [h, max ? (delta / max) * 100 : 0, max * 100];
}

const HEX_RE = /^#?([\da-f]{3}|[\da-f]{6})$/i;

/**
 * HEX 文字列 (#rgb / #rrggbb、# は省略可) を [h, s, v] にする。不正なら null。
 */
function parseHex(str) {
  const m = HEX_RE.exec(str);
  if (!m) return null;

  let hex = m[1];
  if (hex.length === 3) hex = [...hex].map((c) => c + c).join('');
  return rgbToHsv(...hex.match(/../g).map((c) => parseInt(c, 16)));
}

/** HSV の色。アルファは使わない。 */
class HSVColor {
  constructor(h = 0, s = 0, v = 0) {
    this.h = h;
    this.s = s;
    this.v = v;
  }

  clone() {
    return new HSVColor(this.h, this.s, this.v);
  }

  toHSV() {
    return [this.h, this.s, this.v];
  }

  /** "rgb(r, g, b)"（整数丸め） */
  toCSS() {
    const [r, g, b] = hsvToRgb(this.h, this.s, this.v).map(Math.round);
    return `rgb(${r}, ${g}, ${b})`;
  }

  /** "#rrggbb"*/
  toHEX() {
    const hex = hsvToRgb(this.h, this.s, this.v)
      .map((c) => Math.round(c).toString(16).padStart(2, '0'))
      .join('');
    return `#${hex}`;
  }
}

// ============================================================
// Moveable: ドラッグ / キーボードで 0-1 の座標を取るつまみ
// ============================================================

const ARROW_KEYS = {
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
};
const KEY_STEP = 0.01;

class Moveable {
  #wrapper;
  #element;
  #axis;
  #onstart;
  #onchange;
  #x = 0;
  #y = 0;

  /**
   * @param {object}   opt
   * @param {Element}  opt.wrapper  操作領域
   * @param {Element}  opt.element  つまみ
   * @param {'xy'|'y'} [opt.axis]   'y' はつまみを縦方向だけに動かす（Hueスライダー用）
   * @param {Function} [opt.onstart]  ドラッグ開始時
   * @param {Function} opt.onchange   (x, y) 0-1
   */
  constructor({ wrapper, element, axis = 'xy', onstart, onchange }) {
    this.#wrapper = wrapper;
    this.#element = element;
    this.#axis = axis;
    this.#onstart = onstart;
    this.#onchange = onchange;

    for (const target of [wrapper, element]) {
      target.style.touchAction = 'none';
      target.addEventListener('pointerdown', this.#onPointerDown);
      target.addEventListener('pointermove', this.#onPointerMove);
    }
    wrapper.addEventListener('keydown', this.#onKeyDown);
  }

  /** 位置を設定（0-1）して onchange を呼ぶ */
  set(x = 0, y = 0) {
    this.#x = clamp01(x);
    this.#y = clamp01(y);

    // つまみの中心合わせは CSS の transform: translate(-50%, -50%) が行う
    const { style } = this.#element;
    if (this.#axis !== 'y') style.left = `${this.#x * 100}%`;
    style.top = `${this.#y * 100}%`;

    this.#onchange(this.#x, this.#y);
  }

  /** 現在位置のまま onchange を呼び直す（Hue変更でパレットを再描画する時など） */
  refresh() {
    this.set(this.#x, this.#y);
  }

  #fromPointer({ clientX, clientY }) {
    const { left, top, width, height } = this.#wrapper.getBoundingClientRect();
    this.set(width ? (clientX - left) / width : 0, height ? (clientY - top) / height : 0);
  }

  #onPointerDown = (e) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    e.preventDefault();
    this.#onstart?.();
    this.#fromPointer(e);
  };

  #onPointerMove = (e) => {
    // pointerdown で capture している間だけ追従する
    if (e.currentTarget.hasPointerCapture(e.pointerId)) this.#fromPointer(e);
  };

  #onKeyDown = (e) => {
    const dir = ARROW_KEYS[e.key];
    if (!dir) return;
    e.preventDefault();

    if (this.#axis === 'y') {
      // 上 / 右 でつまみが上へ、下 / 左で下へ
      const d = e.key === 'ArrowUp' || e.key === 'ArrowRight' ? -1 : 1;
      this.set(this.#x, this.#y + KEY_STEP * d);
    } else {
      this.set(this.#x + KEY_STEP * dir[0], this.#y + KEY_STEP * dir[1]);
    }
  };
}

// ============================================================
// DOM
// ============================================================

function createDom() {
  const tpl = document.createElement('template');
  tpl.innerHTML = pickrTpl;
  const root = tpl.content.firstElementChild;
  const $ = (selector) => root.querySelector(selector);

  return {
    root,
    button: $('.pcr-button'),
    app: $('.pcr-app'),
    lastColor: $('.pcr-last-color'),
    currentColor: $('.pcr-current-color'),
    palette: $('.pcr-palette'),
    paletteThumb: $('.pcr-color-palette .pcr-picker'),
    hue: $('.pcr-hue'),
    hueThumb: $('.pcr-color-chooser .pcr-picker'),
    input: $('.pcr-result'),
    save: $('.pcr-save'),
  };
}

// ============================================================
// Pickr
// ============================================================

/**
 * events:
 *   init   ()
 *   show   (color)
 *   hide   ()
 *   change (color)
 *   save   (color)
 * color は HSVColor（toHEX() / toCSS() / toHSV()）
 */
export default class Pickr {
  #dom;
  #palette;
  #hue;
  #color = new HSVColor();
  #lastColor = new HSVColor();
  #listeners = new Map();

  // 入力欄にフォーカスしている間は false。スライダー操作でも色を再計算しない
  #recalc = true;
  // 初期化中は change / save を発火しない
  #initializing = true;

  /**
   * @param {object}         opt
   * @param {string|Element} opt.el        置き換える要素（セレクタ可）
   * @param {string}         opt.default  初期色（HEX）
   */
  constructor({ el, default: defaultColor } = {}) {
    const target = typeof el === 'string' ? document.querySelector(el) : el;
    if (!(target instanceof Element)) {
      throw new TypeError('Pickr: `el` must be an element or a selector that matches one');
    }

    const dom = (this.#dom = createDom());

    // ダイアログは body 直下へ、ボタンは対象要素の位置へ
    document.body.append(dom.app);
    target.replaceWith(dom.root);

    this.#buildComponents();
    this.#bindEvents();

    this.setColor(defaultColor);

    // init のリスナーは new の後に登録されるため、発火は次フレームに遅らせる
    requestAnimationFrame(() => {
      this.#initializing = false;
      this.#emit('init');
    });
  }

  // ---------- public ----------

  on(event, cb) {
    if (!this.#listeners.has(event)) this.#listeners.set(event, []);
    this.#listeners.get(event).push(cb);
    return this;
  }

  isOpen() {
    return this.#dom.app.classList.contains('visible');
  }

  /** ダイアログ要素（.pcr-app） */
  getApp() {
    return this.#dom.app;
  }

  show() {
    if (this.isOpen()) return;

    this.#dom.app.classList.add('visible');
    this.#emit('show', this.#color);
  }

  hide() {
    if (!this.isOpen()) return;

    this.#dom.app.classList.remove('visible');
    this.#emit('hide');
  }

  /**
   * HEX 文字列を設定する。例: "#fff" / "#42445a"
   * @param {string}  str
   * @param {boolean} [silent=false] true なら「保存」扱いにしない（ボタン色・前回色を更新しない）
   * @returns {boolean} 受理されたか
   */
  setColor(str, silent = false) {
    const hsv = parseHex(str);
    return hsv ? this.#setHSV(...hsv, silent) : false;
  }

  // ---------- internal ----------

  #emit(event, ...args) {
    this.#listeners.get(event)?.forEach((cb) => cb(...args));
  }

  #buildComponents() {
    const { palette, paletteThumb, hue, hueThumb, currentColor } = this.#dom;

    this.#palette = new Moveable({
      wrapper: palette,
      element: paletteThumb,
      onstart: () => (this.#recalc = true),
      onchange: (x, y) => {
        const color = this.#color;

        if (this.#recalc) {
          color.s = x * 100;
          color.v = 100 - y * 100;
          this.#updateOutput();
        }

        const css = color.toCSS();
        paletteThumb.style.background = css;
        palette.style.background = `
          linear-gradient(to top, #000, transparent),
          linear-gradient(to left, hsl(${color.h} 100% 50%), #fff)`;
        currentColor.style.setProperty('--pcr-color', css);
      },
    });

    this.#hue = new Moveable({
      wrapper: hue,
      element: hueThumb,
      axis: 'y',
      onstart: () => (this.#recalc = true),
      onchange: (_x, y) => {
        if (this.#recalc) this.#color.h = y * 360;
        hueThumb.style.backgroundColor = `hsl(${this.#color.h} 100% 50%)`;
        this.#palette.refresh();
      },
    });
  }

  #bindEvents() {
    const { button, app, lastColor, input, save } = this.#dom;

    // 前回の色に戻す
    lastColor.addEventListener('click', () => this.#setHSV(...this.#lastColor.toHSV(), true));

    // 保存（ダイアログは閉じない。閉じるのは外側クリック / Esc / ボタン）
    save.addEventListener('click', () => this.#applyColor());

    // 手入力
    input.addEventListener('input', (e) => {
      if (this.setColor(e.target.value, true) && !this.#initializing) {
        this.#emit('change', this.#color);
      }
    });

    // 入力中はスライダー由来の再計算を止める
    const onFocusChange = (e) => {
      this.#recalc = e.type === 'blur';
      if (this.#recalc) this.#updateOutput();
    };
    input.addEventListener('focus', onFocusChange);
    input.addEventListener('blur', onFocusChange);

    // 開閉
    button.addEventListener('click', () => (this.isOpen() ? this.hide() : this.show()));

    document.addEventListener('keyup', (e) => {
      if (e.key === 'Escape' && this.isOpen()) this.hide();
    });

    // ダイアログ外を押したら閉じる
    document.addEventListener(
      'pointerdown',
      (e) => {
        if (!this.isOpen()) return;
        const path = e.composedPath();
        if (!path.includes(app) && !path.includes(button)) this.hide();
      },
      { capture: true },
    );
  }

  #updateOutput() {
    this.#dom.input.value = this.#color.toHEX();

    if (!this.#initializing && this.#recalc) {
      this.#emit('change', this.#color);
    }
  }

  #applyColor() {
    const css = this.#color.toCSS();
    this.#dom.lastColor.style.setProperty('--pcr-color', css);
    this.#dom.button.style.setProperty('--pcr-color', css);
    this.#lastColor = this.#color.clone();

    if (!this.#initializing) this.#emit('save', this.#color);
  }

  /** @returns {boolean} 範囲内で受理されたか */
  #setHSV(h, s, v, silent = false) {
    // NaN も弾く
    if (!(h >= 0 && h <= 360 && s >= 0 && s <= 100 && v >= 0 && v <= 100)) return false;

    // つまみを動かす間は色の再計算を止める（onchange で値を上書きしないため）
    const recalc = this.#recalc;
    this.#recalc = false;

    this.#color = new HSVColor(h, s, v);
    this.#hue.set(0, h / 360);
    this.#palette.set(s / 100, 1 - v / 100);

    if (!silent) this.#applyColor();
    if (recalc) this.#updateOutput();

    this.#recalc = recalc;
    return true;
  }
}
