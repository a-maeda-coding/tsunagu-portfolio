import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AcpItem, AcpTheme } from "@/types/api/acp-masters";
import type { PastWord } from "@/types/api/past-words";

import type { LoadStatus } from "../types";
import {
  ConversationPreparationProvider,
  useConversationPreparation,
} from "./ConversationPreparationProvider";
import { ConversationPreparationLayout } from "./ConversationPreparationLayout";
import { ItemSelectionScreen } from "./ItemSelectionScreen";
import { PastWordsSelectionScreen } from "./PastWordsSelectionScreen";
import { ThemeSelectionScreen } from "./ThemeSelectionScreen";

const PERSON_ID = "550e8400-e29b-41d4-a716-446655440000";

const THEME: AcpTheme = {
  id: 1,
  code: "theme_1",
  name: "大切にしていること・自分らしさ",
  sort_order: 1,
};
const ITEM: AcpItem = {
  id: 1,
  code: "theme_1_item_1",
  name: "大切にしている時間や過ごし方",
  item_type: "subtopic",
  sort_order: 1,
};
const PAST_WORD: PastWord = {
  id: "11111111-1111-1111-1111-111111111111",
  text: "架空のことば",
  recorded_at: "2026-09-17T10:00:00+09:00",
};

const mocks = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
  authStatus: "signedIn" as "loading" | "signedOut" | "signedIn",
  personId: "550e8400-e29b-41d4-a716-446655440000" as string | null,
  pathname: "/conversation/theme",
  themes: { status: "ready", data: [], retry: vi.fn() } as {
    status: LoadStatus;
    data: unknown[];
    retry: () => void;
  },
  items: { status: "ready", data: [], retry: vi.fn() } as {
    status: LoadStatus;
    data: unknown[];
    retry: () => void;
  },
  pastWords: { status: "ready", data: [], retry: vi.fn() } as {
    status: LoadStatus;
    data: unknown[];
    retry: () => void;
  },
  useAcpThemeItems: vi.fn(),
  usePastWords: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mocks.push, replace: mocks.replace }),
  usePathname: () => mocks.pathname,
}));

vi.mock("@/features/auth/components/AuthProvider", () => ({
  useAuth: () => ({ status: mocks.authStatus }),
}));

vi.mock("@/features/persons/components/SelectedPersonProvider", () => ({
  useSelectedPerson: () => mocks.personId,
}));

vi.mock("../hooks/useConversationPreparationData", () => ({
  useAcpThemes: () => mocks.themes,
  useAcpThemeItems: (themeId: number | null) => {
    mocks.useAcpThemeItems(themeId);
    return mocks.items;
  },
  usePastWords: (personId: string, themeId: number | null) => {
    mocks.usePastWords(personId, themeId);
    return mocks.pastWords;
  },
}));

type Context = ReturnType<typeof useConversationPreparation>;

// 画面と同じProviderの選択内容を、テストから操作・確認するための部品
function renderWithSelection(ui: React.ReactElement) {
  const ref: { current: Context | null } = { current: null };
  function Capture() {
    ref.current = useConversationPreparation();
    return null;
  }
  render(
    <ConversationPreparationProvider>
      <Capture />
      {ui}
    </ConversationPreparationProvider>,
  );
  const context = () => {
    if (ref.current === null) {
      throw new Error("context is not ready");
    }
    return ref.current;
  };
  return { context };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.authStatus = "signedIn";
  mocks.personId = PERSON_ID;
  mocks.pathname = "/conversation/theme";
  mocks.themes = { status: "ready", data: [THEME], retry: vi.fn() };
  mocks.items = { status: "ready", data: [ITEM], retry: vi.fn() };
  mocks.pastWords = { status: "ready", data: [PAST_WORD], retry: vi.fn() };
});

describe("ConversationPreparationLayout", () => {
  it("ログインして本人を選択していれば、画面を表示する", () => {
    render(
      <ConversationPreparationLayout>
        <p>子画面</p>
      </ConversationPreparationLayout>,
    );

    expect(screen.getByText("子画面")).toBeInTheDocument();
    expect(mocks.replace).not.toHaveBeenCalled();
  });

  it("未ログインならログイン画面へ移動する", () => {
    mocks.authStatus = "signedOut";

    render(
      <ConversationPreparationLayout>
        <p>子画面</p>
      </ConversationPreparationLayout>,
    );

    expect(screen.queryByText("子画面")).toBeNull();
    expect(mocks.replace).toHaveBeenCalledWith("/login");
  });

  it("本人が未選択なら本人ホームへ戻す", () => {
    mocks.personId = null;

    render(
      <ConversationPreparationLayout>
        <p>子画面</p>
      </ConversationPreparationLayout>,
    );

    expect(screen.queryByText("子画面")).toBeNull();
    expect(mocks.replace).toHaveBeenCalledWith("/home");
  });

  it("保存完了(UI-015)を再読み込み・直接表示して本人が未選択なら、記録一覧へ案内する", () => {
    mocks.personId = null;
    mocks.pathname = "/conversation/complete";

    render(
      <ConversationPreparationLayout>
        <p>子画面</p>
      </ConversationPreparationLayout>,
    );

    expect(screen.queryByText("子画面")).toBeNull();
    // 選択が失われているため、入口で本人を復元してから記録一覧へ戻す
    expect(mocks.replace).toHaveBeenCalledWith("/persons?next=%2Frecords");
    expect(mocks.replace).not.toHaveBeenCalledWith("/home");
  });

  it("本人が変わったら、以前の本人の選択内容を引き継がない", () => {
    const ref: { current: Context | null } = { current: null };
    function Capture() {
      ref.current = useConversationPreparation();
      return null;
    }
    const { rerender } = render(
      <ConversationPreparationLayout>
        <Capture />
      </ConversationPreparationLayout>,
    );
    act(() => ref.current?.selectTheme(THEME));
    expect(ref.current?.selection.theme).toEqual(THEME);

    mocks.personId = "22222222-2222-2222-2222-222222222222";
    rerender(
      <ConversationPreparationLayout>
        <Capture />
      </ConversationPreparationLayout>,
    );

    expect(ref.current?.selection.theme).toBeNull();
  });
});

