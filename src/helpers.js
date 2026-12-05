// 汎用ヘルパー置き場
// DOM・乱数・storage・clipboard などに依存してよいが、novel-window.js の状態・定数・要素IDは参照しない
// （純粋関数は pure.js）。window / document はこのファイルでは直接使う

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

/* ===== 入力 ===== */

// 数値入力の入力制御をまとめる関数
// ・範囲は input 要素の min / max 属性から取得（属性がなければ制限なし）
// ・入力中に範囲外になったらクランプ
// ・空欄・入力途中(NaN)は何もせず、blur時に直前の有効値へ戻す
// ・戻り値: { getValue: 直前の有効値を返す, unbind: リスナー解除 }
export function bindNumberInput(input, { integer = false, isValid, onValid, afterUpdate } = {}) {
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
    if (Number.isNaN(parse(input.value))) {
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

export async function copyToClipboard(button, text, labels = { default: 'Copy', success: 'Copied!' }) {
  if (button.dataset.copying) return;
  try {
    button.dataset.copying = 'true';
    await window.navigator.clipboard.writeText(text);
    button.textContent = labels.success;
    setTimeout(() => {
      button.textContent = labels.default;
      delete button.dataset.copying;
    }, 1500);
  } catch (err) {
    console.error('コピーに失敗しました:', err);
    alert('コピーに失敗しました: ' + err);
    delete button.dataset.copying;
  }
}

export function flashText(btn, message, label) {
  if (btn.dataset.flashing) return;
  btn.dataset.flashing = 'true';
  btn.textContent = message;
  setTimeout(() => {
    btn.textContent = label;
    delete btn.dataset.flashing;
  }, 1500);
}

/* ===== その他 ===== */

// Storage 操作を実行し、失敗時は警告ログだけ出す（プライベートモード等で例外になるため）
export function tryStorage(action, fn) {
  try {
    fn();
  } catch (err) {
    console.warn(`Storage: ${action}に失敗:`, err);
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
