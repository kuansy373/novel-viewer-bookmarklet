import { createEqualsIcon, makeDraggable } from './shared.js';
import {
  STYLE_KEY_RE,
  styleKey,
  chunkHTMLSafe,
  hslToHex,
  getContrast,
  isPlainObject,
  parseTextShadowBlur,
  formatTextShadow,
  sortByStyleNumber,
  sortKeysByStyleNumber,
  formatKeyRanges,
  formatStyleNumbers,
  parseRestoreKeyword,
  toStyleMap,
  expandBase,
  extractBase,
  expandBaseInText,
  normalizeJSONString,
  validateAndParseJSON,
  normalizeSearchConfigs,
  parseSearchConfigs,
  serializeSearchConfigs,
  SEARCH_CONFIG_KEYS,
  hasLegacySearchConfigs,
  migrateLegacySearchConfigs,
} from './pure.js';
import {
  afterNextPaint,
  createOverlay,
  bindNumberInput,
  adjustInputWidth,
  copyToClipboard,
  flashText,
  tryStorage,
  getRandomHSL,
  getSelectionDirection,
} from './helpers.js';
import Pickr from './pickr.js';
import { jsonWindow as jsonWindowTpl } from '../build/templates.json';
import windowStyles from '../build/novel-window.min.css';
import pickrCss from '../build/classic.min.css';
import jsonWinStyles from '../build/json-window.min.css';

const styleEl = document.createElement('style');
document.head.appendChild(styleEl);
styleEl.textContent = windowStyles + pickrCss;

// ==============================
// DOM要素
// ==============================

const win = window;
const doc = document;

const novelDisplay = doc.getElementById('novelDisplay');

const scrollPanel = doc.getElementById('scrollPanel');
const scrollOpenBtn = doc.getElementById('scrollOpenBtn');
const scrollCloseBtn = doc.getElementById('scrollCloseBtn');

const fontPanel = doc.getElementById('fontPanel');
const fontOpenBtn = doc.getElementById('fontOpenBtn');
const fontCloseBtn = doc.getElementById('fontCloseBtn');

const colorPanel = doc.getElementById('colorPanel');
const colorOpenBtn = doc.getElementById('colorOpenBtn');
const colorCloseBtn = doc.getElementById('colorCloseBtn');

const stylePanel = doc.getElementById('stylePanel');
const styleOpenBtn = doc.getElementById('styleOpenBtn');
const styleCloseBtn = doc.getElementById('styleCloseBtn');

const scrollSliderRight = doc.getElementById('scrollSliderRight');
const scrollSliderLeft = doc.getElementById('scrollSliderLeft');
const scrollSliders = [scrollSliderRight, scrollSliderLeft];

// ==============================
// スクロール（自動スクロール・高さキャッシュ）
// ==============================

// --- 高さキャッシュ ---

let cachedViewportHeight = 0;
function updateViewportHeightCache() {
  cachedViewportHeight = win.visualViewport?.height ?? win.innerHeight;
}

let cachedBodyHeight = 0;
function updateBodyHeightCache() {
  cachedBodyHeight = doc.body.offsetHeight;
}

const EDGE_TOLERANCE_PX = 5;

function isAtBottom() {
  return win.scrollY + cachedViewportHeight >= cachedBodyHeight - EDGE_TOLERANCE_PX;
}

function updateSliderThumbPosition() {
  const h = cachedViewportHeight;
  doc.documentElement.style.setProperty('--slider-height', `${h}px`);
  doc.documentElement.style.setProperty('--slider-thumb-top', `${h * 0.9}px`);
}

// body高さ変化対応
let layoutRefreshPending = false;

function refreshBodyHeightLater() {
  if (layoutRefreshPending) return;
  layoutRefreshPending = true;

  afterNextPaint(() => {
    layoutRefreshPending = false;
    updateBodyHeightCache();
    updateSliderDisabled();
  });
}

win.visualViewport?.addEventListener('resize', () => {
  updateViewportHeightCache();
  updateSliderDisabled();
  updateSliderThumbPosition();
});

updateViewportHeightCache();
updateSliderThumbPosition();

// --- 自動スクロール ---

const scroller = doc.scrollingElement || doc.documentElement;
let scrollSpeed = 0;
let lastTimestamp = null;
let rafId = null;
let preciseScroll = 0;

// スライダー値に掛ける倍率（Scroll Panel の Speed scale で更新される）
let speedScale = 0;

// 経過時間の上限（ms）。タブ復帰時などの急激な飛びを防ぐ
const MAX_FRAME_ELAPSED_MS = 32;

function forceScroll(timestamp) {
  if (lastTimestamp === null) {
    lastTimestamp = timestamp;
    preciseScroll = scroller.scrollTop;
  }

  if (scrollSpeed === 0) {
    rafId = null;
    lastTimestamp = null;
    return;
  }

  const elapsed = Math.min(timestamp - lastTimestamp, MAX_FRAME_ELAPSED_MS);

  preciseScroll += (scrollSpeed * elapsed) / 1000;
  scroller.scrollTop = preciseScroll;

  lastTimestamp = timestamp;

  rafId = requestAnimationFrame(forceScroll);
}

function startScrollLoop() {
  if (rafId === null && scrollSpeed !== 0) {
    rafId = requestAnimationFrame(forceScroll);
  }
}

function setScrollSpeed(sliderValue) {
  scrollSpeed = sliderValue * speedScale;
}

// ユーザーが手動スクロールした場合に基準を現在位置に更新
function syncPreciseScroll() {
  if (rafId !== null && Math.abs(scroller.scrollTop - preciseScroll) > 2) {
    preciseScroll = scroller.scrollTop;
  }
}

// --- スライダー（無効化・リセット・入力） ---

// 最下部でスクロールスライダーリセットし、操作無効化
let isSliderDisabled = false;

function updateSliderDisabled() {
  const atBottom = isAtBottom();

  if (atBottom === isSliderDisabled) return;

  isSliderDisabled = atBottom;
  if (atBottom) resetScrollSliders();
  setScrollSlidersDisabled(atBottom);
}

function setScrollSlidersDisabled(disabled) {
  scrollSliders.forEach((slider) => {
    slider.disabled = disabled;
  });
}

const openBtns = [scrollOpenBtn, fontOpenBtn, styleOpenBtn, colorOpenBtn];

function setOpenBtnsVisibility(visible) {
  const display = visible ? 'block' : 'none';
  openBtns.forEach((btn) => {
    btn.style.display = display;
  });
}

function resetScrollSliders() {
  scrollSliders.forEach((slider) => {
    slider.value = 0;
  });
  scrollSpeed = 0;
  lastTimestamp = null;
  setOpenBtnsVisibility(true);
}

function onSliderInput(e) {
  const val = +e.target.value;
  setScrollSpeed(val);
  setOpenBtnsVisibility(val === 0);

  scrollSliders.forEach((slider) => {
    if (slider !== e.target) slider.value = val;
  });
  startScrollLoop();
}

scrollSliders.forEach((slider) => {
  slider.addEventListener('input', onSliderInput);
  slider.addEventListener('contextmenu', (e) => e.preventDefault());
});

// タブまたはウィンドウの非アクティブでスライダー値リセット
doc.addEventListener('visibilitychange', () => {
  if (doc.hidden) {
    resetScrollSliders();
  }
});

win.addEventListener('blur', resetScrollSliders);

// ==============================
// ページ分割表示
// ==============================

const CHUNK_SIZE = 50;
const SWITCH_LOCK_MS = 50;
const PAGING_MIN_CHARS = 10000; // これを超える文字数のときだけページ移動を有効にする

// 端から離れた距離がビューポート高さのこの割合を超えると、次に端へ着いたときにページ移動を確認する
const PROMPT_ARM_RATIO = 0.25;
const FIRST_PAGE_TOP_ARM_RATIO = 0.64; // 1ページ目の上端だけ別の割合

let novelData = null; // NOVEL_DATA の中身（受信前は null）
let isPagingEnabled = false;
let currentIndex = 0;

let promptShownForward = false;
let promptShownBackward = false;
let isScrollHandlerPaused = false;

// --- 描画 ---

function createSpan(html) {
  const span = doc.createElement('span');
  span.innerHTML = html;
  return span;
}

function renderPart(pageIndex) {
  const frag = doc.createDocumentFragment();
  const range = novelData.pageRanges[pageIndex];

  // 前ページのtailを半透明で追加
  if (pageIndex > 0) {
    const prevRange = novelData.pageRanges[pageIndex - 1];
    const tail = createSpan(novelData.novelHtml.slice(prevRange.tailHtmlStart, prevRange.endHtmlPos));
    tail.style.opacity = '0.5';
    frag.appendChild(tail);
  }

  // メイン本文をchunk分割してspan生成
  const mainHTML = novelData.novelHtml.slice(range.startHtmlPos, range.endHtmlPos);
  for (const chunkHTML of chunkHTMLSafe(mainHTML, CHUNK_SIZE)) {
    frag.appendChild(createSpan(chunkHTML));
  }

  novelDisplay.replaceChildren(frag);
}

