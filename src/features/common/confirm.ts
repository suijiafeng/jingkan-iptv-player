import { t } from "../../i18n/core";
import { Alert, type AlertOptions } from "react-native";

export const confirm = (
  title: string,
  message: string,
  action = t("common.confirm"),
  cancel = t("common.cancel"),
  userInterfaceStyle?: AlertOptions["userInterfaceStyle"],
): Promise<boolean> =>
  new Promise((resolve) =>
    Alert.alert(
      title,
      message,
      [
        { text: cancel, style: "cancel", onPress: () => resolve(false) },
        { text: action, onPress: () => resolve(true) },
      ],
      { cancelable: true, userInterfaceStyle, onDismiss: () => resolve(false) },
    ),
  );
