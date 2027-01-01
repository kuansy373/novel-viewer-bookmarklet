import {
  STYLE_KEY_RE,
  styleKey,
  chunkHTMLSafe,
  extractTailText,
  hslToHex,
  getContrast,
  isPlainObject,
  parseTextShadowBlur,
  formatTextShadow,
  sortByStyleNumber,
  sortStyleKeys,
  sortKeysByStyleNumber,
  formatKeyRanges,
  formatStyleNumbers,
  parseRestoreKeyword,
  toStyleMap,
  expandBase,
  extractBase,
  expandBaseInText,
  fillMissingKeys,
  normalizeJSONString,
  validateAndParseJSON,
  parseSearchConfigs,
  serializeSearchConfigs,
  SEARCH_CONFIG_KEYS,
  getDefaultSearchConfigs,
  computeMenuPosition,
  BOOKMARK_LABEL,
} from './pure.js';
import {
  afterNextPaint,
  createOverlay,
  bindNumberInput,
  adjustInputWidth,
  copyToClipboard,
  flashBtnText,
  tryStorageAccess,
  trySaveToStorage,
  getRandomHSL,
  getSelectionDirection,
  makeDraggable,
} from './helpers.js';
import Pickr from './pickr.js';
import { NOVEL_DATA_KEY, NOVEL_POSITION_KEY, addBookmark } from './bookmark-store.js';
import { dragIcon, jsonWindow as jsonWindowTpl } from '../build/templates.json';
import jsonWinStyles from '../build/json-window.min.css';

// ==============================
// DOM要素
// ==============================

const novelDisplay = document.getElementById('novelDisplay');

const scrollPanel = document.getElementById('scrollPanel');
const scrollOpenBtn = document.getElementById('scrollOpenBtn');
const scrollCloseBtn = document.getElementById('scrollCloseBtn');

const fontPanel = document.getElementById('fontPanel');
const fontOpenBtn = document.getElementById('fontOpenBtn');
const fontCloseBtn = document.getElementById('fontCloseBtn');

const colorPanel = document.getElementById('colorPanel');
const colorOpenBtn = document.getElementById('colorOpenBtn');
const colorCloseBtn = document.getElementById('colorCloseBtn');

const stylePanel = document.getElementById('stylePanel');
const styleOpenBtn = document.getElementById('styleOpenBtn');
const styleCloseBtn = document.getElementById('styleCloseBtn');

const scrollSliderRight = document.getElementById('scrollSliderRight');
const scrollSliderLeft = document.getElementById('scrollSliderLeft');
const scrollSliders = [scrollSliderRight, scrollSliderLeft];

// ==============================
// スクロール（自動スクロール・高さキャッシュ）
// ==============================

// --- 高さキャッシュ ---

let cachedViewportHeight = 0;
function updateViewportHeightCache() {
  cachedViewportHeight = window.visualViewport?.height ?? window.innerHeight;
}

let cachedBodyHeight = 0;
function updateBodyHeightCache() {
  cachedBodyHeight = document.body.offsetHeight;
}

const EDGE_TOLERANCE_PX = 5;

function isAtBottom(scrollTop = window.scrollY) {
  return scrollTop + cachedViewportHeight >= cachedBodyHeight - EDGE_TOLERANCE_PX;
}

function updateSliderThumbPosition() {
  const h = cachedViewportHeight;
  document.documentElement.style.setProperty('--slider-height', `${h}px`);
  document.documentElement.style.setProperty('--slider-thumb-top', `${h * 0.9}px`);
}

// --- 自動スクロール ---

const scroller = document.scrollingElement || document.documentElement;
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
function syncPreciseScroll(scrollTop) {
  if (rafId !== null && Math.abs(scrollTop - preciseScroll) > 2) {
    preciseScroll = scrollTop;
  }
}

// --- スクロール位置の割合（0 = 先頭、1 = 末尾） ---

function getMaxScroll() {
  return scroller.scrollHeight - scroller.clientHeight;
}

function getScrollRatio() {
  const max = getMaxScroll();
  return max > 0 ? scroller.scrollTop / max : 0;
}

function setScrollRatio(ratio) {
  scroller.scrollTop = ratio * getMaxScroll();
}

// --- スライダー（無効化・リセット・入力） ---

// 最下部でスクロールスライダーリセットし、操作無効化
let isSliderDisabled = false;

