// 404、index、og は、ほかのページの URL と重なる
export function slugError(slug: string): string | null {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug))
    return `"${slug}" は使えません。英小文字と数字をハイフン 1 つずつで区切った名前にしてください (e.g. my-first-post)`;
  if (['404', 'index', 'og'].includes(slug)) return `"${slug}" はほかのページの URL と重なるので使えません`;
  return null;
}