// NOVEL_DATA を受け取り、指定ページ（省略時は1ページ目）を表示する
// scrollRatio はスクロール可能範囲に対する位置（0 = 先頭、1 = 末尾）
function loadNovel(data, { pageIndex = 0, scrollRatio = 0 } = {}) {
  novelData = data;
  isPagingEnabled = data.totalVisibleChars > PAGING_MIN_CHARS;
  currentIndex = pageIndex;
  renderPart(currentIndex);

  afterNextPaint(() => {
    updateViewportHeightCache();
    updateBodyHeightCache();
    if (scrollRatio > 0) {
      isScrollHandlerPaused = true;
      win.scrollTo(0, scrollRatio * (scroller.scrollHeight - scroller.clientHeight));
      finishSwitch();
    }
    updateSliderDisabled();
    updateSliderThumbPosition();
  });
}

// --- 移動オーバーレイ ---

function isValidPage(pageIndex) {
  return pageIndex >= 0 &&
         pageIndex < novelData.pageRanges.length &&
         novelData.pageCharCounts[pageIndex] > 0;
}

const pageSwitchOverlay = doc.getElementById('pageSwitchOverlay');
const pageInput = doc.getElementById('pageInput');
const pageYesBtn = doc.getElementById('pageYesBtn');
const pageNoBtn = doc.getElementById('pageNoBtn');

let pageField = null;

const pageOverlay = createOverlay(pageSwitchOverlay, {
  onClose: () => {
    if (pageField) pageField.unbind();
    pageField = null;
  },
  onCancel: () => {
    isScrollHandlerPaused = false;
    resetPromptFlags();
  },
});

function showPageSwitchOverlay(defaultPage, maxPage, onYes) {
  pageInput.value = defaultPage;
  adjustInputWidth(pageInput);
  pageInput.max = maxPage;

  pageOverlay.open();

  // 入力制御（範囲は pageInput の min / max 属性）
  pageField = bindNumberInput(pageInput, {
    integer: true,
    isValid: (page) => isValidPage(page - 1),
    afterUpdate: () => adjustInputWidth(pageInput),
  });

  pageOverlay.on(pageYesBtn, 'click', () => {
    const targetPage = pageField.getValue();
    pageOverlay.close();
    onYes(targetPage);
  });
  pageOverlay.on(pageNoBtn, 'click', pageOverlay.cancel);
}

// --- スクロール連動 ---

function resetPromptFlags() {
  promptShownForward = false;
  promptShownBackward = false;
}

// 切替後、一定時間置いて isScrollHandlerPaused を解除し、プロンプトのフラグをリセットする
function finishSwitch() {
  setTimeout(() => {
    isScrollHandlerPaused = false;
  }, SWITCH_LOCK_MS);
  resetPromptFlags();
}

// スクロール位置に応じて、前後ページへの移動を確認するオーバーレイを出す
function checkPagePrompt() {
  const scrollTop = win.scrollY;
  const scrollBottom = scrollTop + cachedViewportHeight;
  const bodyHeight = cachedBodyHeight;

  // 下方向・最下部で次ページ
  if (
    isPagingEnabled &&
    isAtBottom() &&
    currentIndex < novelData.pageRanges.length - 1 &&
    promptShownForward &&
    isValidPage(currentIndex + 1)
  ) {
    const nextPage = currentIndex + 2;
    showPageSwitchOverlay(nextPage, novelData.numPages, (targetPage) => {
      isScrollHandlerPaused = true;
      currentIndex = targetPage - 1;
      renderPart(currentIndex);
      afterNextPaint(updateBodyHeightCache);
      win.scrollTo(0, 0);
      setScrollSlidersDisabled(false);
      finishSwitch();
    });
  } else if (scrollBottom < bodyHeight - cachedViewportHeight * PROMPT_ARM_RATIO) {
    // 最下部から（25%）離れたらフラグON
    promptShownForward = true;
  }

  // 上方向・最上部で前ページ
  if (
    isPagingEnabled &&
    scrollTop <= EDGE_TOLERANCE_PX &&
    promptShownBackward
  ) {
    const targetPageForPrompt = currentIndex === 0 ? novelData.validPageCount : currentIndex;
    resetScrollSliders();
    showPageSwitchOverlay(targetPageForPrompt, novelData.numPages, (targetPage) => {
      isScrollHandlerPaused = true;
      currentIndex = targetPage - 1;
      renderPart(currentIndex);
      afterNextPaint(() => {
        updateBodyHeightCache();
        if (currentIndex === novelData.pageRanges.length - 1) {
          win.scrollTo(0, 0);
        } else {
          win.scrollTo(0, 1e9);
          setScrollSlidersDisabled(true);
        }
        finishSwitch();
      });
    });
  } else if (scrollTop > (currentIndex === 0 ? cachedViewportHeight * FIRST_PAGE_TOP_ARM_RATIO : cachedViewportHeight * PROMPT_ARM_RATIO)) {
    // 最上部から（1ページ目:64%、それ以外:25%）離れたらフラグON
    promptShownBackward = true;
  }
}

win.addEventListener('scroll', () => {
  if (isScrollHandlerPaused) return;
  syncPreciseScroll();
  updateSliderDisabled();
  checkPagePrompt();
}, { passive: true });

// ==============================
// Panel 開閉
// ==============================

function setOpen(el, open) {
  el.classList.toggle('is-open', open);
}

function bindToggle(openBtn, closeBtn, panel) {
  openBtn.addEventListener('click', () => setOpen(panel, true));
  closeBtn.addEventListener('click', () => setOpen(panel, false));
}
bindToggle(scrollOpenBtn, scrollCloseBtn, scrollPanel);
bindToggle(fontOpenBtn, fontCloseBtn, fontPanel);
bindToggle(colorOpenBtn, colorCloseBtn, colorPanel); // colorOpenBtn の非表示は CSS
bindToggle(styleOpenBtn, styleCloseBtn, stylePanel);

// ==============================
// Scroll Panel（自動スクロール設定）
// ==============================

const SCROLL_FIELD_MAP = {
  scrollRight:      { prop: 'checked', event: 'change',  key: 'right',       parser: null },
  scrollLeft:       { prop: 'checked', event: 'change',  key: 'left',        parser: null },
  scrollS:          { prop: 'value',   event: 'input',   key: 'shadow',      parser: Number },
  scrollO:          { prop: 'value',   event: 'input',   key: 'opacity',     parser: parseFloat },
  scrollB:          { prop: 'checked', event: 'change',  key: 'border',      parser: null },
  scrollC:          { prop: 'checked', event: 'change',  key: 'colorIn',     parser: null },
  scrollX:          { prop: 'value',   event: 'input',   key: 'position',    parser: Number },
  scrollW:          { prop: 'value',   event: 'input',   key: 'width',       parser: Number },
  scrollSpeedScale: { prop: 'value',   event: 'input',   key: 'speedScale',  parser: parseFloat },
  scrollShowThumb:  { prop: 'checked', event: 'change',  key: 'showThumb',   parser: null },
};

function applyScrollSettings(settings) {
  Object.entries(SCROLL_FIELD_MAP).forEach(([id, { prop, event, key }]) => {
    const value = settings[key];
    if (value === undefined) return;
    const el = doc.getElementById(id);
    if (!el) return;
    el[prop] = value;
    el.dispatchEvent(new Event(event));
  });
}

// --- イベント ---

// Right/Left
const scrollRightBox = doc.getElementById('scrollRight');
const scrollLeftBox = doc.getElementById('scrollLeft');

function updateDisplay() {
  scrollSliderRight.style.display = scrollRightBox.checked ? 'block' : 'none';
  scrollSliderLeft.style.display = scrollLeftBox.checked ? 'block' : 'none';
}

[scrollRightBox, scrollLeftBox].forEach(box => {
  box.addEventListener('change', updateDisplay);
});

// Shadow
bindNumberInput(doc.getElementById('scrollS'), {
  onValid: val => {
    const shadow = val < 0 ? `inset 0 0 ${Math.abs(val)}px` : `0 0 ${val}px`;
    scrollSliders.forEach(el => el.style.boxShadow = shadow);
  },
});

// Opacity
bindNumberInput(doc.getElementById('scrollO'), {
  onValid: num => scrollSliders.forEach(el => el.style.opacity = num / 100),
});

// Border & Color（どちらか一方のみON）
const scrollBorderBox = doc.getElementById('scrollB');
const scrollColorBox = doc.getElementById('scrollC');
[[scrollBorderBox, scrollColorBox], [scrollColorBox, scrollBorderBox]].forEach(([el, otherEl]) => {
  el.addEventListener('change', e => {
    if (e.target.checked) {
      otherEl.checked = false;
      otherEl.dispatchEvent(new Event('change'));
    }

    const isBorder = scrollBorderBox.checked;
    const isColorIn = scrollColorBox.checked;

    scrollSliders.forEach(sl => {
      sl.style.borderRight = isBorder ? '1px solid currentColor' : 'none';
      sl.style.borderLeft = isBorder ? '1px solid currentColor' : 'none';
      sl.style.setProperty(
        'background',
        isColorIn ? 'currentColor' : 'transparent',
        'important'
      );
    });
  });
});

// Position & Width
bindNumberInput(doc.getElementById('scrollX'), {
  onValid: val => doc.documentElement.style.setProperty('--slider-x', `${val}px`),
});
// Width: 負の値ならスライダーの正の向きを反転（幅は絶対値）
bindNumberInput(doc.getElementById('scrollW'), {
  onValid: val => {
    doc.documentElement.style.setProperty('--slider-width', `${Math.abs(val)}px`);
    scrollSliders.forEach(el => el.classList.toggle('is-reversed', val < 0));
  },
});

