// 最初の配色は Layout.astro の head の処理が決める
export {};

const root = document.documentElement;
const button = document.querySelector<HTMLButtonElement>('.theme-toggle')!;

function apply(theme: string) {
  root.dataset.theme = theme;
  // localStorage を禁止しているブラウザでは、選択を覚えられないだけ
  try {
    localStorage.setItem('theme', theme);
  } catch {}
}

button.addEventListener('click', () => {
  const next = root.dataset.theme === 'dark' ? 'light' : 'dark';

  if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    apply(next);
    return;
  }

  // ボタンを中心に、新しい配色を、最も遠い画面の角まで円く広げる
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

// 上端のぼかしの帯は、スクロールし始めたら現す (ページの先頭では、記事の題名が帯の高さの中にある)
new IntersectionObserver(([entry]) => root.toggleAttribute('data-scrolled', !entry.isIntersecting)).observe(
  document.querySelector('.scroll-sentinel')!,
);
