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

export function useSleepStatus(deadline: number | null) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!deadline) return;
    let timeout: ReturnType<typeof setTimeout>;
    const refresh = () => {
      const timestamp = Date.now();
      setNow(timestamp);
      const remaining = deadline - timestamp;
      if (remaining > 0) timeout = setTimeout(refresh, remaining % 60_000 || 60_000);
    };
    timeout = setTimeout(refresh, 0);
    return () => clearTimeout(timeout);
  }, [deadline]);
  const count = deadline ? Math.ceil((deadline - now) / 60_000) : 0;
  return count > 0 ? t("sleep.remaining", { count }) : t("sleep.off");
}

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
  const [edited, setEdited] = useState(false);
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
  const activeUntil = timer.deadline !== null && timer.deadline > now;
  const stopTime =
    activeUntil && !edited ? timer.deadline! : now + minutes * 60_000;
  const summary = (
    <View>
      <Text style={theme.muted}>
        {t(timer.active ? "sleep.stopTime" : "sleep.duration")}
      </Text>
      <Text style={styles.time}>
        {valid
          ? timer.active
            ? formatTime(stopTime)
            : t("sleep.minutes", { count: minutes })
          : "—"}
      </Text>
    </View>
  );
  const hint = (
    <Text style={theme.muted}>
      {t(timer.active ? "sleep.reminder" : "sleep.idleHint")}
    </Text>
  );
  const actionLabel = t(
    !timer.active ? "sleep.save" : activeUntil ? "sleep.update" : "sleep.start",
  );
  const disabled = !valid || (activeUntil && !edited);
  const start = () => {
    if (timer.active) timer.start(minutes);
    else timer.saveDuration(minutes);
    close();
  };
  const cancelTimer = () => {
    timer.cancel();
    close();
  };
  const select = (value: number) => {
    setEdited(true);
    setDraft(value);
    setHours(String(Math.floor(value / 60)));
    setMinutePart(String(value % 60));
    setCustom(false);
  };
  const showCustom = () => setCustom(true);
  if (tv) {
    const adjust = (amount: number) => {
      setEdited(true);
      setDraft(Math.min(MAX_SLEEP_MINUTES, Math.max(1, minutes + amount)));
    };
    return (
      <TvDialog
        inset
        title={t("sleep.title")}
        actions={
          <>
            <TvButton title={t("sleep.close")} compactAction onPress={close} />
            {activeUntil && (
              <TvButton
                title={t("sleep.cancel")}
                compactAction
                onPress={cancelTimer}
              />
            )}
            <TvButton
              title={actionLabel}
              compactAction
              disabled={disabled}
              onPress={start}
            />
          </>
        }
      >
        {summary}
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
            preferred={custom && !SLEEP_PRESETS.includes(timer.lastMinutes)}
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
        {hint}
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
            <View style={styles.header}>
              <Text accessibilityRole="header" style={theme.heading}>
                {t("sleep.title")}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("sleep.close")}
                onPress={close}
                style={styles.close}
              >
                <Text style={styles.closeText}>×</Text>
              </Pressable>
            </View>
            {summary}
            <View style={styles.choices}>
              {SLEEP_PRESETS.map((value) => (
                <Button
                  key={value}
                  compact
                  secondary
                  label={
                    (minutes === value && !custom ? "✓ " : "") +
                    t("sleep.minutes", { count: value })
                  }
                  selected={!custom && minutes === value}
                  onPress={() => select(value)}
                />
              ))}
            </View>
            <Button
              compact
              label={t("sleep.custom")}
              selected={custom}
              onPress={showCustom}
            />
            {custom && (
              <View style={styles.choices}>
                <View style={[theme.fieldGroup, styles.durationField]}>
                  <Text style={theme.fieldLabel}>{t("sleep.hoursField")}</Text>
                  <TextInput
                    value={hours}
                    onChangeText={(value) => {
                      setEdited(true);
                      setHours(value.replace(/\D/g, ""));
                    }}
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
                    onChangeText={(value) => {
                      setEdited(true);
                      setMinutePart(value.replace(/\D/g, ""));
                    }}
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
            {hint}
            <Button label={actionLabel} disabled={disabled} onPress={start} />
            {activeUntil && (
              <Button
                secondary
                label={t("sleep.cancel")}
                onPress={cancelTimer}
              />
            )}
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}

const useStyles = createThemedStyles(({ colors }) => ({
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  close: {
    width: 44,
    height: 44,
    justifyContent: "center",
    alignItems: "center",
  },
  closeText: { color: colors.muted, fontSize: 24 },
  time: {
    color: colors.text,
    fontSize: 36,
    fontWeight: "500",
    fontVariant: ["tabular-nums"],
  },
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
