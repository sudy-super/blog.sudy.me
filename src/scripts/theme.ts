// 最初の配色は Layout.astro の head にあるインラインの処理が決める。ここはボタンの動きだけを持つ

export {};

const root = document.documentElement;
const button = document.querySelector<HTMLButtonElement>('.theme-toggle')!;

function apply(theme: string) {
  root.dataset.theme = theme;
  // localStorage を禁止しているブラウザでは、選択を覚えられない (切り替えそのものは働く)
  try {
    localStorage.setItem('theme', theme);
  } catch {}
}

button.addEventListener('click', () => {
  const next = root.dataset.theme === 'dark' ? 'light' : 'dark';

  // 画面切り替えの機能がないブラウザと、動きを減らす設定の端末では、一瞬で切り替える
  if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    apply(next);
    return;
  }

  // 押したボタンを中心に、新しい配色を円く広げる。半径は、ボタンから最も遠い画面の角まで
  const rect = button.getBoundingClientRect();
  const x = rect.left + rect.width / 2;
  const y = rect.top + rect.height / 2;
  const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));

  document.startViewTransition(() => apply(next)).ready.then(() => {
    root.animate(
      { clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
      { duration: 450, easing: 'ease-out', pseudoElement: '::view-transition-new(root)' },
    );
  });
});

// ページの先頭の目印が画面から出たら、スクロールし始めたと分かる。上端のぼかしの帯は、そのときだけ現す
// (ページの先頭では、記事の題名が帯の高さの中にあるので、ぼかしてはいけない)
new IntersectionObserver(([entry]) => root.toggleAttribute('data-scrolled', !entry.isIntersecting)).observe(
  document.querySelector('.scroll-sentinel')!,
);
