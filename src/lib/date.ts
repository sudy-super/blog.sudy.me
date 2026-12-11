// 記事の項目の `date: 2026-12-11` は、UTC の 0 時の Date として読まれる。
// 時刻や時差の付いた値 (e.g. 2026-12-11T00:30:00+09:00) は UTC の 0 時にならず、表示が 1 日ずれるので認めない
export const isDateOnly = (d: Date) => d.getTime() % 86_400_000 === 0;

const pad = (n: number) => String(n).padStart(2, '0');

// 手元の時刻での今日の日付。toISOString は UTC に換算するので、日本時間の深夜だと前日になる
export const localDate = (now: Date) => `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
