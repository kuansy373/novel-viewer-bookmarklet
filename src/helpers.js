// 汎用ヘルパー置き場
// DOM・乱数・storage・clipboard などに依存してよいが、viewer.js / bookmarklet.js の状態・定数・要素IDは参照しない
// （純粋関数は pure.js）

/* ===== DOM・レイアウト ===== */

// 描画後にレイアウトが確定してから実行する（rAFを2回待つ）
export function afterNextPaint(fn) {
  window.requestAnimationFrame(() => {
    window.requestAnimationFrame(fn);
  });
}

function disableBodyScroll() {
  document.body.style.overflow = 'hidden';
  document.documentElement.style.overflow = 'hidden';
}

function enableBodyScroll() {
  document.body.style.overflow = '';
  document.documentElement.style.overflow = '';
}

function createListeners() {
  const ac = new AbortController();
  return {
    on: (el, type, fn) => el.addEventListener(type, fn, { signal: ac.signal }),
    off: () => ac.abort(),
  };
}

export function createOverlay(el, { onClose, onCancel } = {}) {
  let listeners = null;

  function close() {
    if (!listeners) return;
    const { off } = listeners;
    listeners = null;
    el.style.display = 'none';
    enableBodyScroll();
    off();
    if (onClose) onClose();
  }

  function cancel() {
    if (!listeners) return;
    close();
    if (onCancel) onCancel();
  }

  function open() {
    if (listeners) close();
    listeners = createListeners();
    disableBodyScroll();
    el.style.display = 'flex';
    listeners.on(el, 'click', (e) => {
      if (e.target === el) cancel();
    });
    el.focus();
  }

  // open() 後に登録したリスナーは close() で自動解除される
  function on(target, type, fn) {
    listeners.on(target, type, fn);
  }

  return { open, close, cancel, on, isOpen: () => listeners !== null };
}

export function makeDraggable(dragHandle, dragTarget, dragDoc, onDragEnd) {
  let isDragging = false;
  let offsetX = 0;
  let offsetY = 0;

  // マウス・タッチ共通の位置更新
  const moveTo = (x, y) => {
    dragTarget.style.setProperty('left',   x - offsetX + 'px', 'important');
    dragTarget.style.setProperty('top',    y - offsetY + 'px', 'important');
    dragTarget.style.setProperty('right',  'auto', 'important');
    dragTarget.style.setProperty('bottom', 'auto', 'important');
  };

  const onMouseMove = e => {
    if (!isDragging) return;
    moveTo(e.clientX, e.clientY);
  };

  const onTouchMove = e => {
    if (!isDragging || e.touches.length !== 1) return;
    const touch = e.touches[0];
    moveTo(touch.clientX, touch.clientY);
    e.preventDefault();
  };

  // endEvents を配列にして、touchend / touchcancel を同じハンドラで扱う
  const makeDragEndHandler = (moveEvent, moveHandler, endEvents) => {
    const handler = () => {
      isDragging = false;
      if (onDragEnd) onDragEnd(
        dragTarget.style.getPropertyValue('left'),
        dragTarget.style.getPropertyValue('top')
      );
      dragDoc.removeEventListener(moveEvent, moveHandler);
      endEvents.forEach(ev => dragDoc.removeEventListener(ev, handler));
    };
    return handler;
  };

  const onMouseUp  = makeDragEndHandler('mousemove', onMouseMove, ['mouseup']);
  const onTouchEnd = makeDragEndHandler('touchmove',  onTouchMove, ['touchend', 'touchcancel']);

  dragHandle.addEventListener('mousedown', e => {
    isDragging = true;

    const rect = dragTarget.getBoundingClientRect();
    offsetX = e.clientX - rect.left;
    offsetY = e.clientY - rect.top;

    dragDoc.addEventListener('mousemove', onMouseMove);
    dragDoc.addEventListener('mouseup', onMouseUp);

    e.preventDefault();
  });

  dragHandle.addEventListener('touchstart', e => {
    if (e.touches.length !== 1) return;

    const touch = e.touches[0];
    const rect = dragTarget.getBoundingClientRect();

    offsetX = touch.clientX - rect.left;
    offsetY = touch.clientY - rect.top;

    isDragging = true;

    dragDoc.addEventListener('touchmove', onTouchMove, { passive: false });
    dragDoc.addEventListener('touchend', onTouchEnd);
    dragDoc.addEventListener('touchcancel', onTouchEnd);

    e.preventDefault();
  }, { passive: false });
}

