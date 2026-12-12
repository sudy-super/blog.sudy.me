// 記事のページの動き: 目次の強調、注釈の吹き出し、シェア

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

// --- 目次の開閉: 高さをなめらかに変える (itsu.dev と同じ作り)。
// 開閉そのものは <details> がする。ここでは、押したときに標準の開閉を止め、高さの動きを付けてから開閉する
const toc = document.querySelector<HTMLDetailsElement>('details.toc');
if (toc) {
  const summary = toc.querySelector('summary')!;
  let running: Animation | null = null;
  // 行き先 (開くか閉じるか)。動きの途中は toc.open を開いた状態にしているので、そこからは読まない
  let opening = toc.open;
  summary.addEventListener('click', (event) => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    event.preventDefault();
    const from = toc.getBoundingClientRect().height;
    opening = !opening;
    running?.cancel();
    // 開いた高さを測るため、先に開く。閉じるときは「目次」の行の高さまで縮めてから閉じる
    toc.open = true;
    const to = opening ? toc.scrollHeight : summary.getBoundingClientRect().height;
    toc.style.overflow = 'hidden';
    running = toc.animate([{ height: `${from}px` }, { height: `${to}px` }], { duration: 240, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
    running.onfinish = () => {
      toc.open = opening;
      toc.style.overflow = '';
      running = null;
    };
  });
  // 動きを減らす設定のときは、<details> が自分で開閉する。行き先をそれに合わせる
  toc.addEventListener('toggle', () => {
    if (!running) opening = toc.open;
  });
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
  const below = rect.bottom + 8;
  const top = below + popover.offsetHeight > window.innerHeight ? rect.top - popover.offsetHeight - 8 : below;
  popover.style.left = `${left + window.scrollX}px`;
  popover.style.top = `${top + window.scrollY}px`;
}

function hideFootnote() {
  popover.hidden = true;
  shownFor = null;
}

// タッチの端末 (マウスを載せる操作がない) か
const touchOnly = () => matchMedia('(hover: none)').matches;

// マウスを番号から吹き出しへ移す間に消えないよう、少し待ってから消す。
// タッチの端末では、マウスが離れた・フォーカスが外れた、では消さない。iOS の Safari は、タップのあとに
// mouseleave や blur を送ってくることがあり、出したばかりの吹き出しが消えてしまう。消すのは、外側のタップと Esc
const hideSoon = () => {
  if (touchOnly()) return;
  hideTimer = setTimeout(hideFootnote, 150);
};

for (const ref of prose.querySelectorAll<HTMLAnchorElement>('a[data-footnote-ref]')) {
  ref.addEventListener('mouseenter', () => showFootnote(ref));
  ref.addEventListener('mouseleave', hideSoon);
  ref.addEventListener('focus', () => showFootnote(ref));
  ref.addEventListener('blur', hideSoon);
  // タッチの端末では、タップで吹き出しを出し、ページ末尾へは飛ばない。
  // タップは focus を先に起こして吹き出しを出すので、ここで「出ていたら消す」をすると 1 回目で消えてしまう
  ref.addEventListener('click', (event) => {
    if (!touchOnly()) return;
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
