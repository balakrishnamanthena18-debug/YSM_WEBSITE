import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {
  assertSafeRestoreTarget,
  createSupabaseRestoreClient,
  restoreStorageFromArchive,
  validateMimeType,
} from './backup/storage-restore.mjs';
import { extractPlacementAssetRef, reconcileDbAndStorage } from './backup/reconcile.mjs';

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ysm-storage-restore-test-'));
let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`PASS: ${name}`);
  } catch (err) {
    failed++;
    console.error(`FAIL: ${name} -> ${err.message}`);
  }
}

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function createFixtureArchive({ name, files, addSymlink = null }) {
  const srcDir = path.join(tmpRoot, `${name}_src`);
  fs.mkdirSync(srcDir, { recursive: true });
  const objects = [];

  for (const f of files) {
    const target = path.join(srcDir, f.bucket, f.path);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const buf = Buffer.from(f.content);
    fs.writeFileSync(target, buf);
    objects.push({
      bucket: f.bucket,
      path: f.path,
      size: buf.length,
      sha256: sha256(buf),
      mimeType: f.mimeType || 'application/octet-stream',
    });
  }

  if (addSymlink) {
    const linkPath = path.join(srcDir, addSymlink.linkName);
    fs.mkdirSync(path.dirname(linkPath), { recursive: true });
    fs.symlinkSync(addSymlink.target, linkPath);
  }

  const archivePath = path.join(tmpRoot, `${name}.tar.gz`);
  execFileSync('tar', ['-czf', archivePath, '-C', srcDir, '.'], { stdio: 'pipe' });
  return { archivePath, manifest: { storage: { objects } } };
}