/* ===== 入力 ===== */

// 数値入力の入力制御をまとめる関数
// ・範囲は input 要素の min / max 属性から取得（属性がなければ制限なし）
// ・入力中に範囲外になったらクランプ
// ・空欄・入力途中(NaN)は何もせず、blur時に直前の有効値へ戻す
// ・戻り値: { getValue: 直前の有効値を返す, unbind: リスナー解除 }
export function bindNumberInput(input, { integer = false, isValid, onValid, afterUpdate, restoreOnBlur = true } = {}) {
  const parse = integer ? (s) => parseInt(s, 10) : parseFloat;
  let lastValidValue = parse(input.value);

  function handleInput() {
    const raw = input.value;
    const num = parse(raw);

    if (Number.isNaN(num)) {
      afterUpdate?.();
      return;
    }

    const min = input.min !== '' ? Number(input.min) : -Infinity;
    const max = input.max !== '' ? Number(input.max) : Infinity;
    const clamped = Math.min(max, Math.max(min, num));

    if (isValid && !isValid(clamped)) {
      input.value = lastValidValue;
    } else {
      lastValidValue = clamped;
      if (clamped !== num || (integer && String(clamped) !== raw)) {
        input.value = clamped;
      }
      onValid?.(clamped);
    }
    afterUpdate?.();
  }

  function handleBlur() {
    if (restoreOnBlur && Number.isNaN(parse(input.value))) {
      input.value = lastValidValue;
      afterUpdate?.();
    }
  }

  input.addEventListener('input', handleInput);
  input.addEventListener('blur', handleBlur);

  return {
    getValue: () => lastValidValue,
    unbind: () => {
      input.removeEventListener('input', handleInput);
      input.removeEventListener('blur', handleBlur);
    },
  };
}

export function adjustInputWidth(input) {
  const digits = input.value.length || 1;
  input.style.width = `${digits + 2}ch`;
}

/* ===== ボタン・クリップボード ===== */

const flashing = new WeakMap();

export function flashBtnText(btn, message, { className, duration = 1500 } = {}) {
  if (flashing.has(btn)) return;
  flashing.set(btn, btn.textContent);
  btn.textContent = message;
  if (className) btn.classList.add(className);
  setTimeout(() => {
    btn.textContent = flashing.get(btn);
    if (className) btn.classList.remove(className);
    flashing.delete(btn);
  }, duration);
}

export async function copyToClipboard(btn, text, successLabel) {
  try {
    await window.navigator.clipboard.writeText(text);
    flashBtnText(btn, successLabel);
  } catch (err) {
    alert(err);
  }
}

/* ===== その他 ===== */

// Storage の読み込み・削除などを実行する。ストレージの無効化などで例外になりうるので、
// 失敗しても例外は投げず、警告ログを出して false を返す（成功なら true）
export function tryStorageAccess(fn) {
  try {
    fn();
    return true;
  } catch (err) {
    console.warn('Storage:', err);
    return false;
  }
}

// Storage への保存を実行する。戻り値と警告ログは tryStorageAccess と同じ。
// 容量超過のときは alert でユーザーに伝え、それ以外の失敗では onOtherError を呼ぶ（alert の二重表示を防ぐ）
export function trySaveToStorage(fn, { storageName, itemName, onOtherError }) {
  try {
    fn();
    return true;
  } catch (err) {
    console.warn('Storage:', err);
    if (err?.name === 'QuotaExceededError') {
      alert(`${storageName} の容量超過により ${itemName} の保存に失敗しました`);
    } else {
      onOtherError?.();
    }
    return false;
  }
}

export function getRandomHSL() {
  return {
    h: Math.floor(Math.random() * 360),
    s: Math.floor(Math.random() * 101),
    l: Math.floor(Math.random() * 101)
  };
}

export function getSelectionDirection(sel) {
  if (sel.anchorNode === sel.focusNode) {
    return sel.anchorOffset <= sel.focusOffset ? 'forward' : 'backward';
  }

  const pos = sel.anchorNode.compareDocumentPosition(sel.focusNode);

  return (pos & Node.DOCUMENT_POSITION_FOLLOWING) ? 'forward' : 'backward';
}
