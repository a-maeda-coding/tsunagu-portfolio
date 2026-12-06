import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ConversationRecordSummary } from "@/types/api/conversation-records";

import { fetchConversationRecords } from "../api";
import { RecentPersonWords } from "./RecentPersonWords";

const { mockUseAuth } = vi.hoisted(() => ({
  mockUseAuth: vi.fn(),
}));

vi.mock("@/features/auth/components/AuthProvider", () => ({
  useAuth: () => mockUseAuth(),
}));

vi.mock("../api", () => ({
  fetchConversationRecords: vi.fn(),
}));

const fetchMock = vi.mocked(fetchConversationRecords);

// 再描画のたびに関数が変わると、取得処理が繰り返し動いてしまうため、1つに固定する
const getIdToken = vi.fn().mockResolvedValue("test-token");

function record(
  overrides: Partial<ConversationRecordSummary> = {},
): ConversationRecordSummary {
  return {
    id: "r1",
    created_at: "2026-09-20T10:00:00+09:00",
    theme: { id: 4, name: "これからの暮らし・過ごし方" },
    selected_item: { id: 10, name: "暮らしの中で守りたいこと" },
    person_words: ["できれば家で暮らしたいかな", "二番目のことば"],
    has_reflection_only: false,
    ...overrides,
  };
}

function setAuth(status: "loading" | "signedOut" | "signedIn", uid = "user-1") {
  mockUseAuth.mockReturnValue({
    status,
    user: status === "signedIn" ? { uid } : null,
    getIdToken,
  });
}

beforeEach(() => {
  mockUseAuth.mockReset();
  fetchMock.mockReset();
});

describe("RecentPersonWords(ホームの「最近の大切なことば」)", () => {
  it("ログイン状態の確認中は、読み込み中を表示し、何も取得しない", () => {
    setAuth("loading");

    render(<RecentPersonWords personId="p1" />);

    expect(screen.getByRole("status")).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("「大切なことば」を含む最新1件だけを、Tokenつきで取得する", async () => {
    setAuth("signedIn");
    fetchMock.mockResolvedValue([record()]);

    render(<RecentPersonWords personId="p1" />);

    await screen.findByText("できれば家で暮らしたいかな");
    expect(fetchMock).toHaveBeenCalledWith("test-token", "p1", {
      hasPersonWords: true,
      limit: 1,
    });
  });

  it("テーマ・「大切なことば」1件・記録日時・詳細へのリンクを表示する", async () => {
    setAuth("signedIn");
    fetchMock.mockResolvedValue([record()]);

    render(<RecentPersonWords personId="p1" />);

    expect(
      await screen.findByText("できれば家で暮らしたいかな"),
    ).toBeInTheDocument();
    expect(screen.getByText("これからの暮らし・過ごし方")).toBeInTheDocument();
    expect(screen.getByText("2026年9月20日 10:00")).toBeInTheDocument();
    expect(
      screen.getByRole("link", {
        name: "2026年9月20日 10:00の記録の詳細を見る",
      }),
    ).toHaveAttribute("href", "/records/r1");
  });

  it("「大切なことば」は先頭の1件だけを表示し、2件目以降は表示しない", async () => {
    setAuth("signedIn");
    fetchMock.mockResolvedValue([record()]);

    render(<RecentPersonWords personId="p1" />);

    await screen.findByText("できれば家で暮らしたいかな");
    expect(screen.queryByText("二番目のことば")).not.toBeInTheDocument();
  });

  it("家族の気づき・振り返り原文・AI会話提案に当たる項目は表示しない", async () => {
    setAuth("signedIn");
    fetchMock.mockResolvedValue([record()]);

    render(<RecentPersonWords personId="p1" />);

    await screen.findByText("できれば家で暮らしたいかな");
    expect(screen.queryByText(/あなたの気づき/)).not.toBeInTheDocument();
    expect(screen.queryByText(/振り返り/)).not.toBeInTheDocument();
    expect(screen.queryByText(/会話提案/)).not.toBeInTheDocument();
  });

  it("記録一覧へのリンクを表示する", async () => {
    setAuth("signedIn");
    fetchMock.mockResolvedValue([record()]);

    render(<RecentPersonWords personId="p1" />);

    await screen.findByText("できれば家で暮らしたいかな");
    expect(
      screen.getByRole("link", { name: "記録一覧を見る" }),
    ).toHaveAttribute("href", "/records");
  });

  it("該当する記録が0件なら、「記録が1件もない」とは言わない空の案内を表示する", async () => {
    setAuth("signedIn");
    fetchMock.mockResolvedValue([]);

    render(<RecentPersonWords personId="p1" />);

    expect(
      await screen.findByText(
        "表示できる最近の「大切なことば」がまだありません",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/記録がありません/)).not.toBeInTheDocument();
    // 気づきのみを保存した場合は表示されないことが、表現から分かる
    expect(
      screen.getByText(
        "「大切なことば」を含む会話を保存すると、ここに表示されます。",
      ),
    ).toBeInTheDocument();
    // 気づきのみの記録がある可能性があるため、一覧へは進める
    expect(
      screen.getByRole("link", { name: "記録一覧を見る" }),
    ).toHaveAttribute("href", "/records");
  });

  it("取得に失敗したら、エラーを表示しても、記録一覧には進める", async () => {
    setAuth("signedIn");
    fetchMock.mockRejectedValue(new Error("network"));

    render(<RecentPersonWords personId="p1" />);

    expect(
      await screen.findByText("最近の「大切なことば」を取得できませんでした"),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "記録一覧を見る" })).toBeVisible();
  });

  it("もう一度試すと、取得し直して表示する", async () => {
    setAuth("signedIn");
    fetchMock.mockRejectedValueOnce(new Error("network"));
    fetchMock.mockResolvedValueOnce([record()]);

    render(<RecentPersonWords personId="p1" />);

    await screen.findByText("最近の「大切なことば」を取得できませんでした");
    fireEvent.click(screen.getByRole("button", { name: "もう一度試す" }));

    expect(
      await screen.findByText("できれば家で暮らしたいかな"),
    ).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("本人が変わったら、新しい本人の取得が終わるまで、前の本人のことばを表示しない", async () => {
    setAuth("signedIn");
    fetchMock.mockResolvedValueOnce([record()]);
    const { rerender } = render(<RecentPersonWords personId="p1" />);
    await screen.findByText("できれば家で暮らしたいかな");

    fetchMock.mockReturnValue(new Promise(() => {}));
    rerender(<RecentPersonWords personId="p2" />);

    expect(
      screen.queryByText("できれば家で暮らしたいかな"),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toBeInTheDocument();
  });
});
