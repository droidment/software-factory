import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { GateCheckSpec } from './sapui5-to-rust/targets.js';

export function detectWorkspaceChecks(repoDir: string): GateCheckSpec[] {
  const checks: GateCheckSpec[] = [];
  if (existsSync(join(repoDir, 'Cargo.toml'))) {
    checks.push(
      { name: 'fmt', cmd: 'cargo fmt --all -- --check' },
      { name: 'clippy', cmd: 'cargo clippy --all-targets -- -D warnings' },
      { name: 'test', cmd: 'cargo test' },
    );
  }
  const pkgFile = join(repoDir, 'package.json');
  if (existsSync(pkgFile)) {
    try {
      const pkg = JSON.parse(readFileSync(pkgFile, 'utf8'));
      for (const name of ['lint', 'typecheck', 'test', 'build']) {
        if (pkg.scripts && pkg.scripts[name]) {
          checks.push({ name, cmd: `npm run ${name}` });
        }
      }
    } catch {
      // ignore invalid package.json
    }
  }
  if (existsSync(join(repoDir, 'go.mod'))) {
    checks.push({ name: 'go-vet', cmd: 'go vet ./...' }, { name: 'go-test', cmd: 'go test ./...' });
  }
  if (existsSync(join(repoDir, 'pyproject.toml')) || existsSync(join(repoDir, 'pytest.ini'))) {
    checks.push({ name: 'pytest', cmd: 'python3 -m pytest -q' });
  }
  return checks;
}