// Speed Scale
const speedScaleInput = doc.getElementById('scrollSpeedScale');

bindNumberInput(speedScaleInput, {
  onValid: num => {
    speedScale = num;
    setScrollSpeed(+scrollSliderRight.value);
  },
});

// Slider thumb
doc.getElementById('scrollShowThumb').addEventListener('change', e => {
  scrollSliders.forEach((slider) => {
    slider.classList.toggle('hide-thumb', !e.target.checked);
  });
});

applyScrollSettings({
  right:      false,
  left:       false,
  shadow:     0,
  opacity:    100,
  border:     true,
  colorIn:    false,
  position:   10,
  width:      70,
  speedScale: 15,
  showThumb:  true
});

// ==============================
// Font Panel
// ==============================

// 各設定の初期値（未設定のときに使う。初期値を変えるときはここだけ）
const FONT_DEFAULTS = { fontSize: 23, fontWeight: 400, letterSpacing: 30 };

const FONT_MODES = {
  'Font size': {
    min: 10, max: 50, step: 1,
    getValue: () => parseInt(novelDisplay.style.fontSize, 10) || FONT_DEFAULTS.fontSize,
    format: v => `${v}px`,
    apply: v => { novelDisplay.style.fontSize = `${v}px`; },
  },
  'Font weight': {
    min: 100, max: 900, step: 100,
    getValue: () => parseInt(novelDisplay.style.fontWeight, 10) || FONT_DEFAULTS.fontWeight,
    format: v => `${v}`,
    apply: v => { novelDisplay.style.fontWeight = v; },
  },
  'Letter spacing': {
    min: -10, max: 100, step: 1,
    getValue: () => {
      const v = parseInt(novelDisplay.style.letterSpacing, 10);
      return Number.isNaN(v) ? FONT_DEFAULTS.letterSpacing : v;
    },
    format: v => `${v}%`,
    apply: v => {
      novelDisplay.style.letterSpacing = `${v}%`;
    },
  },
  'Text shadow': {
    min: 0, max: 30, step: 1,
    getValue: () => {
      return parseTextShadowBlur(novelDisplay.style.textShadow);
    },
    format: v => `${v}px`,
    apply: v => {
      novelDisplay.style.textShadow = formatTextShadow(v);
    },
  },
};

// 他のGoogle Fontsを使いたい場合は、JSONの fontFamily に直接書く
const FONT_LIST = [
  'serif',
  'sans-serif',
  'Noto Serif JP',
  'Noto Sans JP',
];

const DEFAULT_FONT = 'Noto Serif JP';

// Google Fonts を読み込まず、CSSの総称フォントとしてそのまま適用するもの
const GENERIC_FONTS = new Set([
  'serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui',
]);

// 軸を指定しないと Google Fonts は 400 だけを返すため、wght軸付きで読み込む。
// 範囲が合わない・軸を持たないフォントは読み込みに失敗する（エラー本文に有効な範囲は含まれない）ため、
// 「FONT_WEIGHT_AXES の範囲 → FONT_WEIGHT_AXIS → 軸なし」の順に試す（loadGoogleFont）
const FONT_WEIGHT_AXIS = '100..900';

// wght軸の範囲が FONT_WEIGHT_AXIS と異なる可変フォントだけ載せる
const FONT_WEIGHT_AXES = {
  'Noto Serif JP': '200..900',
  'M PLUS 1 Code': '100..700',
};

const fontSelect      = fontPanel.querySelector('#fontSelect');
const fontModeSelect  = fontPanel.querySelector('#modeSelect');
const fontValueLabel  = fontPanel.querySelector('#valueLabel');
const fontSlider      = fontPanel.querySelector('#slider');
const fontDecreaseBtn = fontPanel.querySelector('#sliderDecrease');
const fontIncreaseBtn = fontPanel.querySelector('#sliderIncrease');

// select の option は FONT_LIST / FONT_MODES から生成
fontModeSelect.append(...Object.keys(FONT_MODES).map(m => new Option(m, m)));
fontSelect.append(...FONT_LIST.map(f => new Option(f, f)));

let currentFontMode = 'Font size';

function updateFontControls() {
  const mode = FONT_MODES[currentFontMode];
  fontSlider.min   = mode.min;
  fontSlider.max   = mode.max;
  fontSlider.step  = mode.step;
  fontSlider.value = mode.getValue();
  fontValueLabel.textContent = mode.format(fontSlider.value);
}

function adjustFontSlider(delta) {
  const value = parseInt(fontSlider.value, 10) + delta * parseInt(fontSlider.step || 1, 10);
  if (value >= parseInt(fontSlider.min, 10) && value <= parseInt(fontSlider.max, 10)) {
    fontSlider.value = value;
    fontSlider.dispatchEvent(new Event('input'));
  }
}

function getWeightAxisCandidates(font) {
  return [...new Set([FONT_WEIGHT_AXES[font], FONT_WEIGHT_AXIS, null])]
    .filter((axis) => axis !== undefined);
}

// Google Fonts の読み込み。wght軸の範囲の候補を順に試し、失敗したら次の候補で読み直す（null は軸なし）
function loadGoogleFont(font, linkId, axes = getWeightAxisCandidates(font)) {
  const [axis, ...restAxes] = axes;
  const family = font.trim().split(/\s+/).map(encodeURIComponent).join('+');
  const link = doc.createElement('link');
  link.id   = linkId;
  link.rel  = 'stylesheet';
  link.href = 'https://fonts.googleapis.com/css2?family=' + family
    + (axis ? `:wght@${axis}` : '') + '&display=swap';
  link.addEventListener('load', () => {
    doc.fonts?.ready.then(refreshBodyHeightLater);
  });
  link.addEventListener('error', () => {
    link.remove();
    if (restAxes.length) loadGoogleFont(font, linkId, restAxes);
  });
  doc.head.appendChild(link);
}

function applyFont(font) {
  font = font.replace(/\+/g, ' ').trim();
  const isGeneric = GENERIC_FONTS.has(font);

  // JSONで指定された、一覧にないフォントも select に表示する
  if (![...fontSelect.options].some(o => o.value === font)) {
    fontSelect.append(new Option(font, font));
  }
  fontSelect.value = font;

  if (isGeneric) {
    doc.body.style.fontFamily = font;
  } else {
    const linkId = 'gf-font-' + font.replace(/\s+/g, '-');
    if (!doc.getElementById(linkId)) loadGoogleFont(font, linkId);
    doc.body.style.fontFamily = `'${font}', sans-serif`;
  }
  refreshBodyHeightLater();
}

fontModeSelect.value = currentFontMode;
fontModeSelect.addEventListener('change', () => {
  currentFontMode = fontModeSelect.value;
  updateFontControls();
});

fontSlider.addEventListener('input', () => {
  const mode = FONT_MODES[currentFontMode];
  mode.apply(fontSlider.value);
  fontValueLabel.textContent = mode.format(fontSlider.value);
  refreshBodyHeightLater();
});

fontDecreaseBtn.addEventListener('click', () => adjustFontSlider(-1));
fontIncreaseBtn.addEventListener('click', () => adjustFontSlider(1));
fontSelect.addEventListener('change', () => applyFont(fontSelect.value));

// 初期化
// フォントの適用は、初期スタイルの決定後（JSONセクション末尾）に行う
Object.values(FONT_MODES).forEach(mode => mode.apply(mode.getValue()));
updateFontControls();

// ==============================
// Color Panel
// ==============================

const colorDragHandle = doc.getElementById('dragHandle');
const contrastEl = doc.getElementById('contrastRatio');
const bgHexInput = doc.getElementById('bgHex');
const fgHexInput = doc.getElementById('fgHex');
const bgLockCheckbox = doc.getElementById('color-toggle-bg-lock');
const fgLockCheckbox = doc.getElementById('color-toggle-fg-lock');
const bgLockIcon = doc.getElementById('bgLockIcon');
const fgLockIcon = doc.getElementById('fgLockIcon');

colorDragHandle.innerHTML = createEqualsIcon();
makeDraggable(colorDragHandle, colorPanel, doc);

const colorState = {
  savedFg: '#000000', currentFg: '#000000',
  savedBg: '#ffffff', currentBg: '#ffffff',
};

// true の間は <meta name="theme-color"> を常に現在のBG色に一致させる。false で meta を除去
let isThemeColorEnabled = false;

function syncThemeColorMeta() {
  let meta = doc.head.querySelector('meta[name="theme-color"]');
  if (!isThemeColorEnabled) {
    meta?.remove();
    return;
  }
  if (!meta) {
    meta = doc.createElement('meta');
    meta.name = 'theme-color';
    doc.head.appendChild(meta);
  }
  meta.content = colorState.currentBg;
}

function setCssColorVars() {
  const rootStyle = doc.documentElement.style;
  rootStyle.setProperty('--current-fg', colorState.currentFg);
  rootStyle.setProperty('--current-bg', colorState.currentBg);
  syncThemeColorMeta();
}

function updateColorHexDisplays() {
  bgHexInput.value = colorState.currentBg;
  fgHexInput.value = colorState.currentFg;
  updateLockIcons();
}

function updateContrast() {
  contrastEl.textContent = getContrast(
    colorState.currentFg,
    colorState.currentBg
  );
}

// 現在色をCSS変数とコントラスト表示に反映する
function applyColors() {
  setCssColorVars();
  updateContrast();
}

