import path from 'node:path';

import type { CaptureKind } from '../contracts';

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
export const MAX_AUDIO_BYTES = 10 * 1024 * 1024;
export const MAX_AUDIO_SECONDS = 60;

interface SupportedFile {
  kind: 'image' | 'document' | 'audio';
  extensions: readonly string[];
  mimeTypes: readonly string[];
  signatureMatches: (buffer: Buffer) => boolean;
}

const SUPPORTED_FILES: readonly SupportedFile[] = [
  {
    kind: 'image',
    extensions: ['.jpg', '.jpeg'],
    mimeTypes: ['image/jpeg'],
    signatureMatches: (buffer) =>
      buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff,
  },
  {
    kind: 'image',
    extensions: ['.png'],
    mimeTypes: ['image/png'],
    signatureMatches: (buffer) =>
      buffer.length >= 8 &&
      buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  },
  {
    kind: 'document',
    extensions: ['.pdf'],
    mimeTypes: ['application/pdf'],
    signatureMatches: (buffer) => buffer.length >= 5 && buffer.subarray(0, 5).toString('ascii') === '%PDF-',
  },
  {
    kind: 'document',
    extensions: ['.docx'],
    mimeTypes: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
    signatureMatches: (buffer) =>
      buffer.length >= 4 &&
      buffer.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04])) &&
      buffer.includes(Buffer.from('word/')),
  },
  {
    kind: 'audio',
    extensions: ['.wav'],
    mimeTypes: ['audio/wav', 'audio/x-wav', 'audio/wave'],
    signatureMatches: (buffer) =>
      buffer.length >= 12 &&
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WAVE',
  },
  {
    kind: 'audio',
    extensions: ['.mp3'],
    mimeTypes: ['audio/mpeg'],
    signatureMatches: (buffer) =>
      buffer.length >= 3 &&
      (buffer.subarray(0, 3).toString('ascii') === 'ID3' ||
        (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0)),
  },
  {
    kind: 'audio',
    extensions: ['.m4a'],
    mimeTypes: ['audio/mp4', 'audio/x-m4a'],
    signatureMatches: (buffer) =>
      buffer.length >= 12 && buffer.subarray(4, 8).toString('ascii') === 'ftyp',
  },
  {
    kind: 'audio',
    extensions: ['.webm'],
    mimeTypes: ['audio/webm'],
    signatureMatches: (buffer) =>
      buffer.length >= 4 &&
      buffer.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])),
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
  captureKind,
}: {
  originalFilename: string;
  mimeType: string;
  buffer: Buffer;
  captureKind?: CaptureKind;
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

  if (
    (captureKind === 'photo' && format.kind !== 'image') ||
    (captureKind === 'document' && format.kind !== 'document') ||
    (captureKind === 'voice' && format.kind !== 'audio') ||
    captureKind === 'typed'
  ) {
    throw new UploadValidationError(
      'CAPTURE_KIND_MISMATCH',
      'The selected capture type does not match this file.'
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
