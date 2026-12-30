/**
 * ブラウザの中で動く。今見えている画面の、はみ出し・欠け・重なりを文の一覧で返す。
 * わざとはみ出させる飾りには data-allow-overflow を付ける。
 */
export function findLayoutProblems() {
  const problems = [];
  const layers = document.querySelectorAll('dialog[open], [aria-modal="true"]');
  // 窓が開いている間は、後ろの画面が隠れているのが正しい
  const scope = [...layers].filter((layer) => layer.checkVisibility()).at(-1) ?? document.body;

  const describe = (element) => {
    const mark = element.id ? `#${element.id}` : element.classList[0] ? `.${element.classList[0]}` : '';
    const text = (element.getAttribute('aria-label') ?? element.textContent).trim().replace(/\s+/g, ' ').slice(0, 20);
    return `<${element.localName}${mark}>「${text}」`;
  };
  const isInsideScroller = (element) => {
    for (let parent = element.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
      if (/auto|scroll/.test(getComputedStyle(parent).overflowX) && parent.scrollWidth > parent.clientWidth) return true;
    }
    return false;
  };

  const pageOverflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
  if (pageOverflow > 0) problems.push(`画面が横に ${pageOverflow}px はみ出す`);

  if (scope !== document.body) {
    const { left, right, top, bottom } = scope.getBoundingClientRect();
    if (left < -1 || right > innerWidth + 1 || top < -1 || bottom > innerHeight + 1) problems.push(`開いた窓 ${describe(scope)} が画面からはみ出す`);
  }

  for (const element of scope.querySelectorAll('*')) {
    if (!element.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || element.closest('[data-allow-overflow], [inert], svg *')) continue;
    const style = getComputedStyle(element);
    const box = element.getBoundingClientRect();
    if (box.width <= 1 || box.height <= 1) continue;
    const hasOwnText = [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.data.trim());
    const isControl = element.matches('button, a[href], input, select, textarea, [role="button"]');
    if (!hasOwnText && !isControl) continue;

    if ((box.left < -1 || box.right > innerWidth + 1) && !isInsideScroller(element)) problems.push(`${describe(element)} が左右にはみ出す`);
    const clipsX = /hidden|clip/.test(style.overflowX) && element.scrollWidth > element.clientWidth + 1 && style.textOverflow !== 'ellipsis';
    const clipsY = /hidden|clip/.test(style.overflowY) && element.scrollHeight > element.clientHeight + 1 && style.webkitLineClamp === 'none';
    if (hasOwnText && (clipsX || clipsY)) problems.push(`${describe(element)} の文字が欠ける`);

    if (isControl && !element.matches(':disabled') && style.pointerEvents !== 'none') {
      element.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
      const { left, right, top, bottom } = element.getBoundingClientRect();
      const [x, y] = [(left + right) / 2, (top + bottom) / 2];
      const front = document.elementFromPoint(x, y);
      if (!front) problems.push(`${describe(element)} が画面の外にあって押せない`);
      else if (!element.contains(front) && !front.contains(element) && !front.closest('label')?.contains(element)) problems.push(`${describe(element)} が ${describe(front)} に隠れて押せない`);
    }
  }
  return [...new Set(problems)];
}