// applyColors に加えて、HEX入力欄とロックアイコンも現在色に合わせる
function refreshColorUI() {
  applyColors();
  updateColorHexDisplays();
}

let savedPickrLeft = null;
let savedPickrTop = null;

function initPickr(id) {
  const isFg = id === 'fg';

  function setCurrent(v) {
    if (isFg) colorState.currentFg = v;
    else      colorState.currentBg = v;
  }

  function setSaved(v) {
    if (isFg) colorState.savedFg = v;
    else      colorState.savedBg = v;
  }

  function getSaved() {
    return isFg ? colorState.savedFg : colorState.savedBg;
  }

  function previewColor(hex) {
    setCurrent(hex);
    applyColors();
  }

  const pickr = new Pickr({
    el: `#${id}Swatch`,
    default: getSaved(),
  });

  pickr.on('init', () => {
    const app = pickr.getApp();
    const resultInput = app.querySelector('.pcr-result');
    const copyBtn = app.querySelector('.pcr-copy');
    const dragBtn = app.querySelector('.pcr-drag-handle');

    dragBtn.innerHTML = createEqualsIcon();
    makeDraggable(dragBtn, app, doc, (left, top) => {
      savedPickrLeft = left;
      savedPickrTop  = top;
    });

    copyBtn.addEventListener('click', () => {
      if (resultInput.value !== '-') copyToClipboard(copyBtn, resultInput.value);
    });
  });

  pickr.on('show', (color) => {
    previewColor(color.toHEX());
    if (savedPickrLeft && savedPickrTop) {
      doc.querySelectorAll('.pcr-app').forEach(a => {
        a.style.setProperty('left',   savedPickrLeft);
        a.style.setProperty('top',    savedPickrTop);
        a.style.setProperty('right',  'auto');
        a.style.setProperty('bottom', 'auto');
      });
    }
  });

  pickr.on('change', (color) => {
    previewColor(color.toHEX());
  });

  pickr.on('save', (color) => {
    const hex = color.toHEX();
    setSaved(hex);
    previewColor(hex);
    updateLockIcons();
  });

  pickr.on('hide', () => {
    previewColor(getSaved());
  });

  return pickr;
}

const bgPickr = initPickr('bg');
const fgPickr = initPickr('fg');

// 初期色をCSS変数・コントラスト・HEX欄に反映する
refreshColorUI();

function renderLockIcon(icon, locked, color) {
  icon.textContent = locked ? '🔒' : '🔓';
  icon.style.background = color;
  icon.style.border = locked ? `6px ridge ${color}` : '';
  icon.style.borderRadius = locked ? '0px' : '4px';
}

function updateLockIcons() {
  const bgLocked = bgLockCheckbox.checked;
  const fgLocked = fgLockCheckbox.checked;

  renderLockIcon(bgLockIcon, bgLocked, bgLocked ? colorState.savedBg : bgHexInput.value);
  renderLockIcon(fgLockIcon, fgLocked, fgLocked ? colorState.savedFg : fgHexInput.value);
}

// HEX 欄の値を Pickr に読み込む
[
  { id: 'bg', pickr: bgPickr, hexInput: bgHexInput },
  { id: 'fg', pickr: fgPickr, hexInput: fgHexInput },
].forEach(({ id, pickr, hexInput }) => {
  doc.getElementById(`${id}HexLoad`).addEventListener('click', () => {
    const val = hexInput.value.trim();
    if (/^#[0-9a-fA-F]{6}$/.test(val)) {
      pickr.setColor(val, true);
    }
    pickr.show();
    updateLockIcons();
  });
});

// コントラスト範囲の入力制御（範囲は min / max 属性）
const contrastMinField = bindNumberInput(doc.getElementById('contrastMin'));
const contrastMaxField = bindNumberInput(doc.getElementById('contrastMax'));

// Random の色履歴（[0] は最初の Random を押す直前の色）
const colorHistory = [];
let colorHistoryIndex = -1;

const colorBtnWrapper = doc.getElementById('colorBtnWrapper');
const colorUndoBtn = doc.getElementById('colorUndoBtn');
const colorRedoBtn = doc.getElementById('colorRedoBtn');

// BG/FG 両方ロック中は Random を Undo/Redo に切り替え、履歴の端ではボタンを無効化
function updateColorHistoryUI() {
  const bgLocked = bgLockCheckbox.checked;
  const fgLocked = fgLockCheckbox.checked;
  colorBtnWrapper.classList.toggle('is-history-mode', bgLocked && fgLocked);
  colorUndoBtn.disabled = colorHistoryIndex <= 0;
  colorRedoBtn.disabled = colorHistoryIndex >= colorHistory.length - 1;
}
// ロックの切り替えで、ロックアイコンと Random / Undo-Redo の表示を更新
[bgLockCheckbox, fgLockCheckbox].forEach(box => {
  box.addEventListener('change', () => {
    updateLockIcons();
    updateColorHistoryUI();
  });
});

// delta: -1 = Undo, +1 = Redo
function stepColorHistory(delta) {
  const next = colorHistoryIndex + delta;
  if (next < 0 || next >= colorHistory.length) return;
  colorHistoryIndex = next;

  const { bg, fg } = colorHistory[next];
  colorState.currentBg = colorState.savedBg = bg;
  colorState.currentFg = colorState.savedFg = fg;

  refreshColorUI();
  updateColorHistoryUI();
}
colorUndoBtn.addEventListener('click', () => stepColorHistory(-1));
colorRedoBtn.addEventListener('click', () => stepColorHistory(1));

const MAX_RANDOM_COLOR_TRIALS = 300;

function getRandomHex() {
  return hslToHex(getRandomHSL());
}

function applyRandomColors() {
  const bgLocked = bgLockCheckbox.checked;
  const fgLocked = fgLockCheckbox.checked;
  if (bgLocked && fgLocked) return;

  const contrastMin = contrastMinField.getValue();
  const contrastMax = contrastMaxField.getValue();

  for (let trial = 0; trial < MAX_RANDOM_COLOR_TRIALS; trial++) {
    const bgHex = bgLocked ? colorState.currentBg : getRandomHex();
    const fgHex = fgLocked ? colorState.currentFg : getRandomHex();

    const ratio = parseFloat(getContrast(fgHex, bgHex));
    if (ratio >= contrastMin && ratio <= contrastMax) {
      // 履歴: 初回は適用前の色を起点として記録し、Undo 後の Random では Redo 側を破棄
      if (colorHistory.length === 0) {
        colorHistory.push({ bg: colorState.currentBg, fg: colorState.currentFg });
        colorHistoryIndex = 0;
      }
      colorHistory.length = colorHistoryIndex + 1;

      if (!bgLocked) { colorState.currentBg = bgHex; colorState.savedBg = bgHex; }
      if (!fgLocked) { colorState.currentFg = fgHex; colorState.savedFg = fgHex; }

      colorHistory.push({ bg: colorState.currentBg, fg: colorState.currentFg });
      colorHistoryIndex = colorHistory.length - 1;

      refreshColorUI();
      updateColorHistoryUI();
      return;
    }
  }
  alert('指定されたコントラスト範囲に合うランダム色の組み合わせが見つかりませんでした');
}
doc.getElementById('randomColorBtn').addEventListener('click', applyRandomColors);
updateColorHistoryUI();

doc.querySelectorAll('.copy-btn').forEach((button) => {
  button.addEventListener('click', () => {
    const targetInput = doc.getElementById(button.dataset.target);
    if (targetInput && targetInput.value !== '-') {
      copyToClipboard(button, targetInput.value);
    }
  });
});

doc.getElementById('swapColorsBtn').addEventListener('click', () => {
  // ロック状態を無視してスワップ
  [colorState.currentFg, colorState.currentBg] = [colorState.currentBg, colorState.currentFg];
  [colorState.savedFg, colorState.savedBg] = [colorState.savedBg, colorState.savedFg];

  setCssColorVars();
  updateColorHexDisplays();
});

// ==============================
// テキスト選択で検索ショートカット
// ==============================

let pendingSelection = null;
let currentSearchText = '';

doc.addEventListener('selectionchange', () => {
  const sel = win.getSelection();
  if (!sel.rangeCount || sel.isCollapsed) return;

  const range = sel.getRangeAt(0);

  if (
    !novelDisplay.contains(range.startContainer) ||
    !novelDisplay.contains(range.endContainer)
  ) return;

  // 長い選択でも毎回の文字列化を避けるため、範囲チェックの後に行う
  const text = sel.toString().trim();
  if (!text) return;

  pendingSelection = {
    text,
    range: range.cloneRange(),
    direction: getSelectionDirection(sel)
  };
});

const defaultConfigs = normalizeSearchConfigs({
  label: ['自由検索', '日本語訳', 'だれ？', '意味 読み方', 'とは？', 'どこ？'],
  query: ['', '日本語訳', 'だれ', '意味 読み方', 'とは', 'どこ'],
  side: ['left', 'left', 'left', 'right', 'right', 'right'],
  offsetY: [0, 40, 80, 0, 40, 80],
});

// 検索メニューの設定（実行時は列ごとの配列。保存・JSONでは serializeSearchConfigs の形式）。
// Style の searchConfigs がオブジェクトならそれを、なければデフォルトを使う
let searchConfigs = defaultConfigs;

function getSearchConfigs() {
  return searchConfigs;
}

