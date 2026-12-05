// 純粋関数置き場
// DOM・グローバル状態・乱数・時刻に依存しない関数だけを置く（どこから使うかは問わない）

import { parseTag } from './shared.js';

/* ===== HTML ===== */

// 縦に長い長文要素の自動スクロール負荷軽減のためのspan分割関数
// タグ内<>とエンティティ内&;は避ける
export function chunkHTMLSafe(html, chunkSize) {
  const chunks = [];
  const len = html.length;
  let i = 0, last = 0, count = 0, rubyDepth = 0;

  while (i < len) {

    if (html.charCodeAt(i) === 60) { // '<'
      const tag = parseTag(html, i);
      if (!tag) {
        i = len;
        break;
      }
      if (tag.name === 'ruby') {
        rubyDepth += tag.isClosing ? -1 : 1;
        rubyDepth = Math.max(0, rubyDepth);
      }
      i = tag.end + 1;
      continue;
    }

    if (html.charCodeAt(i) === 38) { // '&'
      const semi = html.indexOf(';', i + 1);
      i = semi !== -1 ? semi + 1 : len;
    } else {
      i++;
    }

    count++;
    if (count >= chunkSize && rubyDepth === 0) {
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

// 値の最頻値（JSON文字列）と出現回数。同数なら JSON 文字列が長い方を優先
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

// 各キーの最頻値（2回以上出現）を base にする
export const buildBase = (entries) => {
  const base = {};
  for (const key of Object.keys(entries[0][1])) {
    if (EXCLUDE_BASE_KEYS.has(key)) continue;
    const { json, count } = findMostFrequent(entries.map(([, style]) => style[key]));
    if (count >= 2) base[key] = JSON.parse(json);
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

  if ('scrollSettings' in obj) {
    const settings = obj.scrollSettings;
    if (isPlainObject(settings)) {
      invalid.push(...findInvalidKeys(settings, validKeys.scrollSettings, `${path} > scrollSettings`));
    } else {
      invalid.push(`${path} > scrollSettings (not an object)`);
    }
  }

  if ('searchConfigs' in obj) {
    const configs = obj.searchConfigs;
    const configsPath = `${path} > searchConfigs`;
    if (isPlainObject(configs)) {
      invalid.push(...findInvalidKeys(configs, validKeys.searchConfigs, configsPath));
      Object.entries(configs).forEach(([k, v]) => {
        if (!validKeys.searchConfigs.has(k)) return;
        if (!Array.isArray(v)) {
          invalid.push(`${configsPath} > ${k} (not an array)`);
          return;
        }
        v.forEach((item, i) => {
          if (typeof item !== 'string') invalid.push(`${configsPath} > ${k}[${i}] (not a string)`);
        });
      });
    } else if (Array.isArray(configs)) {
      // TODO(旧形式移行): 旧形式（配列）の検証。移行期間が終わったら、この else if ブロックごと削除する
      configs.forEach((item, i) => {
        const itemPath = `${configsPath}[${i}]`;
        if (isPlainObject(item)) {
          invalid.push(...findInvalidKeys(item, LEGACY_SEARCH_CONFIG_KEY_SET, itemPath));
        } else {
          invalid.push(`${itemPath} (not an object)`);
        }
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

/* ===== 旧形式（searchConfigs が配列）の移行 =====
 * TODO(旧形式移行): 移行期間が終わったらこのセクションごと削除する
 * （novel-window.js の「旧形式移行」コメント付き呼び出しも削除）
 */

const LEGACY_SEARCH_CONFIG_KEYS = ['label', 'query', 'side', 'offsetY', 'engine'];
const LEGACY_SEARCH_CONFIG_KEY_SET = new Set(LEGACY_SEARCH_CONFIG_KEYS);

// 旧形式の配列 [{label, query, ...}, ...] を保存・JSON用の形式に変換する（label・query が文字列でない項目は捨てる）
const convertLegacySearchConfigs = (items) => {
  const valid = items.filter((item) => typeof item?.label === 'string' && typeof item?.query === 'string');
  // 欠けた項目はデフォルトで補う
  return serializeSearchConfigs(
    normalizeSearchConfigs(
      Object.fromEntries(LEGACY_SEARCH_CONFIG_KEYS.map((key) => [key, valid.map((item) => item[key])]))
    )
  );
};

// Styleのマップのうち、searchConfigs が旧形式のものがあるか
export const hasLegacySearchConfigs = (styleMap) =>
  Object.values(styleMap).some((style) => Array.isArray(style.searchConfigs));

// Styleのマップの searchConfigs を新形式に変換した新しいマップを返す（元は変更しない）
export const migrateLegacySearchConfigs = (styleMap) =>
  Object.fromEntries(
    Object.entries(styleMap).map(([name, style]) => [
      name,
      Array.isArray(style.searchConfigs)
        ? { ...style, searchConfigs: convertLegacySearchConfigs(style.searchConfigs) }
        : style,
    ])
  );
