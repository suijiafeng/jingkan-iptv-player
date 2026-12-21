import { Platform } from "react-native";
import { t } from "../../i18n/core";
import { askConsent } from "../common/ConsentDialog";
import { confirm } from "../common/confirm";

export async function confirmDiscard(kind: "import" | "edit") {
  const title = `playlist.${kind}.discardTitle` as const;
  const action = `playlist.${kind}.discard` as const;
  if (Platform.OS !== "android")
    return confirm(
      t(title),
      t(
        kind === "import"
          ? "playlist.import.discardDescription"
          : "playlist.edit.discardChanges",
      ),
      t(action),
      t("playlist.keepEditing"),
    );

  const answer = await askConsent({
    title,
    points: ["playlist.backToDiscard"],
    actions: [
      { label: "playlist.keepEditing", value: "keep" },
      { label: action, value: "discard" },
    ],
    dismissValue: "keep",
    backValue: "discard",
  });
  return answer === "discard";
}
