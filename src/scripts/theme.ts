// 最初の配色は Layout.astro の head にあるインラインの処理が決める。ここはボタンの動きだけを持つ
const root = document.documentElement;

document.querySelector('.theme-toggle')?.addEventListener('click', () => {
  const next = root.dataset.theme === 'dark' ? 'light' : 'dark';
  root.dataset.theme = next;
  localStorage.setItem('theme', next);
});
