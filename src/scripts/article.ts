// 記事のページの動き: 目次の強調、コードのコピー、注釈の吹き出し、シェア

export {};

const prose = document.querySelector<HTMLElement>('.prose')!;

// クリップボードへの書き込みは、権限がないときや http で開いているときに失敗する
const copy = (text: string) =>
  navigator.clipboard.writeText(text).then(
    () => true,
    () => false,
  );

// --- 目次: いま読んでいる見出しを強調する
const tocLinks = [...document.querySelectorAll<HTMLAnchorElement>('.toc a')];
if (tocLinks.length) {
  const headings = tocLinks.map((a) => document.getElementById(decodeURIComponent(a.hash.slice(1)))!);
  const update = () => {
    // 画面の上端から少し下の線を越えた、最後の見出しが現在位置
    // 低い画面でも、目次のリンクで飛んだ先の見出し (上端から 4.5rem) を越えた扱いにする
    const line = Math.max(window.innerHeight * 0.25, 120);
    let current = 0;
    headings.forEach((h, i) => {
      if (h.getBoundingClientRect().top <= line) current = i;
    });
    // ページの末尾まで来たら、短い最後の節でも最後の見出しを現在位置にする
    if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2) current = headings.length - 1;
    tocLinks.forEach((a, i) => (i === current ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current')));
  };
  let queued = false;
  const onScroll = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      update();
    });
  };
  addEventListener('scroll', onScroll, { passive: true });
  addEventListener('resize', onScroll);
  update();
}

// --- コード: 右上にコピーのボタンを足す
const COPY_ICONS =
  '<svg class="copy-button__copy" viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/></svg>' +
  '<svg class="copy-button__done" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';
for (const pre of prose.querySelectorAll<HTMLPreElement>('pre')) {
  const wrapper = document.createElement('div');
  wrapper.className = 'code-block';
  pre.replaceWith(wrapper);
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'copy-button';
  button.setAttribute('aria-label', 'コードをコピー');
  button.innerHTML = COPY_ICONS;
  button.addEventListener('click', async () => {
    const copied = await copy(pre.querySelector('code')!.innerText);
    // 写せたときだけ、絵をチェックの印に替える。写せなかったときは、読み上げ用の説明で伝える
    if (copied) button.dataset.copied = '';
    button.setAttribute('aria-label', copied ? 'コピーしました' : 'コピーできませんでした');
    setTimeout(() => {
      delete button.dataset.copied;
      button.setAttribute('aria-label', 'コードをコピー');
    }, 2000);
  });
  wrapper.append(pre, button);
}

// --- 注釈: 番号にマウスを載せる、フォーカスする、タップすると、注釈の文章を出す
const popover = document.createElement('div');
popover.className = 'footnote-popover';
popover.setAttribute('role', 'tooltip');
popover.hidden = true;
document.body.append(popover);
let shownFor: HTMLElement | null = null;
let hideTimer: ReturnType<typeof setTimeout> | undefined;

function showFootnote(ref: HTMLAnchorElement) {
  clearTimeout(hideTimer);
  if (shownFor === ref) return;
  const note = document.getElementById(decodeURIComponent(ref.hash.slice(1)));
  if (!note) return;
  popover.innerHTML = note.innerHTML;
  popover.hidden = false;
  shownFor = ref;

  // 番号の下に出す。右端からはみ出す分は左へ寄せ、下に収まらなければ番号の上に出す
  const rect = ref.getBoundingClientRect();
  const margin = 16;
  const left = Math.max(margin, Math.min(rect.left, window.innerWidth - popover.offsetWidth - margin));
  // 番号との間隔 4px は、Material Design 3 のツールチップの指定
  const gap = 4;
  const below = rect.bottom + gap;
  const top = below + popover.offsetHeight > window.innerHeight ? rect.top - popover.offsetHeight - gap : below;
  popover.style.left = `${left + window.scrollX}px`;
  popover.style.top = `${top + window.scrollY}px`;
}

function hideFootnote() {
  popover.hidden = true;
  shownFor = null;
}

// マウスを番号から吹き出しへ移す間に消えないよう、少し待ってから消す
const hideSoon = () => (hideTimer = setTimeout(hideFootnote, 150));

for (const ref of prose.querySelectorAll<HTMLAnchorElement>('a[data-footnote-ref]')) {
  ref.addEventListener('mouseenter', () => showFootnote(ref));
  ref.addEventListener('mouseleave', hideSoon);
  ref.addEventListener('focus', () => showFootnote(ref));
  ref.addEventListener('blur', hideSoon);
  // タッチの端末では、タップで吹き出しを出し、ページ末尾へは飛ばない。
  // タップは focus を先に起こして吹き出しを出すので、ここで「出ていたら消す」をすると 1 回目で消えてしまう。
  // 消すのは、外側のタップと Esc
  ref.addEventListener('click', (event) => {
    if (!matchMedia('(hover: none)').matches) return;
    event.preventDefault();
    showFootnote(ref);
  });
}
popover.addEventListener('mouseenter', () => clearTimeout(hideTimer));
popover.addEventListener('mouseleave', hideSoon);

// --- シェア
const shareButton = document.querySelector<HTMLButtonElement>('.share__button')!;
const shareMenu = document.querySelector<HTMLElement>('.share__menu')!;
const copyItem = shareMenu.querySelector<HTMLButtonElement>('[data-share="copy"]')!;
const xItem = shareMenu.querySelector<HTMLAnchorElement>('[data-share="x"]')!;

const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]')!.href;
const title = document.querySelector('.article__header h1')!.textContent!;
xItem.href = `https://x.com/intent/post?${new URLSearchParams({ text: title, url: canonical })}`;

function setShareMenu(open: boolean) {
  shareMenu.hidden = !open;
  shareButton.setAttribute('aria-expanded', String(open));
}

shareButton.addEventListener('click', () => setShareMenu(shareMenu.hasAttribute('hidden')));
copyItem.addEventListener('click', async () => {
  copyItem.textContent = (await copy(canonical)) ? 'コピーしました' : 'コピーできませんでした';
  setTimeout(() => {
    copyItem.textContent = 'リンクをコピー';
    setShareMenu(false);
  }, 1200);
});
xItem.addEventListener('click', () => setShareMenu(false));

// --- 開いているものを、外側のクリックと Esc で閉じる
document.addEventListener('click', (event) => {
  const target = event.target as Node;
  if (!shareButton.contains(target) && !shareMenu.contains(target)) setShareMenu(false);
  if (shownFor && !shownFor.contains(target) && !popover.contains(target)) hideFootnote();
});
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  if (!shareMenu.hasAttribute('hidden')) {
    setShareMenu(false);
    shareButton.focus();
  }
  hideFootnote();
});