function setSearchConfigs(configs) {
  searchConfigs = isPlainObject(configs) ? parseSearchConfigs(configs) : defaultConfigs;
  createMenus();
}

const menus = [];

// 選択テキスト + 追加のクエリで検索を開き、メニューを閉じる
function openSearch(engineUrl, extraQuery) {
  const query = encodeURIComponent(`${currentSearchText} ${extraQuery}`.trim());
  win.open(engineUrl + query, '_blank', 'noopener,noreferrer');
  hideMenus();
}

// query が空の項目は入力欄（label は placeholder）、そうでなければボタン
function createSearchControl(label, query, engineUrl) {
  if (query) {
    const btn = doc.createElement('button');
    btn.textContent = label;
    btn.addEventListener('click', () => openSearch(engineUrl, query));
    return btn;
  }

  const input = doc.createElement('input');
  input.type = 'text';
  input.placeholder = label;
  input.addEventListener('keydown', (e) => {
    // 日本語入力の変換確定の Enter では検索しない（keyCode 229 は Safari 対策）
    if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return;
    openSearch(engineUrl, input.value.trim());
    input.value = '';
  });
  return input;
}

function createMenus() {
  menus.forEach(({ div }) => div.remove());
  menus.length = 0;

  const { label, query, side, offsetY, engine } = getSearchConfigs();

  label.forEach((text, i) => {
    const div = doc.createElement('div');
    div.className = 'search-menu';
    div.appendChild(createSearchControl(text, query[i], engine[i]));
    doc.body.appendChild(div);

    menus.push({ div, side: side[i], offsetY: offsetY[i] });
  });
}

function showMenus(selection) {
  const { text, range, direction } = selection;
  currentSearchText = text;
  const rect = range.getBoundingClientRect();

  const fontSize = parseFloat(getComputedStyle(novelDisplay).fontSize) || 20;
  const offset = fontSize + 10;
  const textRect = novelDisplay.getBoundingClientRect();
  const centerX = textRect.left + textRect.width / 2;

  menus.forEach(({ div }) => {
    div.style.display = 'block';
  });

  // 読み取りをまとめて先に行い、書き込みと交互にならないようにする（レイアウトの再計算を避ける）
  const sizes = menus.map(({ div }) => ({ width: div.offsetWidth, height: div.offsetHeight }));

  menus.forEach(({ div, side, offsetY }, i) => {
    const { width, height } = sizes[i];

    if (side === 'right') {
      div.style.left = (centerX + offset + win.scrollX) + 'px';
    } else {
      div.style.left = (centerX - offset - width + win.scrollX) + 'px';
    }

    const top =
      text.length === 1 || direction === 'forward'
        ? rect.bottom - height - (text.length === 1 ? 40 : 80)
        : rect.top;

    div.style.top = (top + offsetY + win.scrollY) + 'px';
  });
}

function hideMenus() {
  menus.forEach(({ div }) => {
    div.style.display = 'none';
  });
}

doc.addEventListener('mouseup', () => {
  if (!pendingSelection) return;
  const selection = pendingSelection;
  pendingSelection = null;
  showMenus(selection);
});

doc.addEventListener('mousedown', (e) => {
  if (!menus.some(({ div }) => div.contains(e.target))) {
    hideMenus();
  }
});

// ==============================
// Style Panel（JSONで各値を保存/反映）
// ==============================

const STYLE_COUNT = 99;
const STYLES_PER_PAGE = 8;
const MAX_STYLE_PAGE = Math.ceil(STYLE_COUNT / STYLES_PER_PAGE);

const STORAGE_KEY = 'nvl-vwr-bkmrklt:savedStyles';
const TRASH_KEY = 'nvl-vwr-bkmrklt:trashedStyles';
const INIT_TARGET_KEY = 'nvl-vwr-bkmrklt:initStyleName'; // 初期適用の対象（"Style3" など / "Random"）。保存キー名は互換のため据え置き
const RANDOM_KEY = 'Random'; // Random Apply を表す特別なキー（INITの保存値・MOVEの選択キー）

const styleRows = doc.getElementById('styleRows');
const moveBtn = doc.getElementById('moveBtn');
const initBtn = doc.getElementById('initBtn');
const delBtn = doc.getElementById('delBtn');
const prevPageBtn = doc.getElementById('prevPageBtn');
const nextPageBtn = doc.getElementById('nextPageBtn');
const saveJsonInput = doc.getElementById('saveJsonInput');
const saveJsonBtn = doc.getElementById('saveJsonBtn');
const applyJsonInput = doc.getElementById('applyJsonInput');
const applyJsonBtn = doc.getElementById('applyJsonBtn');
const viewAllJsonBtn = doc.getElementById('viewAllJsonBtn');

const styleRowTpl = doc.getElementById('styleRowTemplate');
const lastPageBtnsTpl = doc.getElementById('lastPageBtnsTemplate');

// --- 保存データ ---

// -- 保存済みStyle --

// storage から Style形式のマップ（{ Style1: {...}, ... }）を読む。不正な内容は捨てる
function readStyleMap(storage, key) {
  try {
    const parsed = JSON.parse(storage.getItem(key));
    if (!isPlainObject(parsed)) return {};
    return Object.fromEntries(
      Object.entries(parsed).filter(([k, v]) => STYLE_KEY_RE.test(k) && isPlainObject(v))
    );
  } catch {
    return {};
  }
}

// TODO(旧形式移行): searchConfigs が旧形式（配列）のStyleを新形式に変換して保存し直す。移行期間が終わったら削除する
const loadedStyles = readStyleMap(win.localStorage, STORAGE_KEY);
const needsMigration = hasLegacySearchConfigs(loadedStyles);
const savedStyles = needsMigration ? migrateLegacySearchConfigs(loadedStyles) : loadedStyles;

function persistSavedStyles() {
  tryStorage('Styleの保存', () =>
    win.localStorage.setItem(STORAGE_KEY, JSON.stringify(savedStyles))
  );
}

if (needsMigration) persistSavedStyles(); // TODO(旧形式移行)

function getSortedStyles() {
  return sortByStyleNumber(savedStyles);
}

function swapStyles(a, b) {
  const temp = savedStyles[a];

  if (savedStyles[b] === undefined) delete savedStyles[a];
  else savedStyles[a] = savedStyles[b];

  if (temp === undefined) delete savedStyles[b];
  else savedStyles[b] = temp;

  persistSavedStyles();
}

let lastRandomKey = null;

// 保存済みStyleからランダムに1つ選ぶ（直前と同じものは避ける）。保存がなければ null
function pickRandomStyleName() {
  const keys = Object.keys(savedStyles);
  if (keys.length === 0) return null;
  const candidates = keys.length > 1 ? keys.filter((k) => k !== lastRandomKey) : keys;
  lastRandomKey = candidates[Math.floor(Math.random() * candidates.length)];
  return lastRandomKey;
}

// -- ゴミ箱 --

// 削除したStyleの一時保管（sessionStorage。同じキーは新しい方で上書き）
function loadTrash() {
  return readStyleMap(win.sessionStorage, TRASH_KEY);
}

function saveTrash(trash) {
  tryStorage('ゴミ箱の保存', () =>
    win.sessionStorage.setItem(TRASH_KEY, JSON.stringify(trash))
  );
}

function moveToTrash(name, data) {
  saveTrash({ ...loadTrash(), [name]: data });
}

function removeFromTrash(keys) {
  const trash = loadTrash();
  keys.forEach((k) => delete trash[k]);
  saveTrash(trash);
}

// -- INIT の対象 --

// 初期適用の対象（Style名 または RANDOM_KEY）。Style本体ではなく名前（参照）だけを保存する
function loadInitTarget() {
  try {
    const target = win.localStorage.getItem(INIT_TARGET_KEY);
    return target === RANDOM_KEY || STYLE_KEY_RE.test(target) ? target : null;
  } catch {
    return null;
  }
}

// target が null なら削除
function persistInitTarget(target) {
  tryStorage('INIT対象の保存', () =>
    target
      ? win.localStorage.setItem(INIT_TARGET_KEY, target)
      : win.localStorage.removeItem(INIT_TARGET_KEY)
  );
}

// --- JSON の検証と変換 ---

// 検証ロジックは pure.js（validateAndParseJSON）。ここでは有効なキーだけを定義する
const VALID_KEYS = {
  root: new Set([
    'backgroundColor',
    'color',
    'themeColor',
    'fontSize',
    'fontWeight',
    'letterSpacing',
    'textShadow',
    'fontFamily',
    'scrollSettings',
    'searchConfigs',
  ]),
  scrollSettings: new Set(Object.values(SCROLL_FIELD_MAP).map((v) => v.key)),
  searchConfigs: new Set(SEARCH_CONFIG_KEYS),
};

// 戻り値: { data: Style形式オブジェクト } または { error }
function parseInputToStyleMap(jsonText) {
  const result = validateAndParseJSON(jsonText, VALID_KEYS);
  if (result.error) return result;

  const styleMap = toStyleMap(result.data, Object.keys(savedStyles));
  // TODO(旧形式移行): 旧形式（配列）の searchConfigs を受け付けて変換する。移行期間が終わったら削除し、data: styleMap にする
  return { data: migrateLegacySearchConfigs(styleMap) };
}

// --- 見た目の収集と適用 ---

