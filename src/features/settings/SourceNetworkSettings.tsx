import { useEffect, useRef, useState } from "react";
import { ScrollView, Text } from "react-native";
import { MobileSwitch } from "../../components/MobileSwitch";
import { Button, ErrorNotice } from "../../components/ui";
import { t } from "../../i18n/core";
import { useTheme } from "../../theme";
import { BottomSheet } from "../common/BottomSheet";
import { SettingIcon } from "./SettingIcon";
import { Chevron, SettingRow, SettingSection } from "./SettingRows";

export interface SourceNetworkSettingsProps {
  remoteAllowed: boolean;
  revokePending: boolean;
  onAllowRemote: (signal: AbortSignal) => Promise<boolean>;
  onRevoke: () => void;
  allowPrivateNetworks: boolean;
  onAllowPrivateNetworksChange: (value: boolean) => void;
  dataError: string;
  onDismissDataError: () => void;
}

export function SourceNetworkSettings(props: SourceNetworkSettingsProps) {
  const { styles } = useTheme();
  const [open, setOpen] = useState(false);
  const [checking, setChecking] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const close = () => {
    request.current?.abort();
    request.current = null;
    setChecking(false);
    setOpen(false);
  };
  const allowRemote = async () => {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setChecking(true);
    try {
      await props.onAllowRemote(controller.signal);
    } finally {
      // 关闭再打开后，旧请求不能解锁新一轮检查。
      if (!controller.signal.aborted) {
        request.current = null;
        setChecking(false);
      }
    }
  };
  const title = t("settings.network.accessTitle");
  const sourceHint = t(
    props.remoteAllowed
      ? "settings.network.sourceOnHint"
      : "settings.network.sourceHint",
  );
  const localHint = t(
    props.allowPrivateNetworks && !props.remoteAllowed
      ? "settings.network.privateNeedsNetwork"
      : "settings.network.allowPrivateHint",
  );
  const state = (allowed: boolean) =>
    t(allowed ? "settings.network.allowed" : "settings.network.denied");
  const summary = props.revokePending
    ? t("settings.network.disableUnsaved")
    : t("settings.network.accessSummary", {
        remote: state(props.remoteAllowed),
        local: state(props.allowPrivateNetworks),
      });

  return (
    <>
      <SettingRow
        title={title}
        accessibilityLabel={`${title} · ${summary}`}
        icon={<SettingIcon name="network" />}
        caption={summary}
        warn={props.revokePending}
        trailing={<Chevron />}
        onPress={() => {
          props.onDismissDataError();
          setOpen(true);
        }}
      />
      <BottomSheet visible={open} close={close}>
        <ScrollView contentContainerStyle={styles.content}>
          <Text accessibilityRole="header" style={styles.heading}>
            {title}
          </Text>
          <ErrorNotice
            message={props.dataError}
            onDismiss={props.onDismissDataError}
          />
          <SettingSection>
            <SettingRow
              title={t("settings.network.sourceAccess")}
              icon={<SettingIcon name="network" />}
              caption={sourceHint}
              trailing={
                <MobileSwitch
                  accessibilityLabel={t("settings.network.sourceAccess")}
                  accessibilityHint={t("settings.network.consentHint")}
                  value={props.remoteAllowed}
                  disabled={props.revokePending || checking}
                  onValueChange={(value) => {
                    props.onDismissDataError();
                    if (value) void allowRemote();
                    else props.onRevoke();
                  }}
                />
              }
            />
            {props.revokePending && (
              <SettingRow
                title={t("settings.network.disableUnsaved")}
                warn
                trailing={
                  <Button
                    compact
                    label={t("settings.network.retryRevocation")}
                    onPress={props.onRevoke}
                  />
                }
              />
            )}
            <SettingRow
              title={t("settings.network.allowPrivate")}
              icon={<SettingIcon name="lan" />}
              caption={localHint}
              trailing={
                <MobileSwitch
                  accessibilityLabel={t("settings.network.allowPrivate")}
                  accessibilityHint={localHint}
                  value={props.allowPrivateNetworks}
                  onValueChange={(value) => {
                    props.onDismissDataError();
                    props.onAllowPrivateNetworksChange(value);
                  }}
                />
              }
            />
          </SettingSection>
          <Button label={t("common.done")} onPress={close} />
        </ScrollView>
      </BottomSheet>
    </>
  );
}
