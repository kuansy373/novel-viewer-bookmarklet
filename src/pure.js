// 純粋関数置き場
// DOM・グローバル状態・乱数・時刻に依存しない関数だけを置く（どこから使うかは問わない）

/* ===== テンプレート ===== */

export function render(tpl, vars) {
  return tpl.replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k] ?? '');
}

/* ===== HTML ===== */

// 途中で分断してはいけないペアタグ（ページ境界・チャンク境界の両方で使う）
// rt は ruby の中にしか現れないので ruby で守られる
export const UNSPLITTABLE_TAGS = new Set(['ruby', 'em']);

// '&' の位置 i から、エンティティ（&amp; など）の直後の位置を返す
// escapeHTML が出すエンティティは最長でも6文字なので、; が近くにない '&' は通常の1文字として扱う
function entityEnd(html, i) {
  const semi = html.indexOf(';', i + 1);
  return semi !== -1 && semi - i <= 8 ? semi + 1 : i + 1;
}

// scan() のホットパスで毎回オブジェクトを生成しないよう、結果を再利用する
// 呼び出し元は次の parseTag() 呼び出し前に必要な値を取り出すこと
const tagResult = { end: 0, name: '', isClosing: false };

export function parseTag(html, start) {
  const end = html.indexOf('>', start + 1);
  if (end === -1) return null;

  let i = start + 1;
  while (i < end && html.charCodeAt(i) === 32) i++;

  const isClosing = html.charCodeAt(i) === 47;
  if (isClosing) i++;

  let nameStart = i;
  while (i < end) {
    const c = html.charCodeAt(i);
    if (c === 32 || c === 62 || c === 47) break;
    i++;
  }

  tagResult.end = end;
  tagResult.name = html.slice(nameStart, i);
  tagResult.isClosing = isClosing;
  return tagResult;
}

// consumeTag に渡す走査状態（rt の内側か / ruby・em の内側か）
function createScanState() {
  return { skipDepth: 0, pairDepth: 0 };
}

export function consumeTag(html, h, state) {
  const tag = parseTag(html, h);
  if (!tag) return null;
  if (tag.name === 'rt') {
    state.skipDepth += tag.isClosing ? -1 : 1;
    state.skipDepth = Math.max(0, state.skipDepth);
  }
  if (UNSPLITTABLE_TAGS.has(tag.name)) {
    state.pairDepth += tag.isClosing ? -1 : 1;
    state.pairDepth = Math.max(0, state.pairDepth);
  }
  return tag.end + 1;
}

// 区切りとして扱う文字コード（scan の stopOnDelimiter で使う）
const DELIMITER_CODES = new Set([
  12288, // 　（全角スペース）
  12290, // 。
  12301, // 」
  8230,  // …
]);

// 可視文字を limit 文字ぶん進めた位置を返す（rt の中身は数えない。エンティティは1文字）
// UNSPLITTABLE_TAGS の内側で止まる場合は、閉じるまで進める（その間の文字も visibleCount に数える）
// stopOnDelimiter: 区切り文字を探し、その直後（ペアタグの内側なら閉じた後）の位置を返す
//   limit 文字以内に見つからなければ startHtmlPos を返す
export function scan(html, startHtmlPos, limit, stopOnDelimiter = false) {
  let pos = startHtmlPos;
  let count = 0;
  let found = false;
  const state = createScanState();

  while (pos < html.length) {
    if (state.pairDepth === 0 && (found || count >= limit)) break;

    if (html.charCodeAt(pos) === 60) { // '<'
      const next = consumeTag(html, pos, state);
      if (next === null) break;
      pos = next;
      continue;
    }
    const code = html.charCodeAt(pos);
    if (state.skipDepth === 0) {
      count++;
      if (stopOnDelimiter && DELIMITER_CODES.has(code)) found = true;
    }
    pos = code === 38 ? entityEnd(html, pos) : pos + 1; // '&' はエンティティごと進める
  }

  if (stopOnDelimiter && !found) {
    return { htmlPos: startHtmlPos, visibleCount: 0 };
  }
  return { htmlPos: pos, visibleCount: count };
}

