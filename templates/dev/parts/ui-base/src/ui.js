// 窓と知らせの動き。見た目は ui.css。

/** 窓を開く。暗い所を押しても閉じる。閉じると、開く前に押したボタンへ焦点が戻る */
export function openDialog(dialog) {
  if (dialog.open) return;
  dialog.onclick = (event) => {
    // dialog の余白は 0 にしてあるので、dialog 自身が押されるのは中身の外（暗い所）だけ
    if (event.target === dialog) dialog.close();
  };
  dialog.showModal();
  // 上下に動く所は、キーボードでも動かせるように焦点を当てられるようにする
  const body = dialog.querySelector('.dialog-body');
  if (body && body.scrollHeight > body.clientHeight) body.tabIndex = 0;
}

function findTopDialog() {
  return [...document.querySelectorAll('dialog[open]')].findLast((dialog) => dialog.matches(':modal'));
}

/** 一番手前の窓を閉じる。閉じたら true。Android の戻るボタン（setupNativeApp の onBack）にそのまま渡せる */
export function closeTopDialog() {
  const top = findTopDialog();
  if (!top) return false;
  top.close();
  return true;
}

let hideTimer;

/**
 * 手を止めずに知らせる。消した直後の「元に戻す」にも使う。
 * action があるときは、押す前に消えないよう長く出す。
 * @param {string} text
 * @param {{ action?: { label: string, run: () => void }, durationMs?: number }} [options]
 */
export function showNotice(text, { action, durationMs = action ? 10_000 : 4_000 } = {}) {
  let notice = document.querySelector('.notice');
  if (!notice) {
    notice = document.createElement('div');
    notice.className = 'notice';
    notice.popover = 'manual';
    notice.setAttribute('role', 'status');
  }
  clearTimeout(hideTimer);
  // 窓が開いている間、窓の外の物は押せない。知らせのボタンを押せるよう、窓の中に入れる
  (findTopDialog() ?? document.body).append(notice);
  if (notice.matches(':popover-open')) notice.hidePopover();
  notice.showPopover();
  const message = document.createElement('span');
  message.textContent = text;
  notice.replaceChildren(message);
  const hide = () => { if (notice.matches(':popover-open')) notice.hidePopover(); };
  if (action) {
    const button = document.createElement('button');
    button.className = 'button';
    button.textContent = action.label;
    button.onclick = () => { hide(); action.run(); };
    notice.append(button);
  }
  hideTimer = setTimeout(hide, durationMs);
}
