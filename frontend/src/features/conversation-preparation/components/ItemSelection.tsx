import { IllustrationSpace } from "@/components/brand/Illustration";
import { Button } from "@/components/ui/Button";
import { ErrorState } from "@/components/ui/ErrorState";
import { LoadingState } from "@/components/ui/LoadingState";
import type { AcpItem } from "@/types/api/acp-masters";

import { isStepItems } from "../selection";
import type { LoadStatus } from "../types";
import { OptionButton } from "./OptionButton";

type ItemSelectionProps = {
  status: LoadStatus;
  items: readonly AcpItem[];
  selectedItemId: number | null;
  onSelect: (item: AcpItem) => void;
  onRetry: () => void;
};

// UI-007 小項目選択・UI-008 STEP選択(画面設計6.7・6.8)。
// 利用者向けの見出しは両画面とも同じとし、「小項目」という語は表示しない
export function ItemSelection({
  status,
  items,
  selectedItemId,
  onSelect,
  onRetry,
}: ItemSelectionProps) {
  const isStep = isStepItems(items);

  return (
    <div className="flex flex-1 flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold">話してみたいことを選ぶ</h1>
        {status === "ready" && isStep && (
          <p>
            初めて話すときはSTEP1から。
            <br />
            その後は、ご本人との会話の流れに合わせて進めていきます。
          </p>
        )}
      </div>
      {status === "loading" && <LoadingState />}
      {status === "error" && (
        <div className="flex flex-col gap-3">
          <ErrorState
            title="選択肢を読み込めませんでした"
            message="通信状況を確認して、もう一度お試しください。"
          />
          <Button onClick={onRetry} className="self-start">
            もう一度読み込む
          </Button>
        </div>
      )}
      {status === "ready" && (
        <>
          <ItemList
            items={items}
            isStep={isStep}
            selectedItemId={selectedItemId}
            onSelect={onSelect}
          />
          {/* 一覧の下の空いた場所に、イラスト(飾り)。STEP選択は星座、項目選択は道しるべ */}
          <IllustrationSpace name={isStep ? "stars" : "signpost"} />
        </>
      )}
    </div>
  );
}

function ItemList({
  items,
  isStep,
  selectedItemId,
  onSelect,
}: Pick<ItemSelectionProps, "items" | "selectedItemId" | "onSelect"> & {
  isStep: boolean;
}) {
  // ①〜④はsubtopic、⑤⑥はstepだけを表示対象とする(画面設計6.7・6.8)
  const itemType = isStep ? "step" : "subtopic";
  const visibleItems = items
    .filter((item) => item.item_type === itemType)
    .sort((a, b) => a.sort_order - b.sort_order);

  return (
    <ul className="flex flex-col gap-2">
      {visibleItems.map((item, itemIndex) => (
        <li key={item.id}>
          <OptionButton
            index={itemIndex}
            selected={item.id === selectedItemId}
            onClick={() => onSelect(item)}
          >
            {isStep && (
              // 会話を少しずつ深める基本ルートを示す補助表記。
              // 完了状態・進捗・必須順序は表さない(画面設計6.8)
              <span className="block text-sm text-muted">
                STEP{item.sort_order}
              </span>
            )}
            <span className="block">{item.name}</span>
          </OptionButton>
        </li>
      ))}
    </ul>
  );
}
