import React from "react";
import { ConsentDialog, type ConsentRequest } from "./ConsentDialog";
import { RISK } from "./confirm";

/** 联网知情许可分为两层：先用三条短说明涵盖服务器可见 IP、HTTP 可被查看或篡改，以及许可可撤销；完整说明再点一下即可展开，内容从未删减，只是折叠。使用移动数据时增加第四条，使同一次确认同时涵盖流量提醒，首次播放只问一次。 */
export const networkConsentRequest = (
  /** 设备当前可能正在使用移动数据。 */
  cellular: boolean,
): ConsentRequest<"allow" | "deny"> => ({
  title: "允许节目来源联网？",
  points: [
    "联网导入、播放和检测时，服务器会收到你的 IP 与请求",
    "未加密（HTTP）内容可能被查看或篡改",
    cellular
      ? "当前可能在用移动数据，会消耗流量"
      : "使用移动网络时可能产生流量费用",
    "随时可在设置里撤销",
  ],
  details: RISK,
  actions: [
    { label: "不用了", value: "deny" },
    { label: "允许", value: "allow" },
  ],
  dismissValue: "deny",
});

export function NetworkConsentDialog({
  visible,
  cellular,
  onAnswer,
}: {
  visible: boolean;
  cellular: boolean;
  onAnswer: (allowed: boolean) => void;
}) {
  return (
    <ConsentDialog
      visible={visible}
      request={networkConsentRequest(cellular)}
      onAnswer={(value) => onAnswer(value === "allow")}
    />
  );
}
