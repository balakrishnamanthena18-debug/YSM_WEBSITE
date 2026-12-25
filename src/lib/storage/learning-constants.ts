export const LEARNING_RESOURCES_BUCKET = 'learning-resources';
export const BUCKET_HARD_LIMIT_BYTES = 50 * 1024 * 1024; // 50 MB
export const DEFAULT_MAX_RESOURCE_BYTES = 25 * 1024 * 1024; // 25 MB

export function getMaxLearningResourceBytes(): number {
  const raw = Number(process.env.LEARNING_RESOURCE_MAX_BYTES);
  if (Number.isFinite(raw) && raw >= 1024 * 1024 && raw <= BUCKET_HARD_LIMIT_BYTES) {
    return Math.floor(raw);
  }
  return DEFAULT_MAX_RESOURCE_BYTES;
}

export type AllowedResourceExtension = 'pdf' | 'docx' | 'xlsx' | 'csv' | 'zip';

export const ALLOWED_RESOURCE_TYPES: Record<
  AllowedResourceExtension,
  { mimeTypes: string[]; label: string }
> = {
  pdf: { mimeTypes: ['application/pdf'], label: 'PDF Document' },
  docx: {
    mimeTypes: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
    label: 'Word Document',
  },
  xlsx: {
    mimeTypes: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
    label: 'Excel Workbook',
  },
  csv: { mimeTypes: ['text/csv', 'application/csv', 'text/plain'], label: 'CSV Dataset' },
  zip: { mimeTypes: ['application/zip', 'application/x-zip-compressed'], label: 'ZIP Archive' },
};
