// 会話開始前の選択(#67)が、後続の画面(UI-010 きっかけ入力・#69等)へ提供するInterface。
// 他のfeatureからは、このファイル経由でのみ利用する
export { getAcpThemes, getAcpThemeItems } from "./api";
export {
  ConversationPreparationProvider,
  useConversationPreparation,
} from "./components/ConversationPreparationProvider";
export {
  getTriggerBackTarget,
  isReadyForTrigger,
  toProposalSelection,
  type ProposalSelection,
  type SelectionState,
  type TriggerBackTarget,
} from "./selection";
