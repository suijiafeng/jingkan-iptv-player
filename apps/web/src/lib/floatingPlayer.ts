/** Offsets are measured in CSS pixels from the available area's bottom-right corner. */
export type FloatingBox = { right: number; bottom: number; width: number };
export type FloatingBounds = { width: number; height: number };
export type FloatAction = 'move' | 'nw' | 'ne' | 'sw' | 'se';

const HEIGHT_PER_WIDTH = 9 / 16;
const MIN_WIDTH = 272;

function fitWidth(width: number, availableWidth: number, availableHeight: number): number {
  // The whole player must remain reachable even when the available area is tiny.
  const limit = Math.max(0, Math.min(availableWidth, availableHeight / HEIGHT_PER_WIDTH));
  return Math.min(limit, Math.max(MIN_WIDTH, width));
}

export function fitFloatingBox(box: FloatingBox, bounds: FloatingBounds): FloatingBox {
  const width = fitWidth(box.width, bounds.width, bounds.height);
  return {
    width,
    right: Math.max(0, Math.min(box.right, bounds.width - width)),
    bottom: Math.max(0, Math.min(box.bottom, bounds.height - width * HEIGHT_PER_WIDTH)),
  };
}

/** Apply total pointer displacement from the box at pointer-down. */
export function dragFloatingBox(
  box: FloatingBox,
  bounds: FloatingBounds,
  action: FloatAction,
  dx: number,
  dy: number
): FloatingBox {
  const start = fitFloatingBox(box, bounds);
  if (action === 'move') {
    return fitFloatingBox({
      width: start.width,
      right: start.right - dx,
      bottom: start.bottom - dy,
    }, bounds);
  }

  const east = action === 'ne' || action === 'se';
  const south = action === 'sw' || action === 'se';
  // Project the pointer onto the selected corner's 16:9 diagonal.
  const delta = ((east ? dx : -dx) + (south ? dy : -dy) * HEIGHT_PER_WIDTH)
    / (1 + HEIGHT_PER_WIDTH ** 2);
  const width = fitWidth(
    start.width + delta,
    east ? start.width + start.right : bounds.width - start.right,
    south ? start.width * HEIGHT_PER_WIDTH + start.bottom : bounds.height - start.bottom
  );
  const change = width - start.width;
  return {
    width,
    right: east ? Math.max(0, start.right - change) : start.right,
    bottom: south ? Math.max(0, start.bottom - change * HEIGHT_PER_WIDTH) : start.bottom,
  };
}
