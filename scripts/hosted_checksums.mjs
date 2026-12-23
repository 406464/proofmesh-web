// Hash the final same-origin bytes, after build_hosted rewrites the scripts
// and updates the manifest. The client owns client.pyz.sha256.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const directory = process.argv[2];
if (!directory) throw new Error('Expected a hosted client directory');

for (const name of ['install.sh', 'install.ps1', 'client-bundle.json']) {
  const file = join(directory, name);
  const bytes = readFileSync(file);
  if (!bytes.length) throw new Error('Empty hosted asset ' + name);
  const digest = createHash('sha256').update(bytes).digest('hex');
  writeFileSync(file + '.sha256', digest + '\n', 'ascii');
}
