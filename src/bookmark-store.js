// 栞と本文の保存（viewer.js と bookmarks.js で共有）
import { isPlainObject } from './pure.js';
import { tryStorageAccess, trySaveToStorage } from './helpers.js';

// viewer が再読み込み復帰に使う sessionStorage のキー。栞一覧から開くときもここに書く
export const NOVEL_DATA_KEY = 'nvl-vwr-bkmrklt:novelData';
export const NOVEL_POSITION_KEY = 'nvl-vwr-bkmrklt:novelPosition';

// localStorage のキー。本文は大きいので栞の一覧と分け、同じ本文は1つだけ保存する
const BOOKMARKS_KEY = 'nvl-vwr-bkmrklt:bookmarks';
const BOOK_KEY_PREFIX = 'nvl-vwr-bkmrklt:book:';

// 栞の一覧（保存した順）。読めなければ空
export function loadBookmarks() {
  try {
    const list = JSON.parse(window.localStorage.getItem(BOOKMARKS_KEY));
    return Array.isArray(list)
      ? list.filter((b) => isPlainObject(b) && typeof b.id === 'string' && typeof b.bookId === 'string')
      : [];
  } catch (err) {
    console.warn('Storage:', err);
    return [];
  }
}

function writeBookmarks(list) {
  window.localStorage.setItem(BOOKMARKS_KEY, JSON.stringify(list));
}

// 本文と栞を保存する。容量不足などで保存できなければ、何も残さずに false を返す
export function addBookmark(data, { text, memo, pageIndex, scrollRatio }) {
  let newBookKey = null; // 今回新しく書いた本文（失敗時に消す）
  const saved = trySaveToStorage(() => {
    const json = JSON.stringify(data);
    const list = loadBookmarks();
    const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    let bookId = list.find((b) => window.localStorage.getItem(BOOK_KEY_PREFIX + b.bookId) === json)?.bookId;

    if (!bookId) {
      bookId = id;
      window.localStorage.setItem(BOOK_KEY_PREFIX + bookId, json);
      newBookKey = BOOK_KEY_PREFIX + bookId;
    }

    writeBookmarks([...list, { id, bookId, text, memo, pageIndex, scrollRatio, createdAt: Date.now() }]);
  }, { storageName: 'localStorage', itemName: '栞' });

  if (!saved && newBookKey) window.localStorage.removeItem(newBookKey);
  return saved;
}

// 栞を削除し、どの栞からも使われなくなった本文も消す。成功なら true
export function deleteBookmark(id) {
  return tryStorageAccess(() => {
    const list = loadBookmarks();
    const target = list.find((b) => b.id === id);
    if (!target) return;

    const rest = list.filter((b) => b.id !== id);
    writeBookmarks(rest);
    if (!rest.some((b) => b.bookId === target.bookId)) {
      window.localStorage.removeItem(BOOK_KEY_PREFIX + target.bookId);
    }
  });
}

// 栞の本文と位置を、viewer の再読み込み復帰用の sessionStorage に書く。成功なら true
// onOtherError: 容量超過以外で失敗したときの通知
export function prepareViewer({ bookId, pageIndex, scrollRatio }, { onOtherError } = {}) {
  return trySaveToStorage(() => {
    const json = window.localStorage.getItem(BOOK_KEY_PREFIX + bookId);
    if (!json) throw new Error('本文がありません');
    window.sessionStorage.setItem(NOVEL_DATA_KEY, json);
    window.sessionStorage.setItem(NOVEL_POSITION_KEY, JSON.stringify({ pageIndex, scrollRatio }));
  }, { storageName: 'sessionStorage', itemName: '栞の本文', onOtherError });
}
