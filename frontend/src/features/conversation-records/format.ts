const recordedAtFormatter = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo",
  year: "numeric",
  month: "long",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

// 記録日時(API設計4.4のタイムゾーン付きISO 8601)を、日本時間の表示用文字列にする。
// 解釈できない値は、そのまま返す(画面を壊さない)
export function formatRecordedAt(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return recordedAtFormatter.format(date);
}