// html の [start, end) から、可視文字（rt を除く）の末尾 n 文字を取り出す
// ruby / em などのタグは外して、親文字・内容だけを残す（エンティティは1文字、HTML のまま返す）
export function extractTailText(html, start, end, n) {
  const units = []; // 可視文字ごとの [開始位置, 終了位置] を平坦に並べたもの（末尾 n 文字ぶんだけ保持）
  const state = createScanState();
  let pos = start;

  while (pos < end) {
    const code = html.charCodeAt(pos);
    if (code === 60) { // '<'
      const next = consumeTag(html, pos, state);
      if (next === null) break;
      pos = next;
      continue;
    }
    const next = code === 38 ? entityEnd(html, pos) : pos + 1;
    if (state.skipDepth === 0) {
      units.push(pos, next);
      if (units.length > n * 2) units.splice(0, 2);
    }
    pos = next;
  }

  let out = '';
  for (let k = 0; k < units.length; k += 2) out += html.slice(units[k], units[k + 1]);
  return out;
}

export function escapeHTML(str) {
  return str.replace(/[&<>"']/g, m => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[m]);
}

// 縦に長い長文要素の自動スクロール負荷軽減のためのspan分割関数
// タグ内<>とエンティティ内&;、UNSPLITTABLE_TAGS の内側は避ける
export function chunkHTMLSafe(html, chunkSize) {
  const chunks = [];
  const len = html.length;
  let i = 0, last = 0, count = 0, pairDepth = 0;

  while (i < len) {

    if (html.charCodeAt(i) === 60) { // '<'
      const tag = parseTag(html, i);
      if (!tag) {
        i = len;
        break;
      }
      if (UNSPLITTABLE_TAGS.has(tag.name)) {
        pairDepth += tag.isClosing ? -1 : 1;
        pairDepth = Math.max(0, pairDepth);
      }
      i = tag.end + 1;
      continue;
    }

    i = html.charCodeAt(i) === 38 ? entityEnd(html, i) : i + 1; // '&' はエンティティごと進める

    count++;
    if (count >= chunkSize && pairDepth === 0) {
      chunks.push(html.slice(last, i));
      last = i;
      count = 0;
    }
  }

  if (last < len) chunks.push(html.slice(last));
  return chunks;
}

/* ===== 色 ===== */

export function hslToHex({ h, s, l }) {
  s /= 100;
  l /= 100;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs((h / 60) % 2 - 1));
  const m = l - c / 2;
  const table = [
    [c, x, 0],
    [x, c, 0],
    [0, c, x],
    [0, x, c],
    [x, 0, c],
    [c, 0, x],
  ];
  const [r, g, b] = table[Math.floor(h / 60)].map(v => Math.round((v + m) * 255));
  return "#" + [r, g, b].map(v => v.toString(16).padStart(2, "0")).join("");
}

export function getContrast(fg, bg) {
  const lum = (hex) => {
    const rgb = hex.match(/\w\w/g).map((v) => parseInt(v, 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
    return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]
  };
  const [l1, l2] = [lum(fg), lum(bg)];
  return ((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)).toFixed(2)
}

/* ===== オブジェクト ===== */

export const isPlainObject = (obj) =>
  obj !== null && typeof obj === 'object' && !Array.isArray(obj);

export const deepEqual = (a, b) => {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((v, i) => deepEqual(v, b[i]));
  }
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  return keysA.length === keysB.length && keysA.every((k) => deepEqual(a[k], b[k]));
};

export const mergeDeep = (base, override) => {
  const result = { ...base };
  for (const [key, overVal] of Object.entries(override)) {
    const baseVal = base[key];
    result[key] = isPlainObject(overVal) && isPlainObject(baseVal)
      ? mergeDeep(baseVal, overVal)
      : overVal;
  }
  return result;
};

/* ===== テキストシャドウ ===== */

// style.textShadow（"0 0 5px" 形式）から blur の px 値を取り出す。なければ 0
export const parseTextShadowBlur = (textShadow) => {
  const m = textShadow?.match(/(-?\d+)px$/);
  return m ? parseInt(m[1], 10) : 0;
};

// blur の px 値から style.textShadow を作る（0 以下は 'none'）
export const formatTextShadow = (blur) => (blur > 0 ? `0 0 ${blur}px` : 'none');

/* ===== Style の名前・番号 ===== */

export const STYLE_KEY_RE = /^Style\d+$/;

export const styleNumber = (key) => parseInt(key.replace(/\D/g, ''), 10);

// Style 番号からキー名を作る（styleNumber の逆）
export function styleKey(n) {
  return `Style${n}`;
}

// キー（Style名）の配列を番号順に並べ替える。元の配列は変更しない
export const sortKeysByStyleNumber = (keys) =>
  [...keys].sort((a, b) => styleNumber(a) - styleNumber(b));

export const sortByStyleNumber = (styles) =>
  Object.fromEntries(
    Object.entries(styles).sort(([a], [b]) => styleNumber(a) - styleNumber(b))
  );

// existingKeys（保存済みのキー）で使われていない最小の Style 番号
export const findFreeStyleNumber = (existingKeys) => {
  const used = new Set(existingKeys.filter((k) => STYLE_KEY_RE.test(k)).map(styleNumber));
  let n = 1;
  while (used.has(n)) n++;
  return n;
};

// Styleキーあり（個別・複数）→ そのまま / キー無し → 空き番号を付与（existingKeys: 保存済みのキー）
export const toStyleMap = (data, existingKeys) => {
  const keys = Object.keys(data);
  const isStyleFormat = keys.length > 0 && keys.every((k) => STYLE_KEY_RE.test(k));
  return isStyleFormat ? { ...data } : { [styleKey(findFreeStyleNumber(existingKeys))]: data };
};

// アラート用に Style の連番を～で省略
export const formatKeyRanges = (keys) => {
  const nums = keys.map((k) => (STYLE_KEY_RE.test(k) ? styleNumber(k) : null));
  const groups = [];
  let i = 0;

  while (i < keys.length) {
    if (nums[i] === null) {
      groups.push(keys[i++]);
      continue;
    }

    let j = i + 1;
    while (j < keys.length && nums[j] === nums[j - 1] + 1) j++;

    const len = j - i;
    if (len === 1) groups.push(keys[i]);
    else if (len === 2) groups.push(`${keys[i]}, ${keys[j - 1]}`);
    else groups.push(`${keys[i]}～${keys[j - 1]}`);
    i = j;
  }

  return groups.join(', ');
};

// 連番の区切り
const RANGE_SEP = '[~～-]';
const RESTORE_TOKEN = `\\d+(?:${RANGE_SEP}\\d+)?`;
const RESTORE_RE = new RegExp(`^${RESTORE_TOKEN}(?:[\\s,]+${RESTORE_TOKEN})*$`);
const MAX_RANGE_SIZE = 1000; // 打ち間違い（1-99999999 など）で固まらないための上限

// 復元キーワード: "all" または Style番号（"3" / "1,3" / "1 3" / 連番 "1~8" "1-8"、組み合わせ可 "1~3,5"）
// 該当しなければ null
export const parseRestoreKeyword = (text) => {
  const keyword = text.toLowerCase().replace(new RegExp(`\\s*(${RANGE_SEP})\\s*`, 'g'), '$1');
  if (keyword === 'all') return 'all';
  if (!RESTORE_RE.test(keyword)) return null;

  const numbers = new Set();
  for (const token of keyword.split(/[\s,]+/)) {
    const [from, to = from] = token.split(new RegExp(RANGE_SEP)).map((n) => parseInt(n, 10));
    const [min, max] = from <= to ? [from, to] : [to, from];
    if (max - min >= MAX_RANGE_SIZE) return null;
    for (let n = min; n <= max; n++) numbers.add(n);
  }
  return [...numbers].map(styleKey);
};

// Style の番号だけを連番で省略して並べる（例: "1~3, 5, 7~9"）。parseRestoreKeyword にそのまま渡せる形式
export const formatStyleNumbers = (keys) => {
  const nums = [...new Set(keys.filter((k) => STYLE_KEY_RE.test(k)).map(styleNumber))].sort((a, b) => a - b);
  const groups = [];
  let i = 0;

  while (i < nums.length) {
    let j = i + 1;
    while (j < nums.length && nums[j] === nums[j - 1] + 1) j++;

    const len = j - i;
    if (len === 1) groups.push(`${nums[i]}`);
    else if (len === 2) groups.push(`${nums[i]}, ${nums[j - 1]}`);
    else groups.push(`${nums[i]}~${nums[j - 1]}`);
    i = j;
  }

  return groups.join(', ');
};

/* ===== _base の抽出 / 展開 ===== */

const EXCLUDE_BASE_KEYS = new Set(['color', 'backgroundColor']);

// 値の最頻値（JSON文字列）と出現回数。同数なら JSON 文字列が長い方を優先（values に undefined は含めない）
export const findMostFrequent = (values) => {
  const counts = new Map();
  for (const v of values) {
    const k = JSON.stringify(v);
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  let bestKey = null;
  let bestCount = 0;
  for (const [k, c] of counts) {
    if (c > bestCount || (c === bestCount && bestKey !== null && k.length > bestKey.length)) {
      bestCount = c;
      bestKey = k;
    }
  }
  return { json: bestKey, count: bestCount };
};

// 2回以上出現する最頻値を返す。なければ undefined（undefined の要素は数えない）
const findCommonValue = (values) => {
  const { json, count } = findMostFrequent(values.filter((v) => v !== undefined));
  return count >= 2 ? JSON.parse(json) : undefined;
};

// 各キーの最頻値（2回以上出現）を base にする
// オブジェクト（scrollSettings / searchConfigs）は1段下のプロパティごとに判定する（diffFromBase と同じ深さ）
// そのキーを持たない Style は数えない（展開時には base の値が補われる）
export const buildBase = (entries) => {
  const base = {};
  for (const key of Object.keys(entries[0][1])) {
    if (EXCLUDE_BASE_KEYS.has(key)) continue;
    const values = entries.map(([, style]) => style[key]);
    const objects = values.filter(isPlainObject);
    const nestedKeys = [...new Set(objects.flatMap((o) => Object.keys(o)))];
    const nested = Object.fromEntries(
      nestedKeys
        .map((k) => [k, findCommonValue(objects.map((o) => o[k]))])
        .filter(([, v]) => v !== undefined)
    );
    // 共通プロパティがなければ値全体で判定する（null が多数の場合など）
    const common = Object.keys(nested).length > 0 ? nested : findCommonValue(values);
    if (common !== undefined) base[key] = common;
  }
  return base;
};

// base との差分のみを残す（オブジェクトはネストして比較、配列・プリミティブはそのまま比較）
export const diffFromBase = (style, base) => {
  const diff = {};
  for (const [k, v] of Object.entries(style)) {
    const baseVal = base[k];
    if (isPlainObject(v) && isPlainObject(baseVal)) {
      const nestedDiff = Object.fromEntries(
        Object.entries(v).filter(([nk, nv]) => !deepEqual(baseVal[nk], nv))
      );
      if (Object.keys(nestedDiff).length > 0) diff[k] = nestedDiff;
    } else if (!deepEqual(baseVal, v)) {
      diff[k] = v;
    }
  }
  return diff;
};

export const expandBase = (compressed) => {
  const { _base, ...styles } = compressed;
  if (!_base) return compressed;
  return Object.fromEntries(
    Object.entries(styles).map(([name, diff]) => [name, mergeDeep(_base, diff)])
  );
};

export const extractBase = (styles) => {
  const entries = Object.entries(expandBase(styles)).filter(([k]) => k !== '_base');
  if (entries.length === 0) return {};

  const base = buildBase(entries);
  const diffStyles = Object.fromEntries(
    entries.map(([name, style]) => [name, diffFromBase(style, base)])
  );
  return { _base: base, ...diffStyles };
};

// テキストが _base 付きJSONなら展開した文字列を返す。それ以外はそのまま返す
export const expandBaseInText = (text) => {
  try {
    const parsed = JSON.parse(text);
    return isPlainObject(parsed) && '_base' in parsed
      ? JSON.stringify(expandBase(parsed))
      : text;
  } catch {
    return text;
  }
};

/* ===== JSON の検証 ===== */

export const findInvalidKeys = (obj, validSet, path) =>
  Object.keys(obj)
    .filter((k) => !validSet.has(k))
    .map((k) => `${path} > "${k}"`);

export const validateStyleObject = (obj, path, validKeys) => {
  const invalid = findInvalidKeys(obj, validKeys.root, path);

  // null は「未設定」の意味なので、どの項目でも許可する
  if ('scrollSettings' in obj && obj.scrollSettings !== null) {
    const settings = obj.scrollSettings;
    if (isPlainObject(settings)) {
      invalid.push(...findInvalidKeys(settings, validKeys.scrollSettings, `${path} > scrollSettings`));
    } else {
      invalid.push(`${path} > scrollSettings (not an object)`);
    }
  }

  if ('searchConfigs' in obj && obj.searchConfigs !== null) {
    const configs = obj.searchConfigs;
    const configsPath = `${path} > searchConfigs`;
    if (isPlainObject(configs)) {
      invalid.push(...findInvalidKeys(configs, validKeys.searchConfigs, configsPath));
      Object.entries(configs).forEach(([k, v]) => {
        if (!validKeys.searchConfigs.has(k) || v === null) return;
        if (!Array.isArray(v)) {
          invalid.push(`${configsPath} > ${k} (not an array)`);
          return;
        }
        v.forEach((item, i) => {
          if (typeof item !== 'string') invalid.push(`${configsPath} > ${k}[${i}] (not a string)`);
        });
      });
    } else {
      invalid.push(`${configsPath} (not an object)`);
    }
  }

  return invalid;
};

// 不正なキーや構造エラーを収集する
export const collectInvalidKeys = (obj, validKeys) => {
  const keys = Object.keys(obj);

  // Style形式と判断する条件：Styleキーが1つ以上あり、rootの有効キーに一つも一致しない
  const looksLikeStyleFormat =
    keys.some((k) => STYLE_KEY_RE.test(k)) && !keys.some((k) => validKeys.root.has(k));

  if (!looksLikeStyleFormat) return validateStyleObject(obj, 'root', validKeys);

  return keys.flatMap((key) => {
    // Styl1 のようなタイポ → 不正なStyleキーとして報告
    if (!STYLE_KEY_RE.test(key)) return [`root > "${key}"`];
    const val = obj[key];
    return isPlainObject(val) ? validateStyleObject(val, key, validKeys) : [`${key} (not an object)`];
  });
};

export const normalizeJSONString = (text) =>
  text
    .replace(/\u00A0/g, ' ')               // NBSP → 半角スペース
    .replace(/[\u200B-\u200D\uFEFF]/g, '') // ゼロ幅文字除去
    .replace(/\r\n?/g, '\n');              // 改行コード統一

// validKeys: { root, scrollSettings, searchConfigs }（各 Set）
// 戻り値: { data } または { error }
export const validateAndParseJSON = (jsonText, validKeys) => {
  if (!jsonText) return { error: 'JSONデータを入力してください' };

  let parsed;
  try {
    parsed = JSON.parse(normalizeJSONString(jsonText));
  } catch (e) {
    return { error: `JSONの解析に失敗しました:\n${e.message}` };
  }

  if (!isPlainObject(parsed)) return { error: 'JSONの形式が正しくありません' };

  const invalidKeys = collectInvalidKeys(parsed, validKeys);
  if (invalidKeys.length > 0) {
    return { error: `不正なキーが含まれています:\n${invalidKeys.join('\n')}` };
  }

  return { data: parsed };
};

/* ===== キーの補完・並び替え ===== */

// キーの並びを validKeys の順にそろえる。validKeys にないキーは末尾にそのまま残す
// fillNull が true なら、無いキーを null で補う
const arrangeKeys = (style, validKeys, fillNull) => {
  if (!isPlainObject(style)) return style;

  const arrange = (obj, keys) => ({
    ...Object.fromEntries(
      [...keys].filter((k) => fillNull || k in obj).map((k) => [k, fillNull ? (obj[k] ?? null) : obj[k]])
    ),
    ...Object.fromEntries(Object.entries(obj).filter(([k]) => !keys.has(k))),
  });

  // 入れ子（scrollSettings / searchConfigs）の中も同じように扱う
  const result = arrange(style, validKeys.root);
  for (const [key, keys] of Object.entries(validKeys)) {
    if (key !== 'root' && isPlainObject(result[key])) result[key] = arrange(result[key], keys);
  }
  return result;
};

// 保存する Style に無いキーを null で補う（null は「未設定」の意味で、適用時は何もしない）
// キーの並びは validKeys の順にそろえる
export const fillMissingKeys = (style, validKeys) => arrangeKeys(style, validKeys, true);

// Style のキーの並びを validKeys の順にそろえる（キーは補わない）
export const sortStyleKeys = (style, validKeys) => arrangeKeys(style, validKeys, false);

/* ===== 検索メニュー設定 ===== */

export const DEFAULT_SEARCH_ENGINE = 'https://www.google.com/search?q=';

// 実行時の searchConfigs は列ごとの配列: { label: [...], query: [...], side: [...], offsetY: [...], engine: [...] }
// label の個数が行数。label が文字列でない行は捨て、他の列が足りない・不正な値はデフォルトで補う
export const normalizeSearchConfigs = (configs) => {
  const column = (key) => (Array.isArray(configs[key]) ? configs[key] : []);
  const [labels, queries, sides, offsets, engines] =
    ['label', 'query', 'side', 'offsetY', 'engine'].map(column);

  const result = { label: [], query: [], side: [], offsetY: [], engine: [] };
  labels.forEach((label, i) => {
    if (typeof label !== 'string') return;
    result.label.push(label);
    result.query.push(typeof queries[i] === 'string' ? queries[i] : '');
    result.side.push(sides[i] === 'right' ? 'right' : 'left');
    result.offsetY.push(Number.isFinite(Number(offsets[i])) ? Number(offsets[i]) : 0);
    result.engine.push(typeof engines[i] === 'string' ? engines[i] : DEFAULT_SEARCH_ENGINE);
  });
  return result;
};

// この label を持つ入力欄（query が空）は、検索ではなく栞の保存に使う
export const BOOKMARK_LABEL = '栞をはさむ';

export const getDefaultSearchConfigs = () => normalizeSearchConfigs({
  label: ['日本語訳', '自由検索', BOOKMARK_LABEL, 'とは？', 'どこ？', 'だれ？'],
  query: ['日本語訳', '', '',  '意味 読み方', 'どこ', 'だれ'],
  side: ['left', 'left', 'left', 'right', 'right', 'right'],
  offsetY: [0, 40, 80, 0, 40, 80],
});

// 選択範囲の下端からメニュー下端までの距離（1文字選択 / 2文字以上を順方向に選択）
const MENU_GAP_SINGLE_CHAR = 40;
const MENU_GAP_FORWARD = 80;

// 選択メニューの表示位置（ページ座標）を返す
//   rect: 選択範囲の矩形（ビューポート座標）  centerX: 本文の中央X（ビューポート座標）
//   spacing: 本文中央からメニューまでの左右の距離  size: メニューの { width, height }
//   scroll: { x, y }
export const computeMenuPosition = ({ rect, centerX, spacing, size, side, offsetY, textLength, direction, scroll }) => {
  const left = side === 'right' ? centerX + spacing : centerX - spacing - size.width;

  const isSingleChar = textLength === 1;
  const top =
    isSingleChar || direction === 'forward'
      ? rect.bottom - size.height - (isSingleChar ? MENU_GAP_SINGLE_CHAR : MENU_GAP_FORWARD)
      : rect.top;

  return { left: left + scroll.x, top: top + offsetY + scroll.y };
};

// 保存・JSON用の形式。関連する2項目を「:」でつなぎ、engine だけは単独で持つ
//   { "label:query": ["何者:何者", ...], "side:offsetY": ["left:0", ...], "engine": ["https://...", ...] }
// 区切りは最初の「:」だけ（query は site: など「:」を含んでよい。label は「:」を含められない）
const SEARCH_CONFIG_SEP = ':';
const KEY_LABEL_QUERY = 'label:query';
const KEY_SIDE_OFFSET_Y = 'side:offsetY';
const KEY_ENGINE = 'engine';
export const SEARCH_CONFIG_KEYS = [KEY_LABEL_QUERY, KEY_SIDE_OFFSET_Y, KEY_ENGINE];

// "a:b" → ["a", "b"]。「:」がなければ ["a", undefined]、文字列でなければ [undefined, undefined]
const splitSearchConfigPair = (value) => {
  if (typeof value !== 'string') return [undefined, undefined];
  const i = value.indexOf(SEARCH_CONFIG_SEP);
  return i === -1 ? [value, undefined] : [value.slice(0, i), value.slice(i + 1)];
};

// 保存・JSON用の形式 → 実行時の列ごとの配列（normalizeSearchConfigs の戻り値の形）
export const parseSearchConfigs = (raw) => {
  const column = (key) => (Array.isArray(raw[key]) ? raw[key] : []);
  const labelQuery = column(KEY_LABEL_QUERY).map(splitSearchConfigPair);
  const sideOffsetY = column(KEY_SIDE_OFFSET_Y).map(splitSearchConfigPair);

  return normalizeSearchConfigs({
    label: labelQuery.map(([label]) => label),
    query: labelQuery.map(([, query]) => query),
    side: sideOffsetY.map(([side]) => side),
    offsetY: sideOffsetY.map(([, offsetY]) => offsetY),
    engine: column(KEY_ENGINE),
  });
};

// 実行時の列ごとの配列 → 保存・JSON用の形式（parseSearchConfigs の逆）
export const serializeSearchConfigs = ({ label, query, side, offsetY, engine }) => ({
  [KEY_LABEL_QUERY]: label.map((v, i) => `${v}${SEARCH_CONFIG_SEP}${query[i]}`),
  [KEY_SIDE_OFFSET_Y]: side.map((v, i) => `${v}${SEARCH_CONFIG_SEP}${offsetY[i]}`),
  [KEY_ENGINE]: [...engine],
});
