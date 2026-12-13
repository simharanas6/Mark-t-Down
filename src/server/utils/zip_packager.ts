import JSZip from 'jszip';
import { buildZipArchiveFilename } from '../../shared/filename.ts';
import type { EnumeratedImage } from '../../shared/types.ts';

const SAFE_IMAGE_PATH_PATTERN = /^images\/img_\d{3,5}\.png$/;

export interface ZipPackageInput {
  markdown: string;
  images: Array<Pick<EnumeratedImage, 'relativePath' | 'base64Png'>>;
  title?: string;
  sourceLabel?: string;
}

export interface PackagedArchive {
  zipBuffer: Buffer;
  archiveFileName: string;
}

/**
 * Packages normalized `document.md` and `images/img_00X.png` assets into a
 * single `.zip` buffer matching the unified Mark't Down archive contract.
 */
export async function buildMarkdownZip(input: ZipPackageInput): Promise<Buffer> {
  const zip = new JSZip();

  zip.file('document.md', input.markdown ?? '', {
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  const imagesFolder = zip.folder('images');
  if (imagesFolder) {
    for (const img of input.images ?? []) {
      if (!SAFE_IMAGE_PATH_PATTERN.test(img.relativePath)) {
        throw new Error(`Invalid image archive path: ${img.relativePath}`);
      }
      const fileName = img.relativePath.slice('images/'.length);
      const buffer = Buffer.from(img.base64Png, 'base64');
      imagesFolder.file(fileName, buffer, { binary: true });
    }
  }

  return zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
}

/**
 * Packages the output of any adapter (`web_adapter`, `pdf_ocr_adapter`, or `video_adapter`)
 * into `<sanitized_title>_marktdown.zip` containing `document.md` at the root and
 * all enumerated images (`img_001.png`, ...) inside `/images/`.
 */
export async function packageExtractionArchive(input: ZipPackageInput): Promise<PackagedArchive> {
  const archiveFileName = buildZipArchiveFilename(
    input.markdown ?? '',
    input.title,
    input.sourceLabel,
  );
  const zipBuffer = await buildMarkdownZip(input);

  return {
    zipBuffer,
    archiveFileName,
  };
}