// 現在の見た目・設定を保存用オブジェクトにまとめる
function collectCurrentStyle() {
  const { fontFamily: rawFontFamily } = doc.body.style;
  const { fontSize, fontWeight, letterSpacing, textShadow } = novelDisplay.style;

  // Google Fonts のリクエスト（applyFont）で使用できる形にする
  const fontFamily = rawFontFamily.replace(/['"]/g, '').split(',')[0].trim();

  const scrollSettings = Object.fromEntries(
    Object.entries(SCROLL_FIELD_MAP).map(([id, { prop, key, parser }]) => {
      const el = doc.getElementById(id);
      if (!el) return [key, null];
      return [key, parser ? parser(el[prop]) : el[prop]];
    })
  );

  return {
    backgroundColor: colorState.currentBg,
    color: colorState.currentFg,
    themeColor: isThemeColorEnabled,
    fontSize,
    fontWeight,
    letterSpacing,
    textShadow: parseTextShadowBlur(textShadow),
    fontFamily,
    scrollSettings,
    searchConfigs: serializeSearchConfigs(getSearchConfigs()),
  };
}

function applyStyleData(data) {
  if (data.color) colorState.currentFg = colorState.savedFg = data.color;
  if (data.backgroundColor) colorState.currentBg = colorState.savedBg = data.backgroundColor;
  isThemeColorEnabled = data.themeColor === true;

  refreshColorUI();

  if (data.fontSize) novelDisplay.style.fontSize = data.fontSize;
  if (data.fontWeight) novelDisplay.style.fontWeight = data.fontWeight;
  if (data.letterSpacing) novelDisplay.style.letterSpacing = data.letterSpacing;
  if (data.textShadow != null) {
    novelDisplay.style.textShadow = formatTextShadow(data.textShadow);
  }
  updateFontControls();

  if (data.fontFamily) applyFont(data.fontFamily);

  if (data.scrollSettings) applyScrollSettings(data.scrollSettings);

  setSearchConfigs(data.searchConfigs);

  refreshBodyHeightLater();
}

// スタイルを適用してパネルを閉じる
function applyStyleAndClose(data) {
  applyStyleData(data);
  setOpen(stylePanel, false);
}

function applyStyleByName(name) {
  const data = savedStyles[name];
  if (!confirm(`☆ ${name} を反映します！`)) return false;
  applyStyleAndClose(data);
  return true;
}

// --- 保存確認オーバーレイ ---

const saveConfirmOverlay = doc.getElementById('saveConfirmOverlay');
const saveName = doc.getElementById('saveName');
const prettyCheckbox = doc.getElementById('prettyCheckbox');
const prettyLabel = doc.getElementById('prettyLabel');
const jsonEditBtn = doc.getElementById('jsonEditBtn');
const jsonCopyBtn = doc.getElementById('jsonCopyBtn');
const jsonPreview = doc.getElementById('jsonPreview');
const cancelBtn = doc.getElementById('cancelBtn');
const saveBtn = doc.getElementById('saveBtn');

const saveOverlay = createOverlay(saveConfirmOverlay, {
  onClose: () => {
    isScrollHandlerPaused = false;
  },
});

function showSaveConfirmOverlay(name, initialData, onSave) {
  if (saveOverlay.isOpen()) return;
  isScrollHandlerPaused = true;
  resetScrollSliders();

  saveName.textContent = name;
  prettyCheckbox.checked = false;

  let currentData = initialData;
  let isEditing = false;

  function updatePreviewText() {
    const pretty = prettyCheckbox.checked;
    jsonPreview.value = pretty ? JSON.stringify(currentData, null, 2) : JSON.stringify(currentData);
    jsonPreview.classList.toggle('pretty', pretty);
    jsonPreview.classList.toggle('compact', !pretty);
  }

  function setEditingMode(editing) {
    if (isEditing && !editing) {
      const { data, error } = validateAndParseJSON(jsonPreview.value, VALID_KEYS);
      if (error) {
        alert(error);
        return;
      }
      if (Object.keys(data).some((k) => STYLE_KEY_RE.test(k))) {
        alert('Styleキーは削除してください');
        return;
      }
      currentData = data;
      updatePreviewText();
    }

    isEditing = editing;
    jsonPreview.readOnly = !editing;
    jsonPreview.classList.toggle('editing', editing);

    [prettyCheckbox, prettyLabel, jsonCopyBtn, saveBtn].forEach((el) => {
      el.disabled = editing;
      el.classList.toggle('disabled-control', editing);
    });

    jsonEditBtn.textContent = editing ? '編集中...' : '編集';
  }

  setEditingMode(false); // 前回の編集状態をリセット
  updatePreviewText();

  saveOverlay.open();

  saveOverlay.on(jsonEditBtn, 'click', () => setEditingMode(!isEditing));
  saveOverlay.on(prettyCheckbox, 'change', updatePreviewText);
  saveOverlay.on(jsonCopyBtn, 'click', () => {
    copyToClipboard(jsonCopyBtn, jsonPreview.value, { default: 'コピー', success: 'コピー完了!' });
  });
  saveOverlay.on(cancelBtn, 'click', saveOverlay.cancel);
  saveOverlay.on(saveBtn, 'click', () => {
    const data = currentData;
    saveOverlay.close();
    onSave(data);
  });
  saveOverlay.on(doc, 'keydown', (e) => {
    if (e.key === 'Enter') saveBtn.click();
  });
}

// --- Style一覧UI（ページネーション / MOVE / INIT） ---

// -- 状態（MOVE / INIT） --

let currentStylePage = 1;

// MOVEモード。selectedKey は選択中の Style名 / RANDOM_KEY
const moveState = { active: false, selectedKey: null };

// INIT。target は初期適用の対象（Style名 / RANDOM_KEY / 未設定は null）。
// armed は INIT を選択なしで押した待機中で、続けて次の操作ができる:
//   ・現在の対象と同じ APPLY / Random Apply → 解除
//   ・別の APPLY / Random Apply → その対象で上書き
//   ・DEL → 解除
const initState = { target: loadInitTarget(), armed: false };

function updateInitBtn() {
  initBtn.textContent = initState.target === RANDOM_KEY ? 'RAND' : (initState.target ?? 'INIT');
  initBtn.classList.toggle('is-armed', initState.armed);
}

function setInitArmed(armed) {
  initState.armed = armed;
  updateInitBtn();
}

// 初期適用の対象を設定（null で解除）し、待機を終える
function setInitTarget(key) {
  initState.target = key;
  initState.armed = false;
  persistInitTarget(key);
  updateInitBtn();
}

// 待機中にボタンが押されたときの確定処理: 現在の対象と同じなら解除、別なら上書き
function commitArmedInit(key) {
  setInitTarget(key === initState.target ? null : key);
}

// -- 描画 --

// 選択・色反映の対象ボタン（Styleの APPLY、または Random Apply）
function findSelectableBtn(key) {
  return key === RANDOM_KEY
    ? styleRows.querySelector('.random-apply-btn')
    : styleRows.querySelector(`.apply-btn[data-name="${key}"]`);
}

// APPLYボタンの状態（色・ラベル・disabled）を保存状況に合わせる。
// 未SAVEはラベルなし。通常モードでは押せないが、MOVEモードでは空きスロットへの移動先として押せる
// btn を直接受け取るので、まだ DOM に入っていない行にも使える
function refreshApplyBtn(btn, name) {
  const data = savedStyles[name];
  btn.disabled = !data && !moveState.active;
  btn.textContent = data ? 'APPLY' : '';
  btn.style.color = data?.color || '';
  btn.style.backgroundColor = data?.backgroundColor || '';
}

// 画面上にある name の APPLY ボタン（現在のページ外なら何もしない）を更新する
function updateApplyBtnState(name) {
  const btn = styleRows.querySelector(`.apply-btn[data-name="${name}"]`);
  if (btn) refreshApplyBtn(btn, name);
}

function createStyleRow(n) {
  const row = styleRowTpl.content.firstElementChild.cloneNode(true);
  row.querySelector('.style-index').textContent = `${n}.`;
  row.querySelectorAll('button').forEach((btn) => {
    btn.dataset.name = styleKey(n);
  });
  refreshApplyBtn(row.querySelector('.apply-btn'), styleKey(n));
  return row;
}

// 最終ページのみ表示するボタン
function createLastPageButtons() {
  const fragment = lastPageBtnsTpl.content.cloneNode(true);
  fragment.querySelectorAll('button').forEach((btn) => {
    btn.dataset.label = btn.textContent;
  });
  return fragment;
}

function renderStylePage(page) {
  currentStylePage = page;
  const start = (page - 1) * STYLES_PER_PAGE + 1;
  const end = Math.min(start + STYLES_PER_PAGE - 1, STYLE_COUNT);

  const fragment = doc.createDocumentFragment();
  for (let n = start; n <= end; n++) fragment.append(createStyleRow(n));
  if (page === MAX_STYLE_PAGE) fragment.append(createLastPageButtons());
  styleRows.replaceChildren(fragment);

  if (moveState.selectedKey) findSelectableBtn(moveState.selectedKey)?.classList.add('is-selected');
}

// -- 選択・DEL --

// 選択を解除し、MOVEボタンの色も元に戻す
function clearSelection() {
  moveState.selectedKey = null;
  styleRows.querySelectorAll('.is-selected').forEach((btn) => {
    btn.classList.remove('is-selected');
  });
  moveBtn.style.color = '';
  moveBtn.style.backgroundColor = '';
  moveBtn.classList.remove('has-selection');
}

// 既存の選択を解除してから name を選択する
function selectStyle(name) {
  clearSelection();
  moveState.selectedKey = name;
  const btn = findSelectableBtn(name);
  btn?.classList.add('is-selected');
  moveBtn.style.color = btn?.style.color ?? '';
  moveBtn.style.backgroundColor = btn?.style.backgroundColor ?? '';
  moveBtn.classList.add('has-selection');
}

// DEL: 選択中のStyleを削除（ゴミ箱へ移動）
function deleteSelectedStyle() {
  const name = moveState.selectedKey;
  if (!name || !savedStyles[name]) return;

  moveToTrash(name, savedStyles[name]);
  delete savedStyles[name];
  persistSavedStyles();

  updateApplyBtnState(name);
  clearSelection();
}

// -- ボタンの操作 --

function handleApplyClick(name) {
  if (!moveState.active) {
    applyStyleByName(name);
    return;
  }

  // 移動モード: INIT待機中 → 初期Styleなら解除 / 別のStyleなら上書き
  if (initState.armed) {
    commitArmedInit(name);
    return;
  }

  // 移動モード: 未選択、または Random Apply を選択中 → このStyleを選択（Randomとは入れ替えない）
  if (!moveState.selectedKey || moveState.selectedKey === RANDOM_KEY) {
    selectStyle(name);
    return;
  }

  // 同じものを再クリック → 解除 / 別のものクリック → 入れ替え
  if (moveState.selectedKey !== name) {
    swapStyles(moveState.selectedKey, name);
    updateApplyBtnState(moveState.selectedKey);
    updateApplyBtnState(name);
  }
  clearSelection();
}

function applyRandomStyle(btn) {
  const name = pickRandomStyleName();
  if (!name) {
    flashText(btn, 'No styles saved yet', btn.dataset.label);
    return;
  }
  applyStyleByName(name);
}

// Random Apply ボタン。移動モードでは APPLY と同様に「選択 / INIT解除」の対象になる
function handleRandomClick(btn) {
  if (!moveState.active) {
    applyRandomStyle(btn);
    return;
  }

  // 移動モード: INIT待機中 → Randomが初期設定なら解除 / そうでなければ Random で上書き
  if (initState.armed) {
    commitArmedInit(RANDOM_KEY);
    return;
  }

  // 移動モード: 選択済みなら解除 / 他を選択中なら Random に切り替え / 未選択なら選択
  if (moveState.selectedKey === RANDOM_KEY) {
    clearSelection();
    return;
  }
  selectStyle(RANDOM_KEY);
}

function copyAllStyles(btn) {
  if (Object.keys(savedStyles).length === 0) {
    flashText(btn, '保存スタイルがありません', btn.dataset.label);
    return;
  }
  const json = JSON.stringify(extractBase(getSortedStyles()), null, 2);
  copyToClipboard(btn, json, { default: btn.dataset.label, success: 'コピーしました!' });
}

function saveStyle(name) {
  showSaveConfirmOverlay(name, collectCurrentStyle(), (data) => {
    savedStyles[name] = data;
    persistSavedStyles();
    alert('☆ 保存しました!');
    updateApplyBtnState(name);
  });
}

// -- イベント登録 --

styleRows.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-action]');
  if (!btn) return;
  const { action, name } = btn.dataset;
  if (action === 'save') saveStyle(name);
  else if (action === 'apply') handleApplyClick(name);
  else if (action === 'random') handleRandomClick(btn);
  else if (action === 'copy-all') copyAllStyles(btn);
});

