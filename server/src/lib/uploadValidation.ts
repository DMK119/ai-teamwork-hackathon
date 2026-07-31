import path from 'node:path';

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

interface SupportedFile {
  extensions: readonly string[];
  mimeTypes: readonly string[];
  signatureMatches: (buffer: Buffer) => boolean;
}

const SUPPORTED_FILES: readonly SupportedFile[] = [
  {
    extensions: ['.jpg', '.jpeg'],
    mimeTypes: ['image/jpeg'],
    signatureMatches: (buffer) =>
      buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff,
  },
  {
    extensions: ['.png'],
    mimeTypes: ['image/png'],
    signatureMatches: (buffer) =>
      buffer.length >= 8 &&
      buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  },
  {
    extensions: ['.pdf'],
    mimeTypes: ['application/pdf'],
    signatureMatches: (buffer) => buffer.length >= 5 && buffer.subarray(0, 5).toString('ascii') === '%PDF-',
  },
  {
    extensions: ['.docx'],
    mimeTypes: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
    signatureMatches: (buffer) =>
      buffer.length >= 4 &&
      buffer.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04])) &&
      buffer.includes(Buffer.from('word/')),
  },
] as const;

export class UploadValidationError extends Error {
  constructor(
    public readonly code: string,
    message: string
  ) {
    super(message);
  }
}

export interface ValidatedUpload {
  extension: string;
  mimeType: string;
  safeFilename: string;
}

export function validateUpload({
  originalFilename,
  mimeType,
  buffer,
}: {
  originalFilename: string;
  mimeType: string;
  buffer: Buffer;
}): ValidatedUpload {
  if (buffer.length === 0) {
    throw new UploadValidationError('EMPTY_FILE', 'Choose a file that contains document data.');
  }

  const extension = path.extname(originalFilename).toLowerCase();
  const format = SUPPORTED_FILES.find((candidate) => candidate.extensions.includes(extension));
  if (!format || !format.mimeTypes.includes(mimeType.toLowerCase())) {
    throw new UploadValidationError(
      'UNSUPPORTED_FILE_TYPE',
      'Use a JPEG, PNG, PDF, or DOCX file with a matching file extension.'
    );
  }

  if (!format.signatureMatches(buffer)) {
    throw new UploadValidationError(
      'FILE_SIGNATURE_MISMATCH',
      'The file contents do not match its extension and file type.'
    );
  }

  const baseName = path.basename(originalFilename, extension);
  const safeBaseName = baseName
    .normalize('NFKD')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);

  return {
    extension,
    mimeType: format.mimeTypes[0],
    safeFilename: `${safeBaseName || 'source-document'}${extension === '.jpeg' ? '.jpg' : extension}`,
  };
}
