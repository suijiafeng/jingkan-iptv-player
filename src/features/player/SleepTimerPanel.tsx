import React, { useEffect, useState } from "react";
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Button } from "../../components/ui";
import { t, getLocale } from "../../i18n/core";
import { createThemedStyles, useTheme } from "../../theme";
import { TvButton, TvDialog } from "../tv/TvUi";
import {
  MAX_SLEEP_MINUTES,
  SLEEP_PRESETS,
  validSleepMinutes,
} from "./sleepTimer";
import type { SleepTimer } from "./useSleepTimer";

export function SleepTimerPanel({
  timer,
  close,
  tv = false,
}: {
  timer: SleepTimer;
  close: () => void;
  tv?: boolean;
}) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, []);
  const [draft, setDraft] = useState(timer.lastMinutes);
  const [hours, setHours] = useState(
    String(Math.floor(timer.lastMinutes / 60)),
  );
  const [minutePart, setMinutePart] = useState(String(timer.lastMinutes % 60));
  const [custom, setCustom] = useState(
    !SLEEP_PRESETS.includes(timer.lastMinutes),
  );
  const styles = useStyles();
  const { styles: theme } = useTheme();
  const minutes =
    !tv && custom ? Number(hours) * 60 + Number(minutePart) : draft;
  const valid =
    validSleepMinutes(minutes) && (tv || !custom || Number(minutePart) < 60);
  const formatTime = (timestamp: number) => {
    try {
      return new Intl.DateTimeFormat(getLocale(), {
        hour: "numeric",
        minute: "2-digit",
      }).format(timestamp);
    } catch {
      const date = new Date(timestamp);
      const hh = String(date.getHours()).padStart(2, "0");
      const mm = String(date.getMinutes()).padStart(2, "0");
      return `${hh}:${mm}`;
    }
  };
  const preview = valid ? formatTime(now + minutes * 60_000) : null;
  const activeUntil =
    timer.deadline === null || timer.deadline <= now
      ? null
      : t("sleep.activeUntil", {
          time: formatTime(timer.deadline),
          count: Math.max(1, Math.ceil((timer.deadline - now) / 60_000)),
        });
  const start = () => {
    timer.start(minutes);
    close();
  };
  const cancelTimer = () => {
    timer.cancel();
    close();
  };
  const select = (value: number) => {
    setDraft(value);
    setHours(String(Math.floor(value / 60)));
    setMinutePart(String(value % 60));
    setCustom(false);
  };
  const showCustom = () => setCustom(true);
  if (tv) {
    const adjust = (amount: number) =>
      setDraft(Math.min(MAX_SLEEP_MINUTES, Math.max(1, minutes + amount)));
    return (
      <TvDialog
        title={t("sleep.title")}
        actions={
          <>
            <TvButton
              title={t("common.cancel")}
              compactAction
              onPress={close}
            />
            {activeUntil && (
              <TvButton
                title={t("sleep.cancel")}
                compactAction
                onPress={cancelTimer}
              />
            )}
            <TvButton
              title={t("sleep.start")}
              compactAction
              disabled={!valid}
              onPress={start}
            />
          </>
        }
      >
        <Text style={styles.tvText}>
          {activeUntil ? activeUntil : t("sleep.off")}
        </Text>
        <View style={styles.choices}>
          {SLEEP_PRESETS.map((value) => (
            <TvButton
              key={value}
              compactAction
              preferred={value === timer.lastMinutes}
              title={t("sleep.minutes", { count: value })}
              active={!custom && minutes === value}
              onPress={() => select(value)}
            />
          ))}
          <TvButton
            compactAction
            title={t("sleep.custom")}
            active={custom}
            onPress={showCustom}
          />
        </View>
        {custom && (
          <View style={styles.choices}>
            <TvButton
              compactAction
              title="−15"
              accessibilityLabel="减少 15 分钟"
              onPress={() => adjust(-15)}
            />
            <TvButton
              compactAction
              title="−1"
              accessibilityLabel="减少 1 分钟"
              onPress={() => adjust(-1)}
            />
            <Text style={styles.tvText}>
              {t("sleep.minutes", { count: minutes })}
            </Text>
            <TvButton
              compactAction
              title="+1"
              accessibilityLabel="增加 1 分钟"
              onPress={() => adjust(1)}
            />
            <TvButton
              compactAction
              title="+15"
              accessibilityLabel="增加 15 分钟"
              onPress={() => adjust(15)}
            />
          </View>
        )}
        {preview && (
          <Text style={styles.tvText}>
            {t("sleep.preview", { time: preview })}
          </Text>
        )}
      </TvDialog>
    );
  }
  return (
    <Modal
      visible
      transparent
      animationType="fade"
      supportedOrientations={["portrait", "landscape"]}
      onRequestClose={close}
    >
      <View style={styles.scrim}>
        <Pressable
          style={StyleSheet.absoluteFill}
          accessibilityRole="button"
          accessibilityLabel={t("common.cancel")}
          onPress={close}
        />
        <ScrollView
          keyboardShouldPersistTaps="handled"
          bounces={false}
          style={styles.sheet}
          contentContainerStyle={styles.content}
        >
          <View accessibilityViewIsModal style={styles.contentBody}>
            <Text accessibilityRole="header" style={theme.heading}>
              {t("sleep.title")}
            </Text>
            <Text style={theme.body}>
              {activeUntil ? activeUntil : t("sleep.off")}
            </Text>
            <View style={styles.choices}>
              {SLEEP_PRESETS.map((value) => (
                <Button
                  key={value}
                  compact
                  label={t("sleep.minutes", { count: value })}
                  selected={!custom && minutes === value}
                  onPress={() => select(value)}
                />
              ))}
              <Button
                compact
                label={t("sleep.custom")}
                selected={custom}
                onPress={showCustom}
              />
            </View>
            {custom && (
              <View style={styles.choices}>
                <View style={[theme.fieldGroup, styles.durationField]}>
                  <Text style={theme.fieldLabel}>{t("sleep.hoursField")}</Text>
                  <TextInput
                    value={hours}
                    onChangeText={(value) => setHours(value.replace(/\D/g, ""))}
                    keyboardType="number-pad"
                    accessibilityLabel={t("sleep.hoursField")}
                    maxLength={1}
                    style={theme.input}
                  />
                </View>
                <View style={[theme.fieldGroup, styles.durationField]}>
                  <Text style={theme.fieldLabel}>
                    {t("sleep.minutesField")}
                  </Text>
                  <TextInput
                    value={minutePart}
                    onChangeText={(value) =>
                      setMinutePart(value.replace(/\D/g, ""))
                    }
                    keyboardType="number-pad"
                    accessibilityLabel={t("sleep.minutesField")}
                    maxLength={2}
                    style={theme.input}
                  />
                </View>
                {!valid && (
                  <Text style={theme.muted} accessibilityLiveRegion="polite">
                    {t("sleep.customHint")}
                  </Text>
                )}
              </View>
            )}
            {preview && (
              <Text style={theme.muted}>
                {t("sleep.preview", { time: preview })}
              </Text>
            )}
            <View style={styles.choices}>
              <Button secondary label={t("common.cancel")} onPress={close} />
              {activeUntil && (
                <Button
                  secondary
                  label={t("sleep.cancel")}
                  onPress={cancelTimer}
                />
              )}
              <Button
                label={t("sleep.start")}
                disabled={!valid}
                onPress={start}
              />
            </View>
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}

