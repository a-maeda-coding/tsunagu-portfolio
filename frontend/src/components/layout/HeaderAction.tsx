"use client";

import { useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { HEADER_ACTION_ID } from "./Header";

// 差し込み先は、画面の表示後にDOMから探す(ヘッダーは画面の外側のlayoutにあるため)
function subscribe() {
  return () => {};
}

function getSlot() {
  return document.getElementById(HEADER_ACTION_ID);
}

// サーバー側の描画では、まだ差し込み先が分からないため、何も出さない
function getServerSlot() {
  return undefined;
}

// childrenを、ヘッダーの右端(Headerのid=header-action)に表示する。
// ヘッダーがない場面(単体のテスト等)では、その場に表示する
export function HeaderAction({ children }: { children: ReactNode }) {
  const slot = useSyncExternalStore(subscribe, getSlot, getServerSlot);

  if (slot === undefined) {
    return null;
  }
  if (slot === null) {
    return <>{children}</>;
  }
  return createPortal(children, slot);
}
