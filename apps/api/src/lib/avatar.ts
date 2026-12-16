/**
 * Avatar image processing
 */
import sharp from "sharp";
import { AVATAR_SIZE } from "../validation/uploads.js";

/**
 * Turn an uploaded image into a square AVATAR_SIZE WebP with no metadata.
 * Applies EXIF orientation before cropping, keeps only the first frame of
 * animated images, and refuses inputs over 40 MP. sharp strips EXIF, XMP and
 * ICC unless asked to keep them, so the GPS data from phone photos is dropped.
 * Throws if the input can't be decoded.
 */
export function processAvatar(input: Buffer): Promise<Buffer> {
  return sharp(input, { limitInputPixels: 40_000_000, animated: false })
    .rotate()
    .resize(AVATAR_SIZE, AVATAR_SIZE, { fit: "cover", position: "attention" })
    .webp({ quality: 85 })
    .toBuffer();
}
