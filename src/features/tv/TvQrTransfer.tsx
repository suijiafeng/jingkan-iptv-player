import {
  memo,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { ActivityIndicator, Text, View } from "react-native";
import { encodeQrMatrix } from "./qrMatrix";
import {
  finishTvTransfer,
  isTvTransferSupported,
  startTvTransferServer,
  stopTvTransferServer,
  subscribeTvTransfer,
  type TvTransferPayload,
  type TvTransferResult,
} from "./tvTransferNative";
import { createTvStyles, useTvTheme } from "./tvTheme";
import { TvButton, TvLayoutContext, TvTextScaleContext } from "./TvUi";
import type { TvSourceFocus } from "./useTvSourceFocus";

type Status =
  | { phase: "starting" }
  | { phase: "waiting"; matrix: boolean[][] }
  | { phase: "received" }
  | { phase: "error"; message: string; connecting?: boolean };

// 每行只画连续的黑色块，给四边各留四个模块的空白。
const QrCode = memo(function QrCode({ matrix }: { matrix: boolean[][] }) {
  const styles = useStyles();
  const [size, setSize] = useState(0);
  const modules = matrix.length + 8;
  const unit = Math.min(7, Math.floor(size / modules));
  const side = unit * modules;
  return (
    <View
      style={styles.codeArea}
      onLayout={({ nativeEvent: { layout } }) =>
        setSize(Math.min(layout.width, layout.height))
      }
    >
      {unit > 0 && (
        <View style={[styles.code, { width: side, height: side }]}>
          {matrix.map((row, rowIndex) =>
            row.map((dark, column) => {
              if (!dark || row[column - 1]) return null;
              let end = column + 1;
              while (row[end]) end++;
              return (
                <View
                  key={column}
                  style={[
                    styles.bar,
                    {
                      left: (column + 4) * unit,
                      top: (rowIndex + 4) * unit,
                      width: (end - column) * unit,
                      height: unit,
                    },
                  ]}
                />
              );
            }),
          )}
        </View>
      )}
    </View>
  );
});

export function TvQrTransfer({
  onReceive,
  focus,
  nextFocusRight,
  blocked,
  busy,
}: {
  onReceive: (payload: TvTransferPayload) => Promise<TvTransferResult>;
  focus: TvSourceFocus;
  nextFocusRight?: number;
  blocked: boolean;
  busy: boolean;
}) {
  const { tvColors } = useTvTheme();
  const styles = useStyles();
  const scale = useContext(TvTextScaleContext);
  const { compact, short } = useContext(TvLayoutContext);
  const supported = isTvTransferSupported();
  const [status, setStatus] = useState<Status>({ phase: "starting" });
  const [attempt, setAttempt] = useState(0);
  const retrying = useRef(false);
  const pending = useRef<{ token: string; payload: TvTransferPayload } | null>(
    null,
  );
  const currentFocus = useRef(focus);
  useLayoutEffect(() => {
    currentFocus.current = focus;
  }, [focus]);

  // 确认框关闭后才处理。开始处理后由本次保存负责回执，即使保存成功已退出添加页。
  useEffect(() => {
    if (blocked || status.phase !== "received" || !pending.current) return;
    const { token, payload } = pending.current;
    pending.current = null;
    const receive = async () => {
      const result = await onReceive(payload).catch(() => "failed" as const);
      try {
        await finishTvTransfer(token, result);
        setStatus({ phase: "starting" });
        setAttempt((value) => value + 1);
      } catch {
        setStatus({ phase: "error", message: "未能回传结果，请重新连接。" });
      }
    };
    void receive();
  }, [blocked, status, onReceive]);

  useEffect(() => {
    if (!supported) return;
    let closed = false;
    let token: string | undefined;
    let unsubscribe: (() => void) | undefined;
    const close = () => {
      if (closed) return;
      closed = true;
      unsubscribe?.();
      if (token) void stopTvTransferServer(token).catch(() => undefined);
      if (pending.current) {
        void finishTvTransfer(pending.current.token, "cancelled").catch(
          () => undefined,
        );
        pending.current = null;
      }
    };
    const start = async () => {
      try {
        const session = await startTvTransferServer();
        if (closed) {
          await stopTvTransferServer(session.token);
          return;
        }
        token = session.token;
        const matrix = encodeQrMatrix(session.url);
        unsubscribe = subscribeTvTransfer(token, (payload) => {
          if (closed) return;
          unsubscribe?.();
          token = undefined; // 原生端已停止监听，仅保留这一次提交的应答连接。
          pending.current = { token: session.token, payload };
          setStatus({ phase: "received" });
        });
        if (retrying.current) currentFocus.current.forget("qrRetry");
        retrying.current = false;
        setStatus({ phase: "waiting", matrix });
      } catch (cause) {
        if (closed) return;
        close();
        retrying.current = false;
        setStatus({
          phase: "error",
          message:
            cause instanceof Error && cause.message
              ? cause.message
              : "无法开启扫码，请检查电视网络。",
        });
      }
    };
    void start();
    return close;
  }, [attempt, supported]);

  const caption = [
    styles.caption,
    {
      fontSize: (compact ? 13 : 14) * scale,
      lineHeight: 20 * scale,
    },
  ];
  if (status.phase === "waiting" && !busy) {
    return (
      <>
        <QrCode matrix={status.matrix} />
        <Text style={caption}>
          {short
            ? "同一网络下用手机扫码"
            : "手机扫码发送链接或文件\n请与电视连接同一网络"}
        </Text>
      </>
    );
  }
  return (
    <View style={styles.placeholder}>
      {!supported ? (
        <Text style={caption}>当前版本不支持扫码，请手动输入订阅地址</Text>
      ) : status.phase === "error" ? (
        <>
          <Text accessibilityLiveRegion="polite" style={caption}>
            {status.message}
          </Text>
          <TvButton
            {...focus.bind("qrRetry")}
            nextFocusRight={nextFocusRight}
            title={status.connecting ? "正在连接…" : "重试连接"}
            disabled={blocked}
            compactAction
            onPress={() => {
              if (blocked || retrying.current) return;
              retrying.current = true;
              setStatus({ ...status, connecting: true });
              setAttempt((value) => value + 1);
            }}
          />
        </>
      ) : (
        <>
          <ActivityIndicator color={tvColors.accent} />
          {!busy && (
            <Text style={caption}>
              {status.phase === "starting"
                ? "正在生成二维码…"
                : "已收到手机来源"}
            </Text>
          )}
        </>
      )}
    </View>
  );
}

const useStyles = createTvStyles(({ tvColors }) => ({
  codeArea: {
    flex: 1,
    minHeight: 0,
    width: "100%",
    alignItems: "center",
    justifyContent: "center",
  },
  code: { backgroundColor: "#fff", borderRadius: 8 },
  bar: { position: "absolute", backgroundColor: "#08131d" },
  caption: { color: tvColors.secondary, textAlign: "center" },
  placeholder: {
    flex: 1,
    gap: 16,
    alignItems: "center",
    justifyContent: "center",
  },
}));