describe("ThemeSelectionScreen", () => {
  it("テーマを選ぶと、選択内容に保持して項目選択へ進む", () => {
    const { context } = renderWithSelection(<ThemeSelectionScreen />);

    fireEvent.click(screen.getByRole("button", { name: THEME.name }));

    expect(context().selection.theme).toEqual(THEME);
    expect(mocks.push).toHaveBeenCalledWith("/conversation/items");
  });

  it("「戻る」は本人ホームへ", () => {
    renderWithSelection(<ThemeSelectionScreen />);

    expect(screen.getByRole("link", { name: /戻る/ })).toHaveAttribute(
      "href",
      "/home",
    );
  });
});

describe("ItemSelectionScreen", () => {
  it("テーマ未選択ならテーマ選択へ戻す", () => {
    renderWithSelection(<ItemSelectionScreen />);

    expect(mocks.replace).toHaveBeenCalledWith("/conversation/theme");
    expect(mocks.useAcpThemeItems).toHaveBeenLastCalledWith(null);
  });

  it("選択中テーマの項目を読み込み、項目を選ぶと過去のことばの画面へ進む", () => {
    const { context } = renderWithSelection(<ItemSelectionScreen />);
    act(() => context().selectTheme(THEME));

    expect(mocks.useAcpThemeItems).toHaveBeenLastCalledWith(THEME.id);

    fireEvent.click(screen.getByRole("button", { name: ITEM.name }));

    expect(context().selection.item).toEqual(ITEM);
    expect(mocks.push).toHaveBeenCalledWith("/conversation/past-words");
  });

  it("「戻る」はテーマ選択へ", () => {
    const { context } = renderWithSelection(<ItemSelectionScreen />);
    act(() => context().selectTheme(THEME));

    expect(screen.getByRole("link", { name: /戻る/ })).toHaveAttribute(
      "href",
      "/conversation/theme",
    );
  });
});

describe("PastWordsSelectionScreen", () => {
  function selectThemeAndItem(context: () => Context) {
    act(() => context().selectTheme(THEME));
    act(() => context().selectItem(ITEM));
  }

  it("テーマ未選択ならテーマ選択へ戻す", () => {
    renderWithSelection(<PastWordsSelectionScreen />);

    expect(mocks.replace).toHaveBeenCalledWith("/conversation/theme");
  });

  it("項目未選択なら項目選択へ戻す", () => {
    const { context } = renderWithSelection(<PastWordsSelectionScreen />);
    act(() => context().selectTheme(THEME));

    expect(mocks.replace).toHaveBeenCalledWith("/conversation/items");
  });

  it("選択中の本人・テーマで候補を読み込み、1件選んできっかけ入力へ進む", () => {
    const { context } = renderWithSelection(<PastWordsSelectionScreen />);
    selectThemeAndItem(context);

    expect(mocks.usePastWords).toHaveBeenLastCalledWith(PERSON_ID, THEME.id);

    fireEvent.click(screen.getByRole("button", { name: /架空のことば/ }));
    fireEvent.click(screen.getByRole("button", { name: "選んだことばで進む" }));

    expect(context().selection.pastWord).toEqual(PAST_WORD);
    expect(context().selection.pastWordsStep).toBe("shown");
    expect(mocks.push).toHaveBeenCalledWith("/conversation/trigger");
  });

  it("候補0件なら画面を表示せず、履歴を置き換えてきっかけ入力へ進む", () => {
    mocks.pastWords = { status: "ready", data: [], retry: vi.fn() };
    const { context } = renderWithSelection(<PastWordsSelectionScreen />);
    selectThemeAndItem(context);

    expect(
      screen.queryByRole("heading", { name: "以前の「大切なことば」" }),
    ).toBeNull();
    expect(context().selection.pastWordsStep).toBe("skipped");
    expect(mocks.replace).toHaveBeenCalledWith("/conversation/trigger");
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it("「戻る」は項目選択へ", () => {
    const { context } = renderWithSelection(<PastWordsSelectionScreen />);
    selectThemeAndItem(context);

    expect(screen.getByRole("link", { name: /戻る/ })).toHaveAttribute(
      "href",
      "/conversation/items",
    );
  });
});
