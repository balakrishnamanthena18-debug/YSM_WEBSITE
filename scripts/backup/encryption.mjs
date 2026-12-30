import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export function resolveAgeBinary() {
  const goBin = path.join(process.env.HOME || '', 'go/bin/age');
  if (fs.existsSync(goBin)) return goBin;
  return 'age';
}

/**
 * Validates that the configured recipient is a public age1... key (never a private AGE-SECRET-KEY-1...).
 */
export function validatePublicAgeRecipient(recipient) {
  if (typeof recipient !== 'string') {
    throw new Error('SECURITY: Public age recipient is required.');
  }
  const trimmed = recipient.trim();
  if (trimmed.startsWith('AGE-SECRET-KEY-')) {
    throw new Error('SECURITY: Private age identity must NEVER be passed to the backup runner.');
  }
  if (!/^(age1[0-9a-z]{58}|age1pq1[0-9a-z]{200,})$/.test(trimmed)) {
    throw new Error('SECURITY: Invalid public age recipient format (expected age1... or age1pq1... bech32).');
  }
  return trimmed;
}

/**
 * Encrypts inputPath -> outputPath using age public-key AEAD, verifies output, sets 0600,
 * and deletes plaintext inputPath ONLY after encryption succeeds.
 */
export function encryptFileWithAge({
  inputPath,
  outputPath,
  publicRecipient,
  removePlaintext = true,
  ageBinary = resolveAgeBinary(),
}) {
  const recipient = validatePublicAgeRecipient(publicRecipient);
  if (!fs.existsSync(inputPath)) {
    throw new Error(`ENCRYPTION: Input file does not exist: ${inputPath}`);
  }

  const tmpOut = `${outputPath}.tmp`;
  try {
    execFileSync(ageBinary, ['-r', recipient, '-o', tmpOut, inputPath], {
      stdio: 'pipe',
      encoding: 'utf8',
    });

    const stat = fs.statSync(tmpOut);
    if (!stat.isFile() || stat.size === 0) {
      throw new Error(`ENCRYPTION: Produced empty ciphertext for ${path.basename(inputPath)}`);
    }

    fs.chmodSync(tmpOut, 0o600);
    fs.renameSync(tmpOut, outputPath);

    if (removePlaintext && fs.existsSync(inputPath)) {
      fs.unlinkSync(inputPath);
    }
    return outputPath;
  } catch (err) {
    if (fs.existsSync(tmpOut)) {
      try {
        fs.unlinkSync(tmpOut);
      } catch {}
    }
    throw err;
  }
}
