/** Reserve room around TV controls, without letterboxing the video surface. */
export function getTvLayout(width: number, height: number) {
  const safeWidth = Math.max(0, width);
  const safeHeight = Math.max(0, height);
  const insetX = Math.min(
    safeWidth / 2,
    Math.round(Math.max(12, Math.min(32, safeWidth * 0.028))),
  );
  const insetY = Math.min(
    safeHeight / 2,
    Math.round(Math.max(10, Math.min(26, safeHeight * 0.033))),
  );
  return {
    x: insetX,
    y: insetY,
    compact: safeHeight < 500,
    short: safeHeight < 420,
    width: safeWidth,
    availableWidth: safeWidth - 2 * insetX,
  };
}

export function getTvPanelFrame(
  layout: ReturnType<typeof getTvLayout>,
  playing: boolean,
  settings: boolean,
) {
  const width = playing
    ? Math.min(
        layout.availableWidth,
        Math.max(settings ? 500 : 450, layout.width * (settings ? 0.62 : 0.53)),
      )
    : Math.min(layout.availableWidth, Math.max(layout.width * 0.8, 680), 1040);
  return {
    width,
    right: playing ? layout.x : (layout.width - width) / 2,
    top: layout.y,
    bottom: layout.y,
  };
}