async function withMockHttpServer(handler, fn) {
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

try {
  // 1. Valid dry-run
  await test('1. Valid Storage archive dry-run succeeds without calling upload', async () => {
    const { archivePath, manifest } = createFixtureArchive({
      name: 'valid_dry',
      files: [{ bucket: 'learning-resources', path: 'resources/2026/12/sample.pdf', content: '%PDF-1.4', mimeType: 'application/pdf' }],
    });
    const report = await restoreStorageFromArchive({ archivePath, manifest, targetUrl: 'http://127.0.0.1:54321' });
    assert.equal(report.dryRun, true);
    assert.equal(report.planned.length, 1);
    assert.equal(report.uploaded.length, 0);
    assert.equal(report.planned[0].mimeType, 'application/pdf');
  });

  // 2. Incorrect SHA-256
  await test('2. Incorrect SHA-256 is rejected', async () => {
    const { archivePath, manifest } = createFixtureArchive({
      name: 'bad_sha',
      files: [{ bucket: 'placement-assets', path: 'candidates/a.webp', content: 'abc', mimeType: 'image/webp' }],
    });
    manifest.storage.objects[0].sha256 = '0'.repeat(64);
    await assert.rejects(() => restoreStorageFromArchive({ archivePath, manifest, dryRun: true }), /RESTORE_SHA256_MISMATCH/);
  });

  // 3. Incorrect file size
  await test('3. Incorrect file size is rejected', async () => {
    const { archivePath, manifest } = createFixtureArchive({
      name: 'bad_size',
      files: [{ bucket: 'placement-assets', path: 'candidates/b.webp', content: 'hello', mimeType: 'image/webp' }],
    });
    manifest.storage.objects[0].size = 999;
    await assert.rejects(() => restoreStorageFromArchive({ archivePath, manifest, dryRun: true }), /RESTORE_SIZE_MISMATCH/);
  });

  // 4. Duplicate object paths
  await test('4. Duplicate object paths in manifest are rejected', async () => {
    const { archivePath, manifest } = createFixtureArchive({
      name: 'dup',
      files: [{ bucket: 'placement-assets', path: 'candidates/c.png', content: 'png', mimeType: 'image/png' }],
    });
    manifest.storage.objects.push({ ...manifest.storage.objects[0] });
    await assert.rejects(() => restoreStorageFromArchive({ archivePath, manifest, dryRun: true }), /RESTORE_MANIFEST_DUPLICATE/);
  });

  // 5. Path traversal
  await test('5. Path traversal in manifest is rejected', async () => {
    const { archivePath, manifest } = createFixtureArchive({
      name: 'trav',
      files: [{ bucket: 'placement-assets', path: 'candidates/d.png', content: 'png', mimeType: 'image/png' }],
    });
    manifest.storage.objects[0].path = '../escape.png';
    await assert.rejects(() => restoreStorageFromArchive({ archivePath, manifest, dryRun: true }), /SECURITY: Path traversal/);
  });

  // 6. Symlink entry
  await test('6. Symlink entry in archive is rejected before extraction', async () => {
    const { archivePath, manifest } = createFixtureArchive({
      name: 'symlink',
      files: [{ bucket: 'placement-assets', path: 'candidates/e.png', content: 'png', mimeType: 'image/png' }],
      addSymlink: { linkName: 'placement-assets/candidates/evil-link.png', target: '/etc/passwd' },
    });
    await assert.rejects(() => restoreStorageFromArchive({ archivePath, manifest, dryRun: true }), /RESTORE_ARCHIVE_UNSAFE/);
  });

  // 7. Missing archive file
  await test('7. Missing archive file referenced by manifest is rejected', async () => {
    const { archivePath, manifest } = createFixtureArchive({
      name: 'missing',
      files: [{ bucket: 'learning-resources', path: 'resources/2026/12/a.pdf', content: 'pdf', mimeType: 'application/pdf' }],
    });
    manifest.storage.objects.push({
      bucket: 'learning-resources',
      path: 'resources/2026/12/missing.pdf',
      size: 3,
      sha256: 'a'.repeat(64),
      mimeType: 'application/pdf',
    });
    await assert.rejects(() => restoreStorageFromArchive({ archivePath, manifest, dryRun: true }), /RESTORE_MISSING_IN_ARCHIVE/);
  });

  // 8. Two-phase atomicity: object #2 invalid SHA-256 -> ZERO uploads (H-02)
  await test('8. Object #2 invalid SHA-256 causes ZERO uploads', async () => {
    const { archivePath, manifest } = createFixtureArchive({
      name: 'two_phase_fail',
      files: [
        { bucket: 'learning-resources', path: 'resources/2026/12/ok.pdf', content: 'okpdf', mimeType: 'application/pdf' },
        { bucket: 'placement-assets', path: 'candidates/bad.webp', content: 'badwebp', mimeType: 'image/webp' },
      ],
    });
    manifest.storage.objects[1].sha256 = 'f'.repeat(64);
    let uploadCalls = 0;
    const mockClient = {
      objectExists: async () => false,
      uploadObject: async () => { uploadCalls++; return { conflict: false }; },
    };
    await assert.rejects(
      () => restoreStorageFromArchive({ archivePath, manifest, targetUrl: 'http://127.0.0.1:54321', storageClient: mockClient, dryRun: false }),
      /RESTORE_SHA256_MISMATCH/
    );
    assert.equal(uploadCalls, 0);
  });

  // 9. Partial upload failure report (H-02)
  await test('9. Partial upload failure attaches partialReport with uploaded/failed/remaining', async () => {
    const { archivePath, manifest } = createFixtureArchive({
      name: 'partial_upload',
      files: [
        { bucket: 'learning-resources', path: 'resources/2026/12/f1.pdf', content: '1', mimeType: 'application/pdf' },
        { bucket: 'learning-resources', path: 'resources/2026/12/f2.pdf', content: '2', mimeType: 'application/pdf' },
        { bucket: 'learning-resources', path: 'resources/2026/12/f3.pdf', content: '3', mimeType: 'application/pdf' },
      ],
    });
    let count = 0;
    const mockClient = {
      objectExists: async () => false,
      uploadObject: async () => {
        count++;
        if (count === 2) throw new Error('RESTORE_UPLOAD_HTTP_500');
        return { conflict: false };
      },
    };
    let caught;
    try {
      await restoreStorageFromArchive({ archivePath, manifest, targetUrl: 'http://127.0.0.1:54321', storageClient: mockClient, dryRun: false });
    } catch (err) {
      caught = err;
    }
    assert.ok(caught && /RESTORE_PARTIAL_FAILURE/.test(caught.message));
    assert.equal(caught.partialReport.uploaded.length, 1);
    assert.equal(caught.partialReport.failedObject, 'learning-resources/resources/2026/12/f2.pdf');
    assert.deepEqual(caught.partialReport.remainingObjects, ['learning-resources/resources/2026/12/f3.pdf']);
  });

  // 10. No overwrite after conflict
  await test('10. Existing objects are skipped with MIME preserved when allowOverwrite=false', async () => {
    const { archivePath, manifest } = createFixtureArchive({
      name: 'mime_conflict',
      files: [
        { bucket: 'learning-resources', path: 'resources/2026/12/doc.pdf', content: 'pdfdata', mimeType: 'application/pdf' },
        { bucket: 'placement-assets', path: 'candidates/photo.webp', content: 'webpdata', mimeType: 'image/webp' },
      ],
    });
    const uploaded = [];
    const mockClient = {
      objectExists: async ({ objectPath }) => objectPath.endsWith('photo.webp'),
      uploadObject: async (args) => { uploaded.push(args); return { conflict: false }; },
    };
    const report = await restoreStorageFromArchive({
      archivePath,
      manifest,
      targetUrl: 'http://127.0.0.1:54321',
      storageClient: mockClient,
      dryRun: false,
      allowOverwrite: false,
    });
    assert.equal(report.uploaded.length, 1);
    assert.equal(uploaded[0].contentType, 'application/pdf');
    assert.equal(uploaded[0].allowOverwrite, false);
    assert.deepEqual(report.conflicts, ['placement-assets/candidates/photo.webp']);
  });

  // 11. HTTP POST timeout (H-01)
  await test('11. Upload timeout aborts safely without leaking credentials', async () => {
    await withMockHttpServer(
      (_req, res) => { setTimeout(() => { res.statusCode = 200; res.end(); }, 500); },
      async (url) => {
        const client = createSupabaseRestoreClient({ targetUrl: url, serviceRoleKey: 'SECRET_KEY_123', timeoutMs: 80 });
        await assert.rejects(
          () => client.uploadObject({ bucket: 'learning-resources', objectPath: 'a.pdf', buffer: Buffer.from('x'), contentType: 'application/pdf', allowOverwrite: false }),
          (err) => {
            assert.match(err.message, /RESTORE_HTTP_TIMEOUT/);
            assert.ok(!err.message.includes('SECRET_KEY_123'));
            return true;
          }
        );
      }
    );
  });

  // 11b. HTTP HEAD timeout (H-01)
  await test('11b. HEAD objectExists timeout aborts safely without leaking credentials', async () => {
    await withMockHttpServer(
      (_req, res) => { setTimeout(() => { res.statusCode = 200; res.end(); }, 500); },
      async (url) => {
        const client = createSupabaseRestoreClient({ targetUrl: url, serviceRoleKey: 'SECRET_KEY_HEAD_456', timeoutMs: 80 });
        await assert.rejects(
          () => client.objectExists({ bucket: 'learning-resources', objectPath: 'a.pdf' }),
          (err) => {
            assert.match(err.message, /RESTORE_HTTP_TIMEOUT/);
            assert.ok(!err.message.includes('SECRET_KEY_HEAD_456'));
            return true;
          }
        );
      }
    );
  });

  // 12. HTTP 401, 403, 500 (H-01)
  for (const status of [401, 403, 500]) {
    await test(`12.${status}. HTTP ${status} fails closed`, async () => {
      await withMockHttpServer(
        (_req, res) => { res.statusCode = status; res.end('err'); },
        async (url) => {
          const client = createSupabaseRestoreClient({ targetUrl: url, serviceRoleKey: 'SECRET_KEY_123' });
          await assert.rejects(
            () => client.uploadObject({ bucket: 'learning-resources', objectPath: 'a.pdf', buffer: Buffer.from('x'), contentType: 'application/pdf', allowOverwrite: false }),
            new RegExp(`RESTORE_UPLOAD_HTTP_${status}`)
          );
        }
      );
    });
  }

  // 13. HTTP 307 & 308 redirect blocking (H-01)
  for (const status of [307, 308]) {
    await test(`13.${status}. HTTP ${status} redirect is blocked`, async () => {
      await withMockHttpServer(
        (_req, res) => { res.statusCode = status; res.setHeader('Location', 'https://evil.example/leak'); res.end(); },
        async (url) => {
          const client = createSupabaseRestoreClient({ targetUrl: url, serviceRoleKey: 'SECRET_KEY_123' });
          await assert.rejects(
            () => client.uploadObject({ bucket: 'learning-resources', objectPath: 'a.pdf', buffer: Buffer.from('x'), contentType: 'application/pdf', allowOverwrite: false }),
            /RESTORE_HTTP_REDIRECT_BLOCKED/
          );
        }
      );
    });
  }

  // 14. Invalid MIME type (M-02)
  await test('14. Invalid and CRLF MIME types are rejected', async () => {
    assert.throws(() => validateMimeType('application/pdf\r\nX-Injected: 1'), /RESTORE_INVALID_MIME/);
    assert.throws(() => validateMimeType('not-a-mime'), /RESTORE_INVALID_MIME/);
    assert.throws(() => validateMimeType(''), /RESTORE_INVALID_MIME/);
  });

  // 15. Excessive archive entry count (M-01)
  await test('15. Excessive archive entry count is rejected before extraction', async () => {
    const { archivePath, manifest } = createFixtureArchive({
      name: 'many_entries',
      files: [
        { bucket: 'placement-assets', path: 'candidates/1.png', content: '1', mimeType: 'image/png' },
        { bucket: 'placement-assets', path: 'candidates/2.png', content: '2', mimeType: 'image/png' },
      ],
    });
    await assert.rejects(
      () => restoreStorageFromArchive({ archivePath, manifest, dryRun: true, maxArchiveEntries: 1 }),
      /RESTORE_ARCHIVE_LIMIT/
    );
  });

  // 16. Excessive uncompressed size (M-01)
  await test('16. Excessive uncompressed size is rejected before extraction', async () => {
    const { archivePath, manifest } = createFixtureArchive({
      name: 'big_archive',
      files: [{ bucket: 'placement-assets', path: 'candidates/big.bin', content: '0123456789abcdef', mimeType: 'application/octet-stream' }],
    });
    await assert.rejects(
      () => restoreStorageFromArchive({ archivePath, manifest, dryRun: true, maxUncompressedBytes: 8 }),
      /RESTORE_ARCHIVE_LIMIT/
    );
  });

  // 17. Malformed manifest (M-03)
  await test('17. Malformed manifest is rejected', async () => {
    await assert.rejects(() => restoreStorageFromArchive({ archivePath: '/tmp/nope.tar.gz', manifest: null }), /RESTORE_MANIFEST/);
    await assert.rejects(() => restoreStorageFromArchive({ archivePath: '/tmp/nope.tar.gz', manifest: { storage: { objects: 'bad' } } }), /RESTORE_MANIFEST/);
  });

  // 18. Temp staging cleanup after extraction failure (L-01)
  await test('18. Temp staging directory is cleaned up after failure', async () => {
    const customTmp = path.join(tmpRoot, 'cleanup_check');
    fs.mkdirSync(customTmp, { recursive: true });
    const { archivePath, manifest } = createFixtureArchive({
      name: 'cleanup_fail',
      files: [{ bucket: 'placement-assets', path: 'candidates/z.webp', content: 'xyz', mimeType: 'image/webp' }],
    });
    manifest.storage.objects[0].sha256 = '1'.repeat(64);
    await assert.rejects(
      () => restoreStorageFromArchive({ archivePath, manifest, dryRun: true, tempRootDir: customTmp }),
      /RESTORE_SHA256_MISMATCH/
    );
    assert.equal(fs.readdirSync(customTmp).length, 0);
  });

  // 19. Prod & staging target rejection
  await test('19. Production and staging Supabase project references are rejected', async () => {
    assert.throws(() => assertSafeRestoreTarget('https://zktbvxkgupuqgunryvqg.supabase.co'), /RESTORE_TARGET_BLOCKED/);
    assert.throws(() => assertSafeRestoreTarget('https://rzylqqunimaqvjbboncv.supabase.co'), /RESTORE_TARGET_BLOCKED/);
    assert.throws(() => assertSafeRestoreTarget('https://example.com'), /RESTORE_TARGET_BLOCKED/);
  });

  // 20. Encoded path traversal + placement reconciliation (L-02)
  await test('20. Encoded traversal rejected and placement reconciliation accurate', async () => {
    const encoded = extractPlacementAssetRef(
      'https://example.supabase.co/storage/v1/object/public/placement-assets/candidates/%2e%2e/secret.webp'
    );
    assert.equal(encoded.kind, 'malformed');
    assert.equal(encoded.reason, 'encoded_path_traversal');

    const badPct = extractPlacementAssetRef(
      'https://example.supabase.co/storage/v1/object/public/placement-assets/candidates/%ZZ.webp'
    );
    assert.equal(badPct.kind, 'malformed');
    assert.equal(badPct.reason, 'invalid_percent_encoding');

    const res = reconcileDbAndStorage({
      dbReferences: [],
      storageObjects: [
        { bucket: 'placement-assets', path: 'candidates/present.webp' },
        { bucket: 'placement-assets', path: 'candidates/orphan.webp' },
      ],
      placementUrls: [
        'https://example.supabase.co/storage/v1/object/public/placement-assets/candidates/present.webp',
        'https://example.supabase.co/storage/v1/object/public/placement-assets/candidates/missing.webp',
        'https://cdn.example.com/logo.png?token=secret',
        '/logos/company.png',
        'https://example.supabase.co/storage/v1/object/public/placement-assets/%2e%2e/bad.webp',
      ],
    });
    assert.equal(res.ok, false);
    assert.ok(res.missingReferences.includes('placement-assets/candidates/missing.webp'));
    assert.ok(res.placementSummary.orphanedObjects.includes('placement-assets/candidates/orphan.webp'));
    assert.equal(res.placementSummary.externalUrlsCount, 1);
    assert.equal(res.placementSummary.malformedUrls.length, 1);
  });

  console.log(`\nSUMMARY: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exitCode = 1;
} finally {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
}
