// 默认生成手机图标，`--tv` 和 `--web` 分别生成电视和 Web 图标。
// 四倍超采样让小尺寸启动图标仍保持清晰。
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");
const { Buffer } = require("node:buffer");
const root = path.dirname(require.resolve("../package.json"));
const CENTER = 512;
const MOBILE_SCALE = 0.9;
const TV_ICON_SCALE = 1.16;
const TV_ADAPTIVE_SCALE = 1.08;
const TV_BANNER_SCALE = 0.23;
const TRIANGLE = [
  [432, 260],
  [672, 400],
  [432, 540],
];
const TRIANGLE_CORNER_RADIUS = 20;
const RIPPLE_HALF_WIDTH = 13;
const RIPPLES = [
  { start: 312, end: 712, level: 650, opacity: 1 },
  { start: 372, end: 652, level: 710, opacity: 0.6 },
  { start: 432, end: 592, level: 770, opacity: 0.3 },
];
function distanceToSegment(pointX, pointY, [startX, startY], [endX, endY]) {
  const spanX = endX - startX,
    spanY = endY - startY;
  const along = Math.min(
    Math.max(
      ((pointX - startX) * spanX + (pointY - startY) * spanY) /
        (spanX * spanX + spanY * spanY),
      0,
    ),
    1,
  );
  return Math.hypot(
    pointX - (startX + along * spanX),
    pointY - (startY + along * spanY),
  );
}
function insideTriangle(pointX, pointY) {
  const sides = TRIANGLE.map(([startX, startY], index) => {
    const [endX, endY] = TRIANGLE[(index + 1) % TRIANGLE.length];
    return (
      (endX - startX) * (pointY - startY) - (endY - startY) * (pointX - startX)
    );
  });
  return sides.every((side) => side >= 0) || sides.every((side) => side <= 0);
}
// 返回 1024 画布上某一点处标志的不透明度，取值为 0..1。
function mark(pointX, pointY) {
  const nearEdge = TRIANGLE.some(
    (corner, index) =>
      distanceToSegment(
        pointX,
        pointY,
        corner,
        TRIANGLE[(index + 1) % TRIANGLE.length],
      ) <= TRIANGLE_CORNER_RADIUS,
  );
  if (nearEdge || insideTriangle(pointX, pointY)) return 1;
  let opacity = 0;
  for (const ripple of RIPPLES)
    if (
      distanceToSegment(
        pointX,
        pointY,
        [ripple.start, ripple.level],
        [ripple.end, ripple.level],
      ) <= RIPPLE_HALF_WIDTH
    )
      opacity = Math.max(opacity, ripple.opacity);
  return opacity;
}
function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++)
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, bytes) {
  const name = Buffer.from(type),
    size = Buffer.alloc(4),
    crc = Buffer.alloc(4);
  size.writeUInt32BE(bytes.length);
  crc.writeUInt32BE(crc32(Buffer.concat([name, bytes])));
  return Buffer.concat([size, name, bytes, crc]);
}
function png(width, height, scale, transparent = false) {
  const rowBytes = width * 4 + 1;
  const scan = Buffer.alloc(rowBytes * height);
  const centerX = width / 2;
  const centerY = height / 2;
  const background = [11, 17, 21];
  const foreground = [141, 229, 210];
  for (let vertical = 0; vertical < height; vertical++) {
    for (let horizontal = 0; horizontal < width; horizontal++) {
      let covered = 0;
      for (let subY = 0; subY < 4; subY++)
        for (let subX = 0; subX < 4; subX++) {
          covered += mark(
            (horizontal + (subX + 0.5) / 4 - centerX) / scale + CENTER,
            (vertical + (subY + 0.5) / 4 - centerY) / scale + CENTER,
          );
        }
      const fraction = covered / 16;
      const offset = vertical * rowBytes + horizontal * 4 + 1;
      for (let color = 0; color < 3; color++)
        scan[offset + color] = transparent
          ? foreground[color]
          : Math.round(
              background[color] +
                fraction * (foreground[color] - background[color]),
            );
      scan[offset + 3] = transparent ? Math.round(255 * fraction) : 255;
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", header),
    chunk("IDAT", zlib.deflateSync(scan)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function svg(width, height, scale) {
  const positionX = Number((width / 2 - CENTER * scale).toFixed(3));
  const positionY = Number((height / 2 - CENTER * scale).toFixed(3));
  const triangle = TRIANGLE.map(
    ([horizontal, vertical], index) =>
      `${index === 0 ? "M" : "L"}${horizontal} ${vertical}`,
  ).join("");
  const waves = RIPPLES.map(({ start, end, level, opacity }) => {
    const alpha = opacity === 1 ? "" : ` opacity="${opacity}"`;
    return `<path d="M${start} ${level}H${end}" stroke-width="${RIPPLE_HALF_WIDTH * 2}"${alpha}/>`;
  }).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}"><rect width="${width}" height="${height}" fill="#0b1115"/><g transform="translate(${positionX} ${positionY}) scale(${scale})" stroke="#8de5d2" stroke-linecap="round" stroke-linejoin="round"><path d="${triangle}Z" fill="#8de5d2" stroke-width="${TRIANGLE_CORNER_RADIUS * 2}"/>${waves}</g></svg>\n`;
}

function writeAsset(name, contents) {
  fs.writeFileSync(path.join(root, "assets", name), contents);
}

const tvBrand = svg(1024, 1024, TV_ICON_SCALE);
if (process.argv.includes("--web")) {
  fs.writeFileSync(path.join(root, "apps/web/src/assets/mark.svg"), tvBrand);
} else if (process.argv.includes("--tv")) {
  writeAsset("tv-brand.svg", tvBrand);
  writeAsset("tv-banner.svg", svg(320, 180, TV_BANNER_SCALE));
  writeAsset("tv-icon.png", png(1024, 1024, TV_ICON_SCALE));
  writeAsset("tv-adaptive-icon.png", png(1024, 1024, TV_ADAPTIVE_SCALE, true));
  writeAsset("tv-banner.png", png(320, 180, TV_BANNER_SCALE));
} else {
  writeAsset("brand.svg", svg(1024, 1024, MOBILE_SCALE));
  writeAsset("icon.png", png(1024, 1024, MOBILE_SCALE));
  writeAsset("adaptive-icon.png", png(1024, 1024, MOBILE_SCALE, true));
}
