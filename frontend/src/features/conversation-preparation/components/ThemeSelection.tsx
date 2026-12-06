import { Button } from "@/components/ui/Button";
import { ErrorState } from "@/components/ui/ErrorState";
import { LoadingState } from "@/components/ui/LoadingState";
import type { AcpTheme } from "@/types/api/acp-masters";

import type { LoadStatus } from "../types";
import { OptionButton } from "./OptionButton";

// 日常の中から入りやすいテーマ(内部識別①〜④)と、
// より先のこと・慎重な内容を含むテーマ(⑤⑥)の境目。
// 表示上の整理であり、利用可否・順序・進捗を表さない(画面設計6.6)
const DAILY_THEME_MAX_SORT_ORDER = 4;

type ThemeSelectionProps = {
  status: LoadStatus;
  themes: readonly AcpTheme[];
  selectedThemeId: number | null;
  onSelect: (theme: AcpTheme) => void;
  onRetry: () => void;
};

// UI-006 テーマ選択(画面設計6.6)
export function ThemeSelection({
  status,
  themes,
  selectedThemeId,
  onSelect,
  onRetry,
}: ThemeSelectionProps) {
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold">テーマ選択</h1>
      {status === "loading" && <LoadingState />}
      {status === "error" && (
        <div className="flex flex-col gap-3">
          <ErrorState
            title="テーマを読み込めませんでした"
            message="通信状況を確認して、もう一度お試しください。"
          />
          <Button onClick={onRetry} className="self-start">
            もう一度読み込む
          </Button>
        </div>
      )}
      {status === "ready" && (
        <ThemeGroups
          themes={themes}
          selectedThemeId={selectedThemeId}
          onSelect={onSelect}
        />
      )}
    </div>
  );
}

function ThemeGroups({
  themes,
  selectedThemeId,
  onSelect,
}: Pick<ThemeSelectionProps, "themes" | "selectedThemeId" | "onSelect">) {
  const sorted = [...themes].sort((a, b) => a.sort_order - b.sort_order);
  const dailyThemes = sorted.filter(
    (theme) => theme.sort_order <= DAILY_THEME_MAX_SORT_ORDER,
  );
  const laterThemes = sorted.filter(
    (theme) => theme.sort_order > DAILY_THEME_MAX_SORT_ORDER,
  );

  return (
    <>
      <section
        aria-labelledby="daily-themes-guide"
        className="flex flex-col gap-3"
      >
        <p id="daily-themes-guide">
          日常の中で話しやすいテーマから、少しずつ話してみましょう。
        </p>
        <ThemeList
          themes={dailyThemes}
          selectedThemeId={selectedThemeId}
          onSelect={onSelect}
        />
      </section>
      <section
        aria-labelledby="later-themes-heading"
        className="flex flex-col gap-3"
      >
        <h2 id="later-themes-heading" className="text-xl font-bold">
          もう少し先のことについて話す
        </h2>
        <ThemeList
          themes={laterThemes}
          selectedThemeId={selectedThemeId}
          onSelect={onSelect}
        />
      </section>
    </>
  );
}

function ThemeList({
  themes,
  selectedThemeId,
  onSelect,
}: Pick<ThemeSelectionProps, "themes" | "selectedThemeId" | "onSelect">) {
  // テーマ番号(①〜⑥)は内部識別のため表示せず、テーマ名だけを表示する(画面設計6.6)
  return (
    <ul className="flex flex-col gap-2">
      {themes.map((theme, index) => (
        <li key={theme.id}>
          <OptionButton
            index={index}
            selected={theme.id === selectedThemeId}
            onClick={() => onSelect(theme)}
          >
            {theme.name}
          </OptionButton>
        </li>
      ))}
    </ul>
  );
}
