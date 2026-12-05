export const CHANNEL_ROW_HEIGHT = 60;
const OVERSCAN_ROWS = 8;

export function visibleChannelWindow(count: number, top: number, viewportHeight: number) {
  const clamp = (index: number) => Math.max(0, Math.min(count, index));
  const first = clamp(Math.floor(-top / CHANNEL_ROW_HEIGHT));
  const last = clamp(Math.ceil((viewportHeight - top) / CHANNEL_ROW_HEIGHT));
  return {
    start: Math.max(0, first - OVERSCAN_ROWS),
    end: Math.min(count, last + OVERSCAN_ROWS),
  };
}
