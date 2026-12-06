// API設計9章 過去の「大切なことば」APIの契約型

// GET /persons/{person_id}/past-words の候補1件(API設計9.1)。
// 本人の現在の意思ではなく、過去の発言として扱う(画面設計6.9)
export type PastWord = {
  // acp_records.id(UUID文字列)
  id: string;
  text: string;
  // タイムゾーン付きISO 8601形式の日時文字列(API設計4.4)
  recorded_at: string;
};

export type PastWordsResponse = {
  past_words: PastWord[];
};
