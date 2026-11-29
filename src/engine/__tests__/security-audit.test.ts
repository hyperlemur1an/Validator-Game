import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

function walkTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '__tests__' || entry.name === 'node_modules') continue;
      out.push(...walkTsFiles(full));
    } else if (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx') || entry.name.endsWith('.css')) {
      out.push(full);
    }
  }
  return out;
}

describe('Zero-Outbound-Internet & Local-Only Security Audit', () => {
  const rootDir = path.resolve(__dirname, '../../..');

  it('contains zero Google Fonts, CDN links, external RPCs, or external fetch calls across src/', () => {
    const files = walkTsFiles(path.join(rootDir, 'src'));
    expect(files.length).toBeGreaterThan(10);

    for (const file of files) {
      const rel = path.relative(rootDir, file);
      const raw = fs.readFileSync(file, 'utf-8');
      // Strip block comments and single-line comments to inspect executable code only
      const codeOnly = raw
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/.*$/gm, '');

      expect(codeOnly, `External Google Font import in ${rel}`).not.toMatch(/next\/font\/google/i);
      expect(codeOnly, `External CDN/font URL in ${rel}`).not.toMatch(/fonts\.googleapis|fonts\.gstatic|unpkg\.com|cdnjs\.cloudflare|jsdelivr/i);
      expect(codeOnly, `External HTTP(S) URL in ${rel}`).not.toMatch(/https?:\/\//i);
      expect(codeOnly, `Active Neon network driver import in ${rel}`).not.toMatch(/from\s+['"]@neondatabase\/serverless['"]/);
    }
  });

  it('configures strict CSP headers in next.config.ts and 127.0.0.1 + NEXT_TELEMETRY_DISABLED=1 in package.json', () => {
    const nextCfg = fs.readFileSync(path.join(rootDir, 'next.config.ts'), 'utf-8');
    expect(nextCfg).toContain("default-src 'self'");
    expect(nextCfg).toContain("font-src 'self'");
    expect(nextCfg).toContain("connect-src 'self'");
    expect(nextCfg).toContain("Content-Security-Policy");

    const pkg = JSON.parse(
      fs.readFileSync(path.join(rootDir, 'package.json'), 'utf-8')
    ) as { scripts: Record<string, string> };
    expect(pkg.scripts.dev).toContain('127.0.0.1');
    expect(pkg.scripts.dev).toContain('NEXT_TELEMETRY_DISABLED=1');
    expect(pkg.scripts.start).toContain('127.0.0.1');
    expect(pkg.scripts.build).toContain('NEXT_TELEMETRY_DISABLED=1');
  });
});
