/**
 * Unit tests for avatar processing: square WebP, EXIF orientation applied,
 * no metadata kept, first frame only, undecodable input rejected.
 */
import { describe, it, expect } from "vitest";
import sharp from "sharp";
import { processAvatar } from "./avatar.js";
import { AVATAR_SIZE } from "../validation/uploads.js";

const RED = { r: 255, g: 0, b: 0 };
const BLUE = { r: 0, g: 0, b: 255 };

function solid(width: number, height: number, color = RED) {
  return sharp({ create: { width, height, channels: 3, background: color } });
}

/** 200x100 image, red top half, blue bottom half */
function redOverBlue() {
  return solid(200, 100, BLUE).composite([
    {
      input: {
        create: { width: 200, height: 50, channels: 3, background: RED },
      },
      top: 0,
      left: 0,
    },
  ]);
}

async function pixel(image: Buffer, x: number, y: number) {
  const { data, info } = await sharp(image)
    .raw()
    .toBuffer({ resolveWithObject: true });
  const i = (y * info.width + x) * info.channels;
  return { r: data[i]!, g: data[i + 1]!, b: data[i + 2]! };
}

async function expectSquareWebp(output: Buffer) {
  const meta = await sharp(output).metadata();
  expect(meta.format).toBe("webp");
  expect(meta.width).toBe(AVATAR_SIZE);
  expect(meta.height).toBe(AVATAR_SIZE);
  return meta;
}

describe("processAvatar", () => {
  it("crops a landscape JPEG to a square WebP", async () => {
    await expectSquareWebp(
      await processAvatar(await solid(1200, 600).jpeg().toBuffer())
    );
  });

  it("applies EXIF orientation before cropping", async () => {
    // Orientation 6 = rotate 90° clockwise to display, so the red top
    // band ends up on the right.
    const input = await redOverBlue()
      .jpeg()
      .withMetadata({ orientation: 6 })
      .toBuffer();
    const output = await processAvatar(input);
    await expectSquareWebp(output);
    expect(
      (await pixel(output, AVATAR_SIZE - 20, AVATAR_SIZE / 2)).r
    ).toBeGreaterThan(200);
    expect((await pixel(output, 20, AVATAR_SIZE / 2)).b).toBeGreaterThan(200);
  });

  it("strips EXIF (including GPS) and ICC", async () => {
    const input = await solid(300, 300)
      .jpeg()
      .withExif({
        IFD0: { Make: "Apple" },
        IFD3: { GPSLatitudeRef: "N", GPSLatitude: "52/1 31/1 0/1" },
      })
      .withIccProfile("srgb")
      .toBuffer();
    const before = await sharp(input).metadata();
    expect(before.exif).toBeDefined();
    expect(before.icc).toBeDefined();

    const meta = await expectSquareWebp(await processAvatar(input));
    expect(meta.exif).toBeUndefined();
    expect(meta.icc).toBeUndefined();
  });

  it("handles a small PNG", async () => {
    await expectSquareWebp(
      await processAvatar(await solid(100, 100).png().toBuffer())
    );
  });

  it("keeps only the first frame of an animated GIF", async () => {
    const frames = await Promise.all([
      solid(64, 64, RED).png().toBuffer(),
      solid(64, 64, BLUE).png().toBuffer(),
    ]);
    const gif = await sharp(frames, { join: { animated: true } })
      .gif()
      .toBuffer();
    expect((await sharp(gif).metadata()).pages).toBe(2);

    const meta = await expectSquareWebp(await processAvatar(gif));
    expect(meta.pages ?? 1).toBe(1);
  });

  it("throws on bytes that are not an image", async () => {
    await expect(
      processAvatar(Buffer.from("definitely not a png"))
    ).rejects.toThrow();
  });
});
