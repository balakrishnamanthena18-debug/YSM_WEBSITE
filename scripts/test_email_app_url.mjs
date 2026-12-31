import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const ROOT = process.cwd();

registerHooks({
  resolve(specifier, context, nextResolve) {
    let target = specifier;
    if (target.startsWith('@/')) {
      target = path.join(ROOT, 'src', target.slice(2));
    } else if (
      (target.startsWith('./') || target.startsWith('../')) &&
      context.parentURL?.startsWith('file://')
    ) {
      const parentDir = path.dirname(new URL(context.parentURL).pathname);
      target = path.resolve(parentDir, target);
    } else {
      return nextResolve(specifier, context);
    }
    for (const candidate of [target, `${target}.ts`, `${target}.tsx`, path.join(target, 'index.ts')]) {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return { url: pathToFileURL(candidate).href, shortCircuit: true };
      }
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.startsWith('file://') && url.endsWith('.ts')) {
      const filePath = new URL(url).pathname;
      const source = fs.readFileSync(filePath, 'utf8');
      const transpiled = ts.transpileModule(source, {
        compilerOptions: {
          module: ts.ModuleKind.ESNext,
          target: ts.ScriptTarget.ES2022,
          moduleResolution: ts.ModuleResolutionKind.Bundler,
          esModuleInterop: true,
        },
        fileName: filePath,
      });
      return { format: 'module', source: transpiled.outputText, shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});

const { getAppBaseUrl } = await import('../src/lib/email/mailer.ts');
const { buildStudentInvitationTemplate } = await import('../src/lib/email/templates.ts');

function withEnv(overrides, fn) {
  const keys = [
    'NODE_ENV',
    'VERCEL_ENV',
    'APP_URL',
    'NEXT_PUBLIC_APP_URL',
    'VERCEL_PROJECT_PRODUCTION_URL',
    'VERCEL_URL',
  ];
  const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
  for (const k of keys) {
    if (overrides[k] === undefined) delete process.env[k];
    else process.env[k] = overrides[k];
  }
  try {
    fn();
  } finally {
    for (const k of keys) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
}

let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

check('1. Production rejects ysmdemo.vercel.app and uses https://www.ysminfotech.com', () => {
  withEnv(
    {
      NODE_ENV: 'production',
      VERCEL_ENV: 'production',
      VERCEL_PROJECT_PRODUCTION_URL: 'ysmdemo.vercel.app',
      VERCEL_URL: 'ysmdemo-abc123.vercel.app',
    },
    () => {
      assert.equal(getAppBaseUrl(), 'https://www.ysminfotech.com');
    }
  );
});

check('2. Production with explicit APP_URL uses https://www.ysminfotech.com', () => {
  withEnv(
    {
      NODE_ENV: 'production',
      VERCEL_ENV: 'production',
      APP_URL: 'https://www.ysminfotech.com',
    },
    () => {
      assert.equal(getAppBaseUrl(), 'https://www.ysminfotech.com');
    }
  );
});

check('3. Production rejects ysmdemo.vercel.app even if set in APP_URL', () => {
  withEnv(
    {
      NODE_ENV: 'production',
      VERCEL_ENV: 'production',
      APP_URL: 'https://ysmdemo.vercel.app',
    },
    () => {
      assert.equal(getAppBaseUrl(), 'https://www.ysminfotech.com');
    }
  );
});

check('4. Non-Vercel production fails closed when only ysmdemo.vercel.app is present', () => {
  withEnv(
    {
      NODE_ENV: 'production',
      VERCEL_URL: 'ysmdemo.vercel.app',
    },
    () => {
      assert.equal(getAppBaseUrl(), null);
    }
  );
});

check('5. Preview deployment retains its Vercel preview URL', () => {
  withEnv(
    {
      NODE_ENV: 'production',
      VERCEL_ENV: 'preview',
      VERCEL_URL: 'ysm-preview-123.vercel.app',
    },
    () => {
      assert.equal(getAppBaseUrl(), 'https://ysm-preview-123.vercel.app');
    }
  );
});

check('6. Local development retains http://localhost:3000', () => {
  withEnv(
    {
      NODE_ENV: 'development',
      APP_URL: 'http://localhost:3000',
    },
    () => {
      assert.equal(getAppBaseUrl(), 'http://localhost:3000');
    }
  );
});

check('7. Activation email template contains canonical production links and never ysmdemo', () => {
  withEnv(
    {
      NODE_ENV: 'production',
      VERCEL_ENV: 'production',
      VERCEL_PROJECT_PRODUCTION_URL: 'ysmdemo.vercel.app',
    },
    () => {
      const baseUrl = getAppBaseUrl();
      assert.equal(baseUrl, 'https://www.ysminfotech.com');
      const tpl = buildStudentInvitationTemplate({
        recipientName: 'Test Learner',
        activationUrl: `${baseUrl}/activate-account?token=tok_sample_123`,
        portalUrl: `${baseUrl}/login`,
        supportEmail: 'info@ysminfotech.com',
      });
      assert.ok(tpl.html.includes('https://www.ysminfotech.com/activate-account?token=tok_sample_123'));
      assert.ok(tpl.html.includes('https://www.ysminfotech.com/login'));
      assert.ok(tpl.text.includes('https://www.ysminfotech.com/login'));
      assert.ok(!tpl.html.includes('ysmdemo.vercel.app'));
      assert.ok(!tpl.text.includes('ysmdemo.vercel.app'));
    }
  );
});

console.log(`\nSUMMARY: ${passed} passed, 0 failed`);