function updateSliderDisabled(scrollTop = window.scrollY) {
  const atBottom = isAtBottom(scrollTop);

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
  const display = visible ? '' : 'none';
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

function initScrollControls() {
  window.visualViewport?.addEventListener('resize', () => {
    updateViewportHeightCache();
    updateSliderDisabled();
    updateSliderThumbPosition();
  });

  updateViewportHeightCache();
  updateSliderThumbPosition();

  // 本文の高さが変わる要因（フォント・文字サイズ・ウィンドウサイズ・ページ切替など）をまとめて検知する
  new ResizeObserver(() => {
    updateBodyHeightCache();
    updateSliderDisabled();
  }).observe(document.body, { box: 'border-box' });

  scrollSliders.forEach((slider) => {
    slider.addEventListener('input', onSliderInput);
    slider.addEventListener('contextmenu', (e) => e.preventDefault());
  });

  window.addEventListener('blur', resetScrollSliders);
}

// ==============================
// ページ分割表示
// ==============================

const CHUNK_SIZE = 50; // 自動スクロールのカクつき軽減のためのチャンク分割
const TAIL_PREVIEW_CHARS = 10; // 前ページ末尾として半透明で添える文字数
const SWITCH_LOCK_MS = 50;

// 端から離れた距離がビューポート高さのこの割合を超えると、次に端へ着いたときにページ移動を確認する
const PROMPT_ARM_RATIO = 0.25;
const FIRST_PAGE_TOP_ARM_RATIO = 0.64; // 1ページ目の上端だけ別の割合

let novelData = null; // NOVEL_DATA の中身（受信前は null）
let isPagingEnabled = false;
let currentIndex = 0;

let isDownwardPromptArmed = false;
let isUpwardPromptArmed = false;
let isScrollHandlerPaused = false;

function pauseScrollHandler() {
  isScrollHandlerPaused = true;
}

function resumeScrollHandler() {
  isScrollHandlerPaused = false;
}

// --- 描画 ---

function renderPage(pageIndex) {
  const range = novelData.pageRanges[pageIndex];
  const spans = [];

  // 前ページのtailを半透明で追加
  if (pageIndex > 0) {
    const prevRange = novelData.pageRanges[pageIndex - 1];
    const tailHTML = extractTailText(novelData.novelHtml, prevRange.startHtmlPos, prevRange.endHtmlPos, TAIL_PREVIEW_CHARS);
    spans.push(`<span style="opacity:0.5">${tailHTML}</span>`);
  }

  // メイン本文をchunk分割してspan生成
  const mainHTML = novelData.novelHtml.slice(range.startHtmlPos, range.endHtmlPos);
  for (const chunkHTML of chunkHTMLSafe(mainHTML, CHUNK_SIZE)) {
    spans.push(`<span>${chunkHTML}</span>`);
  }

  // パース回数を減らすため、全 span をまとめて1回で挿入する
  novelDisplay.innerHTML = spans.join('');
}

// --- URL のページ番号（#3 など） ---

// "#3" なら 3、ページ番号の形でなければ null
function parsePageHash(hash) {
  const match = hash.match(/^#(\d+)$/);
  return match ? Number(match[1]) : null;
}

// URL を表示中のページ番号にする（履歴は増やさない）
function updatePageHash() {
  history.replaceState(null, '', `#${currentIndex + 1}`);
}

function alertInvalidPage(data) {
  alert(`1〜${data.validPageCount} で指定してください`);
}

// NOVEL_DATA を受け取り、指定ページ（省略時は1ページ目）を表示する
// scrollRatio はスクロール可能範囲に対する位置（0 = 先頭、1 = 末尾）
function loadNovel(data, { pageIndex = 0, scrollRatio = 0 } = {}) {
  novelData = data;
  isPagingEnabled = data.numPages > 1;
  currentIndex = pageIndex;
  bookmarksLink.hidden = true;
  renderPage(currentIndex);
  updatePageHash();

  afterNextPaint(() => {
    updateViewportHeightCache();
    updateBodyHeightCache();
    if (scrollRatio > 0) {
      pauseScrollHandler();
      setScrollRatio(scrollRatio);
      finishSwitch();
    }
    updateSliderDisabled();
    updateSliderThumbPosition();
  });
}

// --- 移動オーバーレイ ---

function isValidPage(pageIndex, data = novelData) {
  return pageIndex >= 0 &&
         pageIndex < data.pageRanges.length &&
         data.pageCharCounts[pageIndex] > 0;
}

const pageSwitchOverlay = document.getElementById('pageSwitchOverlay');
const pageInput = document.getElementById('pageInput');
const pageYesBtn = document.getElementById('pageYesBtn');
const pageNoBtn = document.getElementById('pageNoBtn');

let pageField = null;

const pageOverlay = createOverlay(pageSwitchOverlay, {
  onClose: () => {
    if (pageField) pageField.unbind();
    pageField = null;
  },
  onCancel: () => {
    resumeScrollHandler();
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
    restoreOnBlur: false,  // 空欄が復元されないようにする
  });

  pageOverlay.on(pageYesBtn, 'click', () => {
    if (pageInput.value === '') {
      alertInvalidPage(novelData);
      return;
    }
    const targetPage = pageField.getValue();
    pageOverlay.close();
    onYes(targetPage);
  });
  pageOverlay.on(pageNoBtn, 'click', pageOverlay.cancel);
}

// --- スクロール連動 ---

function resetPromptFlags() {
  isDownwardPromptArmed = false;
  isUpwardPromptArmed = false;
}

// 切替後、一定時間置いて スクロール処理の一時停止を解除し、プロンプトのフラグをリセットする
function finishSwitch() {
  setTimeout(resumeScrollHandler, SWITCH_LOCK_MS);
  resetPromptFlags();
}

// targetPage（1始まり）へ移動する。landAtBottom なら最下部、そうでなければ最上部を表示する
function switchToPage(targetPage, { landAtBottom = false } = {}) {
  pauseScrollHandler();
  currentIndex = targetPage - 1;
  renderPage(currentIndex);
  updatePageHash();

  const land = () => {
    updateBodyHeightCache();
    window.scrollTo(0, landAtBottom ? 1e9 : 0);
    // スライダーの無効化と isSliderDisabled を一緒に更新する
    updateSliderDisabled();
    finishSwitch();
  };
  if (landAtBottom) afterNextPaint(land);
  else land();
}

// スクロール位置に応じて、前後ページへの移動を確認するオーバーレイを出す
function checkPagePrompt(scrollTop) {
  if (!isPagingEnabled) return;
  checkDownwardPrompt(scrollTop);
  checkUpwardPrompt(scrollTop);
}

// 下方向・最下部で次ページ
function checkDownwardPrompt(scrollTop) {
  if (
    isAtBottom(scrollTop) &&
    currentIndex < novelData.pageRanges.length - 1 &&
    isDownwardPromptArmed &&
    isValidPage(currentIndex + 1)
  ) {
    const nextPage = currentIndex + 2;
    showPageSwitchOverlay(nextPage, novelData.numPages, (targetPage) => {
      switchToPage(targetPage);
    });
  } else if (scrollTop + cachedViewportHeight < cachedBodyHeight - cachedViewportHeight * PROMPT_ARM_RATIO) {
    // 最下部から（25%）離れたらフラグON
    isDownwardPromptArmed = true;
  }
}

// 上方向・最上部で前ページ
function checkUpwardPrompt(scrollTop) {
  if (scrollTop <= EDGE_TOLERANCE_PX && isUpwardPromptArmed) {
    const defaultPage = currentIndex === 0 ? novelData.validPageCount : currentIndex;
    resetScrollSliders();
    showPageSwitchOverlay(defaultPage, novelData.numPages, (targetPage) => {
      // 現在のページか1つ前のページへ移るときだけ、最下部を表示する
      const targetIndex = targetPage - 1;
      const landAtBottom = targetIndex === currentIndex || targetIndex === currentIndex - 1;
      switchToPage(targetPage, { landAtBottom });
    });
  } else {
    // 最上部から（1ページ目:64%、それ以外:25%）離れたらフラグON
    const armRatio = currentIndex === 0 ? FIRST_PAGE_TOP_ARM_RATIO : PROMPT_ARM_RATIO;
    if (scrollTop > cachedViewportHeight * armRatio) isUpwardPromptArmed = true;
  }
}

function initScrollHandler() {
  window.addEventListener('scroll', () => {
    if (isScrollHandlerPaused) return;
    const scrollTop = window.scrollY;
    syncPreciseScroll(scrollTop);
    updateSliderDisabled(scrollTop);
    checkPagePrompt(scrollTop);
  }, { passive: true });
}

// --- URL からの移動 ---

// アドレス欄の書き換えや、ブラウザの「戻る」「進む」でページを移動する
function onPageHashChange() {
  if (!novelData) return;

  const targetPage = parsePageHash(location.hash);
  if (targetPage !== null && !isValidPage(targetPage - 1)) {
    updatePageHash();
    alertInvalidPage(novelData);
    return;
  }

  // 番号でない・現在のページ・Style保存画面の表示中は移動せず、URL だけ戻す
  if (targetPage === null || targetPage - 1 === currentIndex || saveOverlay.isOpen()) {
    updatePageHash();
    return;
  }

  if (pageOverlay.isOpen()) pageOverlay.cancel();
  resetScrollSliders();
  switchToPage(targetPage);
}

function initPageHashNavigation() {
  window.addEventListener('hashchange', onPageHashChange);
}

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

function initPanelToggles() {
  bindToggle(scrollOpenBtn, scrollCloseBtn, scrollPanel);
  bindToggle(fontOpenBtn, fontCloseBtn, fontPanel);
  bindToggle(colorOpenBtn, colorCloseBtn, colorPanel); // colorOpenBtn の非表示は CSS
  bindToggle(styleOpenBtn, styleCloseBtn, stylePanel);
}

// ==============================
// Scroll Panel（自動スクロール設定）
// ==============================

const scrollRightBox = document.getElementById('scrollRight');
const scrollLeftBox = document.getElementById('scrollLeft');
const scrollShadowInput = document.getElementById('scrollS');
const scrollOpacityInput = document.getElementById('scrollO');
const scrollBorderBox = document.getElementById('scrollB');
const scrollColorBox = document.getElementById('scrollC');
const scrollPositionInput = document.getElementById('scrollX');
const scrollWidthInput = document.getElementById('scrollW');
const speedScaleInput = document.getElementById('scrollSpeedScale');
const scrollThumbBox = document.getElementById('scrollShowThumb');

// 設定JSON（scrollSettings）のキーと入力欄の対応
const SCROLL_FIELDS = [
  { el: scrollRightBox,     prop: 'checked', event: 'change', key: 'right',      parser: null },
  { el: scrollLeftBox,      prop: 'checked', event: 'change', key: 'left',       parser: null },
  { el: scrollShadowInput,  prop: 'value',   event: 'input',  key: 'shadow',     parser: Number },
  { el: scrollOpacityInput, prop: 'value',   event: 'input',  key: 'opacity',    parser: parseFloat },
  { el: scrollBorderBox,    prop: 'checked', event: 'change', key: 'border',     parser: null },
  { el: scrollColorBox,     prop: 'checked', event: 'change', key: 'colorIn',    parser: null },
  { el: scrollPositionInput, prop: 'value',  event: 'input',  key: 'position',   parser: Number },
  { el: scrollWidthInput,   prop: 'value',   event: 'input',  key: 'width',      parser: Number },
  { el: speedScaleInput,    prop: 'value',   event: 'input',  key: 'speedScale', parser: parseFloat },
  { el: scrollThumbBox,     prop: 'checked', event: 'change', key: 'showThumb',  parser: null },
];

function applyScrollSettings(settings) {
  SCROLL_FIELDS.forEach(({ el, prop, event, key }) => {
    const value = settings[key];
    if (value == null) return; // 未設定（null）は何もしない
    el[prop] = value;
    el.dispatchEvent(new Event(event));
  });
}

// Right / Left のチェックに合わせてスライダーを表示・非表示にする
function updateScrollSliderSides() {
  scrollSliderRight.style.display = scrollRightBox.checked ? 'block' : 'none';
  scrollSliderLeft.style.display = scrollLeftBox.checked ? 'block' : 'none';
}

function initScrollPanel() {
  // Right/Left
  [scrollRightBox, scrollLeftBox].forEach(box => {
    box.addEventListener('change', updateScrollSliderSides);
  });

  // Shadow
  bindNumberInput(scrollShadowInput, {
    onValid: val => {
      const shadow = val < 0 ? `inset 0 0 ${Math.abs(val)}px` : `0 0 ${val}px`;
      scrollSliders.forEach(el => el.style.boxShadow = shadow);
    },
  });

  // Opacity
  bindNumberInput(scrollOpacityInput, {
    onValid: num => scrollSliders.forEach(el => el.style.opacity = num / 100),
  });

  // Border & Color（どちらか一方のみON）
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
  bindNumberInput(scrollPositionInput, {
    onValid: val => document.documentElement.style.setProperty('--slider-x', `${val}px`),
  });
  // Width: 負の値ならスライダーの正の向きを反転（幅は絶対値）
  bindNumberInput(scrollWidthInput, {
    onValid: val => {
      document.documentElement.style.setProperty('--slider-width', `${Math.abs(val)}px`);
      scrollSliders.forEach(el => el.classList.toggle('is-reversed', val < 0));
    },
  });

  // Speed Scale
  bindNumberInput(speedScaleInput, {
    onValid: num => {
      speedScale = num;
      setScrollSpeed(+scrollSliderRight.value);
    },
  });

  // Slider thumb
  scrollThumbBox.addEventListener('change', e => {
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
}

// ==============================
// Font Panel
// ==============================

// 各設定の初期値（未設定のときに使う。初期値を変えるときはここだけ）
const TEXT_STYLE_DEFAULTS = { fontSize: 23, fontWeight: 400, letterSpacing: 40, translateX: 0, textOrientation: 'mixed' };

// keepScroll: true のモードは、変更の前後でスクロール位置の割合を保つ（文字の大きさ・間隔でページ全体の長さが変わるもの）
const TEXT_STYLE_MODES = {
  'Font size': {
    min: 10, max: 50, step: 1,
    keepScroll: true,
    getValue: () => parseInt(novelDisplay.style.fontSize, 10) || TEXT_STYLE_DEFAULTS.fontSize,
    format: v => `${v}px`,
    apply: v => { novelDisplay.style.fontSize = `${v}px`; },
  },
  'Font weight': {
    min: 100, max: 900, step: 100,
    getValue: () => parseInt(novelDisplay.style.fontWeight, 10) || TEXT_STYLE_DEFAULTS.fontWeight,
    format: v => `${v}`,
    apply: v => { novelDisplay.style.fontWeight = v; },
  },
  'Letter spacing': {
    min: -10, max: 100, step: 1,
    keepScroll: true,
    getValue: () => {
      const v = parseInt(novelDisplay.style.letterSpacing, 10);
      return Number.isNaN(v) ? TEXT_STYLE_DEFAULTS.letterSpacing : v;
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
  'TranslateX': {
    min: -50, max: 50, step: 1,
    getValue: () => {
      const m = novelDisplay.style.transform.match(/translateX\((-?[\d.]+)vw\)/);
      return m ? Number(m[1]) : TEXT_STYLE_DEFAULTS.translateX;
    },
    format: v => `${v}vw`,
    apply: v => { novelDisplay.style.transform = `translateX(${v}vw)`; },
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
const fontSlider      = fontPanel.querySelector('#fontSlider');
const fontDecreaseBtn = fontPanel.querySelector('#fontSliderDecrease');
const fontIncreaseBtn = fontPanel.querySelector('#fontSliderIncrease');
const sidewaysCheckbox = fontPanel.querySelector('#sideWays');

let currentFontMode = 'Font size';

function updateFontControls() {
  const mode = TEXT_STYLE_MODES[currentFontMode];
  fontSlider.min   = mode.min;
  fontSlider.max   = mode.max;
  fontSlider.step  = mode.step;
  fontSlider.value = mode.getValue();
  fontValueLabel.textContent = mode.format(fontSlider.value);
  sidewaysCheckbox.checked = novelDisplay.style.textOrientation === 'sideways';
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
  const link = document.createElement('link');
  link.id   = linkId;
  link.rel  = 'stylesheet';
  link.href = 'https://fonts.googleapis.com/css2?family=' + family
    + (axis ? `:wght@${axis}` : '') + '&display=swap';
  link.addEventListener('error', () => {
    link.remove();
    if (restAxes.length) loadGoogleFont(font, linkId, restAxes);
  });
  document.head.appendChild(link);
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
    document.body.style.fontFamily = font;
  } else {
    const linkId = 'gf-font-' + font.replace(/\s+/g, '-');
    if (!document.getElementById(linkId)) loadGoogleFont(font, linkId);
    document.body.style.fontFamily = `'${font}', sans-serif`;
  }
}

// change() でページの長さが変わっても、スクロール可能範囲に対する位置の割合を保つ
function keepScrollRatio(change) {
  const ratio = getScrollRatio();
  change();
  // scroll イベントは ResizeObserver より先に発火するため、ここで高さキャッシュを更新する
  // （古い高さのままだと最下部と誤判定し、ページ移動の確認が出る）
  updateBodyHeightCache();
  // scrollHeight の読み取りでレイアウトが再計算されるため、その場で変更後の長さが得られる
  setScrollRatio(ratio);
}

function initFontPanel() {
  // select の option は FONT_LIST / TEXT_STYLE_MODES から生成
  fontModeSelect.append(...Object.keys(TEXT_STYLE_MODES).map(m => new Option(m, m)));
  fontSelect.append(...FONT_LIST.map(f => new Option(f, f)));

  fontModeSelect.value = currentFontMode;
  fontModeSelect.addEventListener('change', () => {
    currentFontMode = fontModeSelect.value;
    updateFontControls();
  });

  fontSlider.addEventListener('input', () => {
    const mode = TEXT_STYLE_MODES[currentFontMode];
    if (mode.keepScroll) {
      keepScrollRatio(() => mode.apply(fontSlider.value));
    } else {
      mode.apply(fontSlider.value);
    }
    fontValueLabel.textContent = mode.format(fontSlider.value);
  });

  fontDecreaseBtn.addEventListener('click', () => adjustFontSlider(-1));
  fontIncreaseBtn.addEventListener('click', () => adjustFontSlider(1));
  fontSelect.addEventListener('change', () => applyFont(fontSelect.value));

  sidewaysCheckbox.addEventListener('change', () => {
    novelDisplay.style.textOrientation = sidewaysCheckbox.checked ? 'sideways' : 'mixed';
  });

  // 初期化
  // フォントの適用は、初期スタイルの決定後（起動時は applyInitialStyle）に行う
  Object.values(TEXT_STYLE_MODES).forEach(mode => mode.apply(mode.getValue()));
  novelDisplay.style.textOrientation ||= TEXT_STYLE_DEFAULTS.textOrientation;
  updateFontControls();
}

// ==============================
// Color Panel
// ==============================

const colorDragHandle = document.getElementById('dragHandle');
const contrastEl = document.getElementById('contrastRatio');
const bgHexInput = document.getElementById('bgHex');
const fgHexInput = document.getElementById('fgHex');
const bgLockCheckbox = document.getElementById('color-toggle-bg-lock');
const fgLockCheckbox = document.getElementById('color-toggle-fg-lock');
const bgLockIcon = document.getElementById('bgLockIcon');
const fgLockIcon = document.getElementById('fgLockIcon');

const colorState = {
  savedFg: '#000000', currentFg: '#000000',
  savedBg: '#ffffff', currentBg: '#ffffff',
};

// current（表示中の色）と saved（確定済みの色）を同時に更新する。bg / fg の未指定の側は変更しない
function setColors({ bg, fg }) {
  if (bg) colorState.currentBg = colorState.savedBg = bg;
  if (fg) colorState.currentFg = colorState.savedFg = fg;
}

// true の間は <meta name="theme-color"> を常に現在のBG色に一致させる。false で meta を除去
let isThemeColorEnabled = false;

let themeColorMeta = null; // 作成後は使い回す

function syncThemeColorMeta() {
  if (!isThemeColorEnabled) {
    themeColorMeta?.remove();
    return;
  }
  if (!themeColorMeta) {
    themeColorMeta = document.createElement('meta');
    themeColorMeta.name = 'theme-color';
  }
  if (!themeColorMeta.isConnected) document.head.appendChild(themeColorMeta);
  themeColorMeta.content = colorState.currentBg;
}

function setCssColorVars() {
  const rootStyle = document.documentElement.style;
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

const pickrTargets = {
  bg: {
    swatch: '#bgSwatch',
    getSaved: () => colorState.savedBg,
    setSaved: (v) => { colorState.savedBg = v; },
    setCurrent: (v) => { colorState.currentBg = v; },
  },
  fg: {
    swatch: '#fgSwatch',
    getSaved: () => colorState.savedFg,
    setSaved: (v) => { colorState.savedFg = v; },
    setCurrent: (v) => { colorState.currentFg = v; },
  },
};

function initPickr() {
  function previewColor(id, hex) {
    pickrTargets[id].setCurrent(hex);
    applyColors();
  }

  const picker = new Pickr();

  for (const [id, target] of Object.entries(pickrTargets)) {
    picker.register(id, target.swatch, target.getSaved());
  }

  picker.on('init', () => {
    const app = picker.getApp();
    const resultInput = app.querySelector('.pcr-result');
    const copyBtn = app.querySelector('.pcr-copy');
    const dragBtn = app.querySelector('.pcr-drag-handle');

    dragBtn.innerHTML = dragIcon;
    makeDraggable(dragBtn, app, document);

    copyBtn.addEventListener('click', () => {
      if (resultInput.value !== '-') copyToClipboard(copyBtn, resultInput.value, 'Copied!');
    });
  });

  picker.on('show', (color, id) => {
    previewColor(id, color.toHEX());
  });

  picker.on('change', (color, id) => {
    previewColor(id, color.toHEX());
  });

  picker.on('save', (color, id) => {
    const hex = color.toHEX();
    pickrTargets[id].setSaved(hex);
    previewColor(id, hex);
    updateLockIcons();
  });

  picker.on('hide', (id) => {
    previewColor(id, pickrTargets[id].getSaved());
  });

  return picker;
}

let pickr; // initColorPanel で初期化

function renderLockIcon(icon, locked, color) {
  icon.textContent = locked ? '🔒' : '🔓';
  icon.style.background = color;
  icon.style.border = locked ? `6px ridge ${color}` : '';
  icon.style.borderRadius = locked ? '0px' : '3px';
}

function updateLockIcons() {
  const bgLocked = bgLockCheckbox.checked;
  const fgLocked = fgLockCheckbox.checked;

  renderLockIcon(bgLockIcon, bgLocked, bgLocked ? colorState.savedBg : bgHexInput.value);
  renderLockIcon(fgLockIcon, fgLocked, fgLocked ? colorState.savedFg : fgHexInput.value);
}

// コントラスト範囲の入力欄（initColorPanel で初期化）
let contrastMinField;
let contrastMaxField;

// Random の色履歴（[0] は最初の Random を押す直前の色）
const colorHistory = [];
let colorHistoryIndex = -1;

const colorBtnWrapper = document.getElementById('colorBtnWrapper');
const colorUndoBtn = document.getElementById('colorUndoBtn');
const colorRedoBtn = document.getElementById('colorRedoBtn');

// BG/FG 両方ロック中は Random を Undo/Redo に切り替え、履歴の端ではボタンを無効化
function updateColorHistoryUI() {
  const bgLocked = bgLockCheckbox.checked;
  const fgLocked = fgLockCheckbox.checked;
  colorBtnWrapper.classList.toggle('is-history-mode', bgLocked && fgLocked);
  colorUndoBtn.disabled = colorHistoryIndex <= 0;
  colorRedoBtn.disabled = colorHistoryIndex >= colorHistory.length - 1;
}

// delta: -1 = Undo, +1 = Redo
function stepColorHistory(delta) {
  const next = colorHistoryIndex + delta;
  if (next < 0 || next >= colorHistory.length) return;
  colorHistoryIndex = next;

  setColors(colorHistory[next]);

  refreshColorUI();
  updateColorHistoryUI();
}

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

      setColors({ bg: bgLocked ? null : bgHex, fg: fgLocked ? null : fgHex });

      colorHistory.push({ bg: colorState.currentBg, fg: colorState.currentFg });
      colorHistoryIndex = colorHistory.length - 1;

      refreshColorUI();
      updateColorHistoryUI();
      return;
    }
  }
  alert('指定されたコントラスト範囲に合うランダム色の組み合わせが見つかりませんでした');
}

function initColorPanel() {
  colorDragHandle.innerHTML = dragIcon;
  makeDraggable(colorDragHandle, colorPanel, document);

  pickr = initPickr();

  // 初期色をCSS変数・コントラスト・HEX欄に反映する
  refreshColorUI();

  // HEX 欄の値を Pickr に読み込む
  [
    { id: 'bg', hexInput: bgHexInput },
    { id: 'fg', hexInput: fgHexInput },
  ].forEach(({ id, hexInput }) => {
    document.getElementById(`${id}HexLoad`).addEventListener('click', () => {
      const val = hexInput.value.trim();
      // setColor は表示中の対象に作用するので、先に対象を開く
      pickr.show(id);
      // #rgb / #rrggbb を受け付ける（3桁は Pickr 側で6桁に展開される）
      if (/^#([0-9a-f]{3}){1,2}$/i.test(val)) {
        pickr.setColor(val, true);
      }
      updateLockIcons();
    });
  });

  // コントラスト範囲の入力制御（範囲は min / max 属性）
  contrastMinField = bindNumberInput(document.getElementById('contrastMin'));
  contrastMaxField = bindNumberInput(document.getElementById('contrastMax'));

  // ロックの切り替えで、ロックアイコンと Random / Undo-Redo の表示を更新
  [bgLockCheckbox, fgLockCheckbox].forEach(box => {
    box.addEventListener('change', () => {
      updateLockIcons();
      updateColorHistoryUI();
    });
  });

  colorUndoBtn.addEventListener('click', () => stepColorHistory(-1));
  colorRedoBtn.addEventListener('click', () => stepColorHistory(1));

  document.getElementById('randomColorBtn').addEventListener('click', applyRandomColors);
  updateColorHistoryUI();

  document.querySelectorAll('.copy-btn').forEach((button) => {
    button.addEventListener('click', () => {
      const targetInput = document.getElementById(button.dataset.target);
      if (targetInput && targetInput.value !== '-') {
        copyToClipboard(button, targetInput.value, 'Copied!');
      }
    });
  });

  document.getElementById('swapColorsBtn').addEventListener('click', () => {
    // ロック状態を無視してスワップ
    [colorState.currentFg, colorState.currentBg] = [colorState.currentBg, colorState.currentFg];
    [colorState.savedFg, colorState.savedBg] = [colorState.savedBg, colorState.savedFg];

    setCssColorVars();
    updateColorHexDisplays();
  });
}

// ==============================
// テキスト選択メニュー（検索・栞）
// ==============================

let pendingSelection = null;
let selectedText = '';
let bookmarkTarget = null; // 栞をはさむ対象（メニューを出した時点の選択テキストと位置）
const MAX_BOOKMARK_TEXT_CHARS = 100;

// 範囲内のテキストを返す（空白もそのまま）。Selection.toString() と同じ結果にするため、
// user-select: none の rt（ルビ）を除き、連続する空白は1つにまとめる（Range.toString() は rt も含んでしまう）
function getRangeText(range) {
  const container = range.commonAncestorContainer;
  if ((container.nodeType === Node.ELEMENT_NODE ? container : container.parentElement)?.closest('rt')) return '';

  const fragment = range.cloneContents();
  fragment.querySelectorAll('rt').forEach((rt) => rt.remove());
  return fragment.textContent;
}

// 選択メニューの設定（実行時は列ごとの配列。保存・JSONでは serializeSearchConfigs の形式）。
// Style の searchConfigs がオブジェクトならそれを、なければデフォルトを使う
let searchConfigs = getDefaultSearchConfigs();

function setSearchConfigs(configs) {
  searchConfigs = isPlainObject(configs) ? parseSearchConfigs(configs) : getDefaultSearchConfigs();
  createSelectionMenu();
}

const menuItems = [];
let isMenuVisible = false;

// 選択テキスト + 追加のクエリで検索を開き、メニューを閉じる
function openSearch(engineUrl, extraQuery) {
  const query = `${selectedText} ${extraQuery}`.trim();
  if (!query) return; // 空白だけの選択で入力欄も空のとき
  window.open(engineUrl + encodeURIComponent(query), '_blank', 'noopener,noreferrer');
  hideSelectionMenu();
}

// 選択箇所が画面の中央に来る位置を、栞の位置にする
function createBookmarkTarget(text, rect) {
  const max = getMaxScroll();
  const top = scroller.scrollTop + rect.top + rect.height / 2 - cachedViewportHeight / 2;
  return {
    text: [...text].slice(0, MAX_BOOKMARK_TEXT_CHARS).join(''),
    pageIndex: currentIndex,
    scrollRatio: max > 0 ? Math.min(Math.max(top / max, 0), 1) : 0,
  };
}

// 栞を保存して、結果を入力欄に少し表示する。
// 保存できたらメニューを閉じ、できなければ入力していたメモを戻す
function saveBookmark(input) {
  const target = bookmarkTarget;
  const memo = input.value;
  const saved = addBookmark(novelData, { ...target, memo: memo.trim() });
  input.value = saved ? '保存しました' : '保存できませんでした';
  input.readOnly = true;
  setTimeout(() => {
    input.value = saved ? '' : memo;
    input.readOnly = false;
    if (saved && bookmarkTarget === target) hideSelectionMenu(); // 別の選択で出し直されていたら閉じない
  }, 1500);
}

// query が空の項目は入力欄（label は placeholder）、そうでなければボタン。
// 入力欄のうち label が BOOKMARK_LABEL のものは、検索ではなく栞を保存する
function createMenuItem(label, query, engineUrl) {
  if (query) {
    const btn = document.createElement('button');
    btn.textContent = label;
    btn.addEventListener('click', () => openSearch(engineUrl, query));
    return btn;
  }

  const input = document.createElement('input');
  input.type = 'text';
  input.placeholder = label;
  input.addEventListener('keydown', (e) => {
    // 日本語入力の変換確定の Enter では検索しない（keyCode 229 は Safari 対策）
    if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return;
    if (label === BOOKMARK_LABEL) {
      if (!input.readOnly) saveBookmark(input);
      return;
    }
    openSearch(engineUrl, input.value.trim());
    input.value = '';
  });
  return input;
}

function createSelectionMenu() {
  menuItems.forEach(({ el }) => el.remove());
  menuItems.length = 0;
  isMenuVisible = false;

  const { label, query, side, offsetY, engine } = searchConfigs;

  label.forEach((text, i) => {
    const el = createMenuItem(text, query[i], engine[i]);
    el.className = 'selection-menu-item';
    document.body.appendChild(el);

    menuItems.push({ el, side: side[i], offsetY: offsetY[i] });
  });
}

function showSelectionMenu(selection) {
  const { text, range, direction } = selection;
  selectedText = text;
  const rect = range.getBoundingClientRect();
  bookmarkTarget = createBookmarkTarget(text, rect);

  const fontSize = parseFloat(getComputedStyle(novelDisplay).fontSize) || 20;
  const spacing = fontSize + 10;
  const textRect = novelDisplay.getBoundingClientRect();
  const centerX = textRect.left + textRect.width / 2;
  const scroll = { x: window.scrollX, y: window.scrollY };

  menuItems.forEach(({ el }) => {
    // 空白だけの選択では、入力欄だけを出す
    el.style.display = selectedText.trim() || el instanceof HTMLInputElement ? 'block' : 'none';
  });
  isMenuVisible = true;

  // 読み取りをまとめて先に行い、書き込みと交互にならないようにする（レイアウトの再計算を避ける）
  const sizes = menuItems.map(({ el }) => el.getBoundingClientRect());

  menuItems.forEach(({ el, side, offsetY }, i) => {
    const { left, top } = computeMenuPosition({
      rect, centerX, spacing, size: sizes[i], side, offsetY,
      textLength: text.length, direction, scroll,
    });
    if (side === 'left' && el instanceof HTMLInputElement) {
      // 左側の入力欄は右端を固定して、本文と反対の左へ広がるようにする
      el.style.left = 'auto';
      el.style.right = document.documentElement.clientWidth - (left + sizes[i].width) + 'px';
    } else {
      el.style.left = left + 'px';
    }
    el.style.top = top + 'px';

    // 入力しても幅が縮まないように、未入力状態の幅を最小幅にする（最初の表示時は必ず空欄）
    if (el instanceof HTMLInputElement && !el.style.minWidth) {
      el.style.minWidth = sizes[i].width + 'px';
    }
  });
}

function hideSelectionMenu() {
  if (!isMenuVisible) return;
  isMenuVisible = false;
  menuItems.forEach(({ el }) => {
    el.style.display = 'none';
  });
}

function initSelectionMenu() {
  // 選択中は selectionchange が頻発するため、ここでは範囲と方向だけを保持し、テキストの取得は mouseup で行う。
  // タッチ端末では選択解除の時点（mouseup）には選択が空になっているため、保持した範囲を使う
  document.addEventListener('selectionchange', () => {
    const sel = window.getSelection();
    if (!sel.rangeCount || sel.isCollapsed) return;

    const range = sel.getRangeAt(0);
    if (
      !novelDisplay.contains(range.startContainer) ||
      !novelDisplay.contains(range.endContainer)
    ) return;

    pendingSelection = { range: range.cloneRange(), direction: getSelectionDirection(sel) };
  });

  document.addEventListener('mouseup', () => {
    // 選択の解除は mouseup の処理の後に行われるため、次の描画の後に判定する
    afterNextPaint(() => {
      if (!pendingSelection) return;

      // 選択がまだ残っている間は出さない（スマホと同じく、解除された時点で表示する）
      const sel = window.getSelection();
      if (sel.rangeCount && !sel.isCollapsed) return;

      const { range, direction } = pendingSelection;
      pendingSelection = null;

      const text = getRangeText(range);
      if (text) showSelectionMenu({ text, range, direction });
    });
  });

  document.addEventListener('mousedown', (e) => {
    if (isMenuVisible && !menuItems.some(({ el }) => el.contains(e.target))) {
      hideSelectionMenu();
    }
  });
}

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

const styleRows = document.getElementById('styleRows');
const moveBtn = document.getElementById('moveBtn');
const initBtn = document.getElementById('initBtn');
const delBtn = document.getElementById('delBtn');
const prevPageBtn = document.getElementById('prevPageBtn');
const nextPageBtn = document.getElementById('nextPageBtn');
const saveJsonInput = document.getElementById('saveJsonInput');
const saveJsonBtn = document.getElementById('saveJsonBtn');
const applyJsonInput = document.getElementById('applyJsonInput');
const applyJsonBtn = document.getElementById('applyJsonBtn');
const viewAllJsonBtn = document.getElementById('viewAllJsonBtn');

const styleRowTpl = document.getElementById('styleRowTemplate');
const lastPageBtnsTpl = document.getElementById('lastPageBtnsTemplate');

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
  } catch (err) {
    console.warn('Storage:', err);
    return {};
  }
}

const savedStyles = readStyleMap(window.localStorage, STORAGE_KEY);

// savedStyles を mutate で変更して保存する。成功なら true
// 保存に失敗したら、画面と保存内容が食い違わないようにメモリ上の変更も元に戻す
function commitSavedStyles(mutate) {
  const before = { ...savedStyles };
  mutate();
  const saved = trySaveToStorage(
    () => window.localStorage.setItem(STORAGE_KEY, JSON.stringify(savedStyles)),
    { storageName: 'localStorage', itemName: 'Style' },
  );
  if (!saved) {
    Object.keys(savedStyles).forEach((k) => delete savedStyles[k]);
    Object.assign(savedStyles, before);
  }
  return saved;
}

function getSortedStyles() {
  return sortByStyleNumber(savedStyles);
}

function swapStyles(a, b) {
  commitSavedStyles(() => {
    const temp = savedStyles[a];

    if (savedStyles[b] === undefined) delete savedStyles[a];
    else savedStyles[a] = savedStyles[b];

    if (temp === undefined) delete savedStyles[b];
    else savedStyles[b] = temp;
  });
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
  return readStyleMap(window.sessionStorage, TRASH_KEY);
}

// 成功なら true
function saveTrash(trash) {
  return trySaveToStorage(
    () => window.sessionStorage.setItem(TRASH_KEY, JSON.stringify(trash)),
    { storageName: 'sessionStorage', itemName: 'ゴミ箱のStyle' },
  );
}

function moveToTrash(name, data) {
  return saveTrash({ ...loadTrash(), [name]: data });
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
    const target = window.localStorage.getItem(INIT_TARGET_KEY);
    return target === RANDOM_KEY || STYLE_KEY_RE.test(target) ? target : null;
  } catch (err) {
    console.warn('Storage:', err);
    return null;
  }
}

// target が null なら削除。成功なら true
function persistInitTarget(target) {
  if (!target) {
    return tryStorageAccess(() => window.localStorage.removeItem(INIT_TARGET_KEY));
  }
  return trySaveToStorage(
    () => window.localStorage.setItem(INIT_TARGET_KEY, target),
    { storageName: 'localStorage', itemName: '初期Style設定' },
  );
}

// --- JSON の検証と変換 ---

// 検証ロジックは pure.js（validateAndParseJSON）。ここでは有効なキーだけを定義する
const VALID_KEYS = {
  root: new Set([
    'backgroundColor',
    'color',
    'themeColor',
    'fontFamily',
    'fontSize',
    'fontWeight',
    'letterSpacing',
    'textShadow',
    'translateX',
    'textOrientation',
    'scrollSettings',
    'searchConfigs',
  ]),
  scrollSettings: new Set(SCROLL_FIELDS.map((f) => f.key)),
  searchConfigs: new Set(SEARCH_CONFIG_KEYS),
};

// 戻り値: { data: Style形式オブジェクト } または { error }
function parseInputToStyleMap(jsonText) {
  const result = validateAndParseJSON(jsonText, VALID_KEYS);
  if (result.error) return result;

  const styleMap = toStyleMap(result.data, Object.keys(savedStyles));
  return { data: styleMap };
}

// --- 見た目の収集と適用 ---

// 現在の見た目・設定を保存用オブジェクトにまとめる
function collectCurrentStyle() {
  const { fontFamily: rawFontFamily } = document.body.style;
  const { fontSize, fontWeight, letterSpacing, textShadow, textOrientation } = novelDisplay.style;
  const translateX = `${TEXT_STYLE_MODES.TranslateX.getValue()}vw`;

  // Google Fonts のリクエスト（applyFont）で使用できる形にする
  const fontFamily = rawFontFamily.replace(/['"]/g, '').split(',')[0].trim();

  const scrollSettings = Object.fromEntries(
    SCROLL_FIELDS.map(({ el, prop, key, parser }) => [key, parser ? parser(el[prop]) : el[prop]])
  );

  return {
    backgroundColor: colorState.currentBg,
    color: colorState.currentFg,
    themeColor: isThemeColorEnabled,
    fontFamily,
    fontSize,
    fontWeight,
    letterSpacing,
    textShadow: parseTextShadowBlur(textShadow),
    translateX,
    textOrientation,
    scrollSettings,
    searchConfigs: serializeSearchConfigs(searchConfigs),
  };
}

function applyStyleData(data) {
  setColors({ bg: data.backgroundColor, fg: data.color });
  isThemeColorEnabled = data.themeColor === true;

  refreshColorUI();

  keepScrollRatio(() => {
    if (data.fontSize) novelDisplay.style.fontSize = data.fontSize;
    if (data.letterSpacing) novelDisplay.style.letterSpacing = data.letterSpacing;
  });
  if (data.fontWeight) novelDisplay.style.fontWeight = data.fontWeight;
  if (data.textShadow != null) {
    novelDisplay.style.textShadow = formatTextShadow(data.textShadow);
  }
  if (data.translateX) novelDisplay.style.transform = `translateX(${data.translateX})`;
  if (data.textOrientation) novelDisplay.style.textOrientation = data.textOrientation;
  updateFontControls();

  if (data.fontFamily) applyFont(data.fontFamily);

  if (data.scrollSettings) applyScrollSettings(data.scrollSettings);

  setSearchConfigs(data.searchConfigs);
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

const saveConfirmOverlay = document.getElementById('saveConfirmOverlay');
const saveName = document.getElementById('saveName');
const prettyCheckbox = document.getElementById('prettyCheckbox');
const jsonEditBtn = document.getElementById('jsonEditBtn');
const jsonCopyBtn = document.getElementById('jsonCopyBtn');
const jsonPreview = document.getElementById('jsonPreview');
const cancelBtn = document.getElementById('cancelBtn');
const saveBtn = document.getElementById('saveBtn');

const saveOverlay = createOverlay(saveConfirmOverlay, { onClose: resumeScrollHandler });

function showSaveConfirmOverlay(name, initialData, onSave) {
  if (saveOverlay.isOpen()) return;
  pauseScrollHandler();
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

    [prettyCheckbox, jsonCopyBtn, saveBtn].forEach((el) => {
      el.disabled = editing;
    });

    jsonEditBtn.textContent = editing ? '編集中...' : '編集';
  }

  setEditingMode(false); // 前回の編集状態をリセット
  updatePreviewText();

  saveOverlay.open();

  saveOverlay.on(jsonEditBtn, 'click', () => setEditingMode(!isEditing));
  saveOverlay.on(prettyCheckbox, 'change', updatePreviewText);
  saveOverlay.on(jsonCopyBtn, 'click', () => {
    copyToClipboard(jsonCopyBtn, jsonPreview.value, 'コピー完了!');
  });
  saveOverlay.on(cancelBtn, 'click', saveOverlay.cancel);
  saveOverlay.on(saveBtn, 'click', () => {
    const data = currentData;
    saveOverlay.close();
    onSave(data);
  });
  saveOverlay.on(document, 'keydown', (e) => {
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
  // 保存できたときだけ表示を切り替える
  if (persistInitTarget(key)) initState.target = key;
  initState.armed = false;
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

function renderStylePage(page) {
  currentStylePage = page;
  const start = (page - 1) * STYLES_PER_PAGE + 1;
  const end = Math.min(start + STYLES_PER_PAGE - 1, STYLE_COUNT);

  const fragment = document.createDocumentFragment();
  for (let n = start; n <= end; n++) fragment.append(createStyleRow(n));
  // 最終ページのみ表示するボタン
  if (page === MAX_STYLE_PAGE) fragment.append(lastPageBtnsTpl.content.cloneNode(true));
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

  // ゴミ箱に保存できなければ、復元できなくなるので削除しない
  if (!moveToTrash(name, savedStyles[name])) return;
  commitSavedStyles(() => delete savedStyles[name]);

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
    flashBtnText(btn, 'No styles saved yet');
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
    flashBtnText(btn, '保存スタイルがありません');
    return;
  }
  const json = JSON.stringify(extractBase(getSortedStyles()), null, 2);
  copyToClipboard(btn, json, 'コピーしました!');
}

function saveStyle(name) {
  showSaveConfirmOverlay(name, collectCurrentStyle(), (data) => {
    if (!confirm('☆ 保存します!')) return;
    const saved = commitSavedStyles(() => {
      savedStyles[name] = fillMissingKeys(data, VALID_KEYS);
    });
    if (saved) updateApplyBtnState(name);
  });
}

// --- JSON入力欄（SAVE / APPLY） ---

// 既存キーの上書きを確認して保存する。キャンセル時・保存失敗時は false
function saveStyleMap(styleMap) {
  const keys = Object.keys(styleMap);

  const existingKeys = keys.filter((k) => k in savedStyles);
  if (existingKeys.length > 0) {
    if (!confirm(`${formatKeyRanges(existingKeys)} はすでに存在します。\n上書きしますか?`)) return false;
  }

  const saved = commitSavedStyles(() => {
    Object.entries(styleMap).forEach(([name, data]) => {
      savedStyles[name] = fillMissingKeys(data, VALID_KEYS);
    });
  });
  if (!saved) return false;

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

// 値を空にして、ボタンの状態も input イベント経由で更新させる
function clearInput(input) {
  input.value = '';
  input.dispatchEvent(new Event('input'));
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

// --- 保存済みStyleの一覧ウィンドウ ---

// 削除済みStyleの一時保管（開いた時点の内容。_base にまとめ、整形表示は固定）
function buildTrashJson() {
  const trash = loadTrash();
  return {
    description:
      'ここはMOVE→DEL操作で削除したStyleが置かれるゴミ箱です（sessionStorage）。復元するにはSAVE入力欄にStyleの番号のみを半角で、複数の場合はカンマ区切りまたは連番（例: 1~8 / 1-8）で、すべて復元は all と入力し、SAVEを押してください。以下に復元可能なStyleを表示しています。',
    restorableStyles: formatStyleNumbers(Object.keys(trash)) || 'なし',
    ...extractBase(sortByStyleNumber(trash)),
  };
}

function openAllJsonWindow() {
  const jsonUrl = URL.createObjectURL(new Blob([jsonWindowTpl], { type: 'text/html' }));
  const jsonWin = window.open(jsonUrl);

  jsonWin.addEventListener('load', () => {
    URL.revokeObjectURL(jsonUrl);
    setupJsonWindow(jsonWin);
  });
}

// _base を展開し、各 Style のプロパティをデフォルトの並び（VALID_KEYS）にそろえる
function expandBaseAndSortKeys(compressed) {
  return Object.fromEntries(
    Object.entries(expandBase(compressed)).map(([name, style]) => [name, sortStyleKeys(style, VALID_KEYS)])
  );
}

// 一覧ウィンドウ（jsonWin）の表示と操作を組み立てる
function setupJsonWindow(jsonWin) {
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

  const trashJson = buildTrashJson();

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
      currentJson = expandBaseAndSortKeys(currentJson);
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
}

function initStylePanel() {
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

  bindInputToBtn(saveJsonInput, saveJsonBtn);
  bindInputToBtn(applyJsonInput, applyJsonBtn);

  saveJsonBtn.addEventListener('click', handleSaveJsonClick);
  applyJsonBtn.addEventListener('click', handleApplyJsonClick);
  viewAllJsonBtn.addEventListener('click', openAllJsonWindow);
}

// ==============================
// 本文の保存・復元（再読み込み対策）
// ==============================

const bookmarksLink = document.getElementById('bookmarksLink');

function saveNovelData(data) {
  const saved = trySaveToStorage(
    () => window.sessionStorage.setItem(NOVEL_DATA_KEY, JSON.stringify(data)),
    { storageName: 'sessionStorage', itemName: '本文' },
  );
  // 前の本文が残っていると再読み込みでそちらが復元されるので消す
  if (!saved) tryStorageAccess(() => window.sessionStorage.removeItem(NOVEL_DATA_KEY));
}

// 表示位置（ページとスクロール位置）。本文より頻繁に書くため別キーにする
function saveNovelPosition() {
  if (!novelData) return;
  // ページ離脱時などに呼ばれるので、容量超過でも alert は出さない
  tryStorageAccess(() =>
    window.sessionStorage.setItem(NOVEL_POSITION_KEY, JSON.stringify({
      pageIndex: currentIndex,
      scrollRatio: getScrollRatio(),
    }))
  );
}

function initNovelPersistence() {
  // 復元時にブラウザ標準のスクロール復元と競合しないようにする
  history.scrollRestoration = 'manual';

  window.addEventListener('pagehide', saveNovelPosition);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) return;
    resetScrollSliders();
    saveNovelPosition();
  });
}

// 保存済みの本文があれば復元して true を返す
function restoreNovel() {
  try {
    const rawData = window.sessionStorage.getItem(NOVEL_DATA_KEY);
    if (!rawData) return false;

    const data = JSON.parse(rawData);
    if (!isPlainObject(data) || typeof data.novelHtml !== 'string' || !Array.isArray(data.pageRanges)) {
      return false;
    }

    const position = JSON.parse(window.sessionStorage.getItem(NOVEL_POSITION_KEY) ?? 'null');
    const savedPageIndex = position?.pageIndex;
    const savedScrollRatio = position?.scrollRatio;

    let pageIndex = Number.isInteger(savedPageIndex) &&
      savedPageIndex >= 0 && savedPageIndex < data.pageRanges.length ? savedPageIndex : 0;
    let scrollRatio = Number.isFinite(savedScrollRatio)
      ? Math.min(Math.max(savedScrollRatio, 0), 1) : 0;

    // URL のページ番号が保存位置と違うページなら、そのページの最上部を表示する
    const hashPage = parsePageHash(location.hash);
    const isHashPageValid = hashPage !== null && isValidPage(hashPage - 1, data);
    if (isHashPageValid && hashPage - 1 !== pageIndex) {
      pageIndex = hashPage - 1;
      scrollRatio = 0;
    }

    loadNovel(data, { pageIndex, scrollRatio });
    if (hashPage !== null && !isHashPageValid) {
      afterNextPaint(() => alertInvalidPage(data));
    }
    return true;
  } catch (err) {
    console.warn('Storage: 本文の復元に失敗:', err);
    return false;
  }
}

// ==============================
// 起動
// ==============================

// ブックマークレットが「このあと本文を送る」と伝える目印（bookmarklet.js の RECEIVE_HASH と揃える）
const RECEIVE_HASH = '#receive';
// 目印があるのに本文が届かない場合（送信元が移動した等）に、栞一覧へのリンクを出すまでの時間
const RECEIVE_TIMEOUT_MS = 5000;

// 表示する本文がないときに呼ぶ。本文が届く予定ならリンクを出さずに待つ
function showBookmarksLinkIfNoData() {
  if (location.hash !== RECEIVE_HASH || !window.opener) {
    bookmarksLink.hidden = false; // 本文を受け取ったら loadNovel で隠す
    return;
  }
  setTimeout(() => {
    if (!novelData) bookmarksLink.hidden = false;
  }, RECEIVE_TIMEOUT_MS);
}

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
  if (initStyleData) applyStyleData(initStyleData); // 選択メニューもここで作られる
  else setSearchConfigs(); // 初期スタイルがなければ、デフォルトの選択メニューを作る
}

function initStartup() {
  // 初期スタイル（未設定・未保存・fontFamilyなしならデフォルトフォント）の適用は load 後に行う。
  // Google Fonts の <link> は load イベントを遅らせ、opener 側の postMessage も遅れるため。
  // 続けて、再読み込み時は保存済みの本文を復元する（opener はもうデータを送らないので NOVEL_READY も送らない）。
  // 保存済みがなければ opener に準備完了を通知する（Pages 版では opener から load を監視できないため）。
  window.addEventListener('load', () => {
    try {
      applyInitialStyle(); // 選択メニューもここで作られる
    } finally {
      // 初期スタイルの適用に失敗しても、本文の表示や opener への通知は止めない
      if (!restoreNovel()) {
        showBookmarksLinkIfNoData();
        window.opener?.postMessage({ type: 'NOVEL_READY' }, '*');
      }
    }
  }, { once: true });

  window.addEventListener('message', (event) => {
    const msg = event.data;
    if (!msg || msg.type !== 'NOVEL_DATA') return;

    const { notices = [], ...data } = msg.payload;

    if (notices.length > 0) {
      alert(notices.join('\n'));
    }

    loadNovel(data); // URL の目印（RECEIVE_HASH）はページ番号に置き換わる
    afterNextPaint(() => saveNovelData(data)); // 容量不足のアラートで初回表示を止めないよう、描画後に保存する
  });
}

// 各セクションのイベント登録と初期化（呼ぶ順序は、元のトップレベルでの実行順と同じ）
initScrollControls();
initScrollHandler();
initPageHashNavigation();
initPanelToggles();
initScrollPanel();
initFontPanel();
initColorPanel();
initSelectionMenu();
initStylePanel();
initNovelPersistence();
initStartup();