prevPageBtn.addEventListener('click', () => {
  renderStylePage(currentStylePage > 1 ? currentStylePage - 1 : MAX_STYLE_PAGE);
});
nextPageBtn.addEventListener('click', () => {
  renderStylePage(currentStylePage < MAX_STYLE_PAGE ? currentStylePage + 1 : 1);
});

delBtn.disabled = true; // MOVEモード中のみ有効
delBtn.addEventListener('click', () => {
  if (initState.armed) setInitTarget(null);
  else deleteSelectedStyle();
});

// INIT: 選択中のStyle（または Random Apply）を、次回以降の初期適用として記憶する。
// 何も選択せずに押すと、設定中なら待機状態（もう一度押すと取り消し）
initBtn.disabled = true; // MOVEモード中のみ有効
updateInitBtn();
initBtn.addEventListener('click', () => {
  const target = moveState.selectedKey;

  if (!target) {
    if (initState.target) setInitArmed(!initState.armed);
    return;
  }

  setInitTarget(target);
  clearSelection();
});

moveBtn.addEventListener('click', () => {
  moveState.active = !moveState.active;
  clearSelection();
  moveBtn.classList.toggle('is-active', moveState.active);
  delBtn.disabled = !moveState.active;
  initBtn.disabled = !moveState.active;
  setInitArmed(false);
  styleRows.classList.toggle('move-mode', moveState.active);
  styleRows.querySelectorAll('.apply-btn').forEach((btn) => refreshApplyBtn(btn, btn.dataset.name));
});

// 初期ページを描画（Style1〜8）
renderStylePage(1);

// --- JSON入力欄（SAVE / APPLY） ---

// 既存キーの上書きを確認して保存する。キャンセル時は false
function saveStyleMap(styleMap) {
  const keys = Object.keys(styleMap);

  const existingKeys = keys.filter((k) => k in savedStyles);
  if (existingKeys.length > 0) {
    if (!confirm(`${formatKeyRanges(existingKeys)} はすでに存在します。\n上書きしますか?`)) return false;
  }

  Object.assign(savedStyles, styleMap);
  persistSavedStyles();

  alert(`☆ ${formatKeyRanges(keys)} に保存しました!`);
  keys.forEach(updateApplyBtnState);
  return true;
}

// ゴミ箱から復元。保存された場合のみ true
function restoreFromTrash(keyword) {
  const trash = loadTrash();
  if (Object.keys(trash).length === 0) {
    alert('ゴミ箱は空です');
    return false;
  }

  const keys = sortKeysByStyleNumber(keyword === 'all' ? Object.keys(trash) : keyword);
  const missing = keys.filter((k) => !(k in trash));
  if (missing.length > 0) {
    alert(`ゴミ箱に ${formatKeyRanges(missing)} はありません`);
    return false;
  }

  const restored = saveStyleMap(Object.fromEntries(keys.map((k) => [k, trash[k]])));
  if (restored) removeFromTrash(keys);
  return restored;
}

// 入力欄が空の間はボタンを押せないようにする
function bindInputToBtn(input, btn) {
  function sync() {
    btn.disabled = input.value.trim() === '';
  }
  input.addEventListener('input', sync);
  sync();
}

bindInputToBtn(saveJsonInput, saveJsonBtn);
bindInputToBtn(applyJsonInput, applyJsonBtn);

// 値を空にして、ボタンの状態も input イベント経由で更新させる
function clearInput(input) {
  input.value = '';
  input.dispatchEvent(new win.Event('input'));
}

function handleSaveJsonClick() {
  const text = saveJsonInput.value.trim();

  const restoreKeyword = parseRestoreKeyword(text);
  if (restoreKeyword) {
    if (restoreFromTrash(restoreKeyword)) clearInput(saveJsonInput);
    return;
  }

  const result = parseInputToStyleMap(expandBaseInText(text));
  if (result.error) {
    alert(result.error);
    return;
  }

  if (saveStyleMap(result.data)) clearInput(saveJsonInput);
}

saveJsonBtn.addEventListener('click', handleSaveJsonClick);

function handleApplyJsonClick() {
  const text = applyJsonInput.value.trim();

  // Style番号のみ（"3"）→ 保存済みStyleを適用。ボタン表示のない99超も可
  const styleKeys = parseRestoreKeyword(text);
  if (styleKeys) {
    if (styleKeys === 'all' || styleKeys.length > 1) {
      alert('適用するStyleの番号は1つだけ入力してください');
      return;
    }
    const [name] = styleKeys;
    if (!savedStyles[name]) {
      alert(`${name} は保存されていません`);
      return;
    }
    if (applyStyleByName(name)) clearInput(applyJsonInput);
    return;
  }

  const result = parseInputToStyleMap(text);
  if (result.error) {
    alert(result.error);
    return;
  }

  const styleMapValues = Object.values(result.data);

  // 複数Styleキーは適用不可
  if (styleMapValues.length > 1) {
    alert('個別のJSONを入力してください');
    return;
  }

  if (!confirm('☆ JSONデータを反映します!')) return;

  applyStyleAndClose(styleMapValues[0]);
  clearInput(applyJsonInput);
}

applyJsonBtn.addEventListener('click', handleApplyJsonClick);

// --- 保存済みJSONの一覧ウィンドウ ---

