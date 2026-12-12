// 記事の項目の `date: 2026-12-11` は、UTC の 0 時の Date として読まれる。
// 時刻や時差の付いた値は UTC の 0 時にならず、表示が 1 日ずれるので認めない
export const isDateOnly = (d: Date) => d.getTime() % 86_400_000 === 0;

// 手元の時刻での今日の日付。toISOString は UTC に換算するので、日本時間の深夜だと前日になる
export const localDate = (now: Date) =>
  [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('-');

// UTC のまま取り出せば、書いた日付になる
export const isoDate = (d: Date) => d.toISOString().slice(0, 10);
export const displayDate = (d: Date) => isoDate(d).replaceAll('-', '/');
