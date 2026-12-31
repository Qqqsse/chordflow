import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { E2E_WORKER_TOKEN } from '../../../playwright.config';

const REPO = fileURLToPath(new URL('../../../', import.meta.url));
const WORKER_DIR = path.join(REPO, 'services/ai-worker');
const PYTHON =
  process.env.WORKER_PYTHON ??
  (existsSync(path.join(WORKER_DIR, '.venv/bin/python'))
    ? path.join(WORKER_DIR, '.venv/bin/python')
    : 'python3');

/** Runs `chordflow-worker run --drain` against the database-mode server. */
export function runWorker(
  baseURL: string,
  processor: 'mock' | 'baseline' = 'mock',
): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(PYTHON, ['-m', 'chordflow_worker', 'run', '--drain'], {
      cwd: WORKER_DIR,
      env: {
        NODE_ENV: 'test',
        PATH: process.env.PATH ?? '',
        PYTHONPATH: path.join(WORKER_DIR, 'src'),
        WORKER_API_BASE_URL: baseURL,
        WORKER_TOKEN: E2E_WORKER_TOKEN,
        WORKER_ID: processor === 'mock' ? 'e2e-cpu-mock' : 'e2e-baseline',
        WORKER_PROCESSOR_MODE: processor,
        WORKER_ARTIFACT_DIR: mkdtempSync(path.join(tmpdir(), 'chordflow-artifacts-')),
        WORKER_STAGE_DELAY_SECONDS: '0.4',
      },
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => (stdout += chunk.toString()));
    child.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString()));
    child.on('error', reject);
    child.on('close', (code) => {
      resolve({ code, stdout, stderr });
    });
  });
}