function openAllJsonWindow() {
  const jsonUrl = URL.createObjectURL(new Blob([jsonWindowTpl], { type: 'text/html' }));
  const jsonWin = win.open(jsonUrl);

  jsonWin.addEventListener('load', () => {
    URL.revokeObjectURL(jsonUrl);

    const jsonDoc = jsonWin.document;
    const jsonStyleEl = jsonDoc.createElement('style');
    jsonStyleEl.textContent = jsonWinStyles;
    jsonDoc.head.appendChild(jsonStyleEl);

    const jsonDisplay = jsonDoc.getElementById('jsonDisplay');
    const prettyPrintCheckbox = jsonDoc.getElementById('prettyPrintCheckbox');
    const prettyPrintLabel = jsonDoc.getElementById('prettyPrintLabel');
    const jsonWinCopyBtn = jsonDoc.getElementById('jsonWinCopyBtn');
    const compressJsonBtn = jsonDoc.getElementById('compressJsonBtn');
    const allJsonEditBtn = jsonDoc.getElementById('allJsonEditBtn');
    const trashDisplay = jsonDoc.getElementById('trashDisplay');

    // 削除済みStyleの一時保管（開いた時点の内容。_base にまとめ、整形表示は固定）
    const trash = loadTrash();
    const trashJson = {
      description:
        'ここはMOVE→DEL操作で削除したStyleが置かれるゴミ箱です（sessionStorage）。復元するにはSAVE入力欄にStyleの番号のみを半角で、複数の場合はカンマ区切りまたは連番（例: 1~8 / 1-8）で、すべて復元は all と入力し、SAVEを押してください。以下に復元可能なStyleを表示しています。',
      restorableStyles: formatStyleNumbers(Object.keys(trash)) || 'なし',
      ...extractBase(sortByStyleNumber(trash)),
    };

    // 表示の元データ。編集後はユーザーが書いた形（_base の有無）のまま保持する
    let currentJson = extractBase(getSortedStyles());
    let isEditing = false;

    function stringifyJson(value) {
      return prettyPrintCheckbox.checked ? JSON.stringify(value, null, 2) : JSON.stringify(value);
    }

    function updateJsonDisplay() {
      if (isEditing) return;
      jsonDisplay.value = stringifyJson(currentJson);
    }

    function updateCompressBtn() {
      compressJsonBtn.textContent = '_base' in currentJson ? '展開する' : '短縮する';
    }

    function setEditingUI(editing) {
      isEditing = editing;
      allJsonEditBtn.textContent = editing ? '編集中…' : '編集';
      jsonDisplay.readOnly = !editing;
      jsonDisplay.classList.toggle('editing', editing);
      [prettyPrintCheckbox, jsonWinCopyBtn, compressJsonBtn].forEach((el) => {
        el.disabled = editing;
        el.classList.toggle('disabled', editing);
      });
      prettyPrintLabel.classList.toggle('disabled', editing);
    }

    prettyPrintCheckbox.addEventListener('change', updateJsonDisplay);

    compressJsonBtn.addEventListener('click', () => {
      if (Object.keys(currentJson).length === 0) {
        jsonWin.alert('保存スタイルがありません');
        return;
      }
      if (compressJsonBtn.textContent === '展開する') {
        if (!jsonWin.confirm('"_base"を各スタイルに展開しますか?')) return;
        currentJson = expandBase(currentJson);
      } else {
        if (!jsonWin.confirm('各スタイルの共通した値を"_base"にまとめますか?')) return;
        currentJson = extractBase(currentJson);
      }
      updateJsonDisplay();
      updateCompressBtn();
    });

    jsonWinCopyBtn.addEventListener('click', async () => {
      if (Object.keys(currentJson).length === 0) {
        jsonWin.alert('保存スタイルがありません');
        return;
      }
      try {
        await jsonWin.navigator.clipboard.writeText(jsonDisplay.value);
        jsonWin.alert('コピーしました!');
      } catch (err) {
        jsonWin.alert(`コピーに失敗しました: ${err}`);
      }
    });

    allJsonEditBtn.addEventListener('click', () => {
      if (!isEditing) {
        setEditingUI(true);
        return;
      }

      // 検証は _base を展開した形で行う
      const text = jsonDisplay.value;
      const { error } = validateAndParseJSON(expandBaseInText(text), VALID_KEYS);
      if (error) {
        jsonWin.alert(error);
        return; // 編集モードのまま
      }

      // 展開済みデータではなく、編集した内容そのものを保持する（プリティプリント切替で _base が展開されないように）
      currentJson = JSON.parse(normalizeJSONString(text));
      setEditingUI(false);

      const compressedLength = JSON.stringify(extractBase(currentJson)).length;
      compressJsonBtn.textContent =
        compressedLength < JSON.stringify(currentJson).length ? '短縮する' : '展開する';
    });

    trashDisplay.value = JSON.stringify(trashJson, null, 2);
    updateCompressBtn();
    updateJsonDisplay();
  });
}

viewAllJsonBtn.addEventListener('click', openAllJsonWindow);

// ==============================
// 本文の保存・復元（再読み込み対策）
// ==============================

// blob 版は URL が破棄されるため再読み込みできず、opener 側オリジンの sessionStorage を汚すため対象外
const isNovelPersistEnabled = location.protocol !== 'blob:';

const NOVEL_DATA_KEY = 'nvl-vwr-bkmrklt:novelData';
const NOVEL_POSITION_KEY = 'nvl-vwr-bkmrklt:novelPosition';

// 復元時にブラウザ標準のスクロール復元と競合しないようにする
if (isNovelPersistEnabled) history.scrollRestoration = 'manual';

function isQuotaExceeded(err) {
  return err instanceof DOMException &&
    (err.name === 'QuotaExceededError' || err.name === 'NS_ERROR_DOM_QUOTA_REACHED');
}

function saveNovelData(data) {
  if (!isNovelPersistEnabled) return;
  tryStorage('本文の保存', () => {
    try {
      win.sessionStorage.setItem(NOVEL_DATA_KEY, JSON.stringify(data));
    } catch (err) {
      if (!isQuotaExceeded(err)) throw err; // 容量不足以外は tryStorage に任せる
      alert('容量不足によりsessionStorageの保存に失敗しました');
    }
  });
}

// 表示位置（ページとスクロール位置）。本文より頻繁に書くため別キーにする
function saveNovelPosition() {
  if (!isNovelPersistEnabled || !novelData) return;
  const maxScroll = scroller.scrollHeight - scroller.clientHeight;
  tryStorage('表示位置の保存', () =>
    win.sessionStorage.setItem(NOVEL_POSITION_KEY, JSON.stringify({
      pageIndex: currentIndex,
      scrollRatio: maxScroll > 0 ? scroller.scrollTop / maxScroll : 0,
    }))
  );
}

win.addEventListener('pagehide', saveNovelPosition);
doc.addEventListener('visibilitychange', () => {
  if (doc.visibilityState === 'hidden') saveNovelPosition();
});

// 保存済みの本文があれば復元して true を返す
function restoreNovel() {
  if (!isNovelPersistEnabled) return false;

  try {
    const rawData = win.sessionStorage.getItem(NOVEL_DATA_KEY);
    if (!rawData) return false;

    const data = JSON.parse(rawData);
    if (!isPlainObject(data) || typeof data.novelHtml !== 'string' || !Array.isArray(data.pageRanges)) {
      return false;
    }

    const position = JSON.parse(win.sessionStorage.getItem(NOVEL_POSITION_KEY) ?? 'null');
    const savedPageIndex = position?.pageIndex;
    const savedScrollRatio = position?.scrollRatio;

    const pageIndex = Number.isInteger(savedPageIndex) &&
      savedPageIndex >= 0 && savedPageIndex < data.pageRanges.length ? savedPageIndex : 0;
    const scrollRatio = Number.isFinite(savedScrollRatio)
      ? Math.min(Math.max(savedScrollRatio, 0), 1) : 0;

    loadNovel(data, { pageIndex, scrollRatio });
    return true;
  } catch (err) {
    console.warn('Storage: 本文の復元に失敗:', err);
    return false;
  }
}

// ==============================
// 起動
// ==============================

// 初期スタイルの対象（INITで記憶したStyle / Random）。未設定・未保存なら null
function resolveInitStyleData() {
  if (initState.target === RANDOM_KEY) {
    const name = pickRandomStyleName();
    return name ? savedStyles[name] : null;
  }
  return initState.target ? savedStyles[initState.target] : null;
}

function applyInitialStyle() {
  const initStyleData = resolveInitStyleData();
  if (!initStyleData?.fontFamily) applyFont(DEFAULT_FONT);
  if (initStyleData) applyStyleData(initStyleData); // 検索メニューもここで作られる
  else setSearchConfigs(); // 初期スタイルがなければ、デフォルトの検索メニューを作る
}

// 初期スタイル適用（未設定・未保存・fontFamilyなしならデフォルトフォント）。
// Google Fonts の <link> は load イベントを遅らせ、opener 側の postMessage も遅れるため、load 後に行う
win.addEventListener('load', applyInitialStyle, { once: true });

win.addEventListener('message', (event) => {
  const msg = event.data;
  if (!msg || msg.type !== 'NOVEL_DATA') return;

  const { notices = [], ...data } = msg.payload;

  if (notices.length > 0) {
    alert(notices.join('\n'));
  }

  loadNovel(data);
  afterNextPaint(() => saveNovelData(data)); // 容量不足のアラートで初回表示を止めないよう、描画後に保存する
});

// 再読み込み時は保存済みの本文を復元する（opener はもうデータを送らないので NOVEL_READY も送らない）。
// 保存済みがなければ opener に準備完了を通知する（Pages 版では opener から load を監視できないため）。
// applyInitialStyle の load リスナーより後に登録することで、初期スタイル適用後に本文が入る
win.addEventListener('load', () => {
  if (restoreNovel()) return;
  win.opener?.postMessage({ type: 'NOVEL_READY' }, '*');
}, { once: true });
