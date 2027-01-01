import { loadBookmarks, deleteBookmark, prepareViewer } from './bookmark-store.js';
import { version } from '../package.json';

const VIEWER_FILE = `viewer-${version}.html`;

const listEl = document.getElementById('bookmarkList');
const emptyMessage = document.getElementById('emptyMessage');
const itemTpl = document.getElementById('bookmarkTemplate');

function openBookmark(bookmark) {
  const ready = prepareViewer(bookmark, {
    onOtherError: () => alert('この栞を開けませんでした'),
  });
  if (ready) location.href = VIEWER_FILE;
}

function removeBookmark({ id, text, memo }) {
  const name = memo || text?.trim(); // 空白だけの栞は、メモがなければ名前なし
  if (!confirm(name ? `${name} を削除しますか?` : 'この栞を削除しますか?')) return;
  if (!deleteBookmark(id)) alert('削除できませんでした');
  renderList();
}

function createItem(bookmark) {
  const item = itemTpl.content.firstElementChild.cloneNode(true);
  // 保存内容は HTML として解釈させない
  const textEl = item.querySelector('.text');
  if (bookmark.text?.trim()) textEl.textContent = bookmark.text;
  else textEl.remove(); // 空白だけの選択で保存した栞は、本文を表示しない
  item.querySelector('.memo').textContent = bookmark.memo;
  item.querySelector('.meta').textContent =
    `${new Date(bookmark.createdAt).toLocaleDateString('ja-JP')}\n${bookmark.pageIndex + 1}ページ目`;
  item.querySelector('.open').addEventListener('click', () => openBookmark(bookmark));
  item.querySelector('.delete').addEventListener('click', () => removeBookmark(bookmark));
  return item;
}

// 新しい順に並べる
function renderList() {
  const bookmarks = loadBookmarks().reverse();
  listEl.replaceChildren(...bookmarks.map(createItem));
  emptyMessage.hidden = bookmarks.length > 0;
}

// pageshow は初回表示と「戻る」での復元、storage は別のタブでの変更
window.addEventListener('pageshow', renderList);
window.addEventListener('storage', renderList);