const useStyles = createThemedStyles(({ colors }) => ({
  scrim: {
    flex: 1,
    justifyContent: "flex-end",
    alignItems: "center",
    backgroundColor: "#0008",
    padding: 16,
  },
  sheet: {
    flexGrow: 0,
    width: "100%",
    maxWidth: 520,
    maxHeight: "95%",
    backgroundColor: colors.surface,
    borderRadius: 16,
  },
  content: { padding: 20 },
  contentBody: { gap: 12 },
  choices: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 8,
  },
  warningHost: {
    position: "absolute",
    top: "12%",
    left: 12,
    right: 12,
    alignItems: "center",
    zIndex: 100,
  },
  warningCard: {
    maxWidth: 460,
    backgroundColor: colors.surface,
    borderColor: colors.line,
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 8,
    elevation: 8,
  },
  durationField: { minWidth: 80 },
  tvText: { color: colors.text, fontSize: 16 },
}));

export function SleepWarning({ timer }: { timer: SleepTimer }) {
  const styles = useStyles();
  const { styles: theme } = useTheme();
  return (
    <View
      style={styles.warningHost}
      pointerEvents="box-none"
      testID="sleep-timer-warning"
    >
      <View style={styles.warningCard}>
        <Text style={theme.body} accessibilityLiveRegion="polite">
          {t("sleep.warning")}
        </Text>
        <View style={styles.choices}>
          <Button compact label={t("sleep.extend")} onPress={timer.extend} />
          <Button
            compact
            secondary
            label={t("sleep.cancel")}
            onPress={timer.cancel}
          />
        </View>
      </View>
    </View>
  );
}
