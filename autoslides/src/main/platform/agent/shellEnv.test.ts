import { describe, expect, it } from 'vitest';
import { agentEnv, parseEnvOutput } from './shellEnv';

describe('parseEnvOutput', () => {
  it('takes what is between the markers, with values that span lines', () => {
    const out = 'Welcome!\nFAKE=1\n__AS_ENV__\nPATH=/a:/b\nMULTI=one\ntwo = 2\nEMPTY=\nURL=http://x?a=b\n__AS_ENV_END__\nbye\n';
    expect(parseEnvOutput(out)).toEqual({ PATH: '/a:/b', MULTI: 'one\ntwo = 2', EMPTY: '', URL: 'http://x?a=b' });
  });

  it('is null when the shell did not get that far', () => {
    expect(parseEnvOutput('')).toBeNull();
    expect(parseEnvOutput('__AS_ENV__\nPATH=/a')).toBeNull();
  });
});

const LIMITS = { BASH_DEFAULT_TIMEOUT_MS: '300000', BASH_MAX_OUTPUT_LENGTH: '150000' };

describe('agentEnv', () => {
  it('puts the app’s commands first, over the shell’s PATH', () => {
    const env = agentEnv({ PATH: '/usr/bin', HOME: '/h' }, { PATH: '/x/bin:/usr/bin', HTTPS_PROXY: 'http://p' }, '/app/bin', 'darwin');
    expect(env).toEqual({ PATH: '/app/bin:/x/bin:/usr/bin', HOME: '/h', HTTPS_PROXY: 'http://p', ...LIMITS });
  });

  it('works without a shell, and with the Windows spelling', () => {
    expect(agentEnv({ Path: 'C:\\x' }, null, 'C:\\app', 'win32')).toEqual({ Path: 'C:\\app;C:\\x', ...LIMITS });
  });

  it('does not tell the agent it runs inside another', () => {
    const env = agentEnv({ CLAUDECODE: '1', CLAUDE_CODE_USE_BEDROCK: '1', CODEX_SANDBOX: 'seatbelt', CODEX_HOME: '/c' }, null, '/app/bin', 'linux');
    expect(env).toEqual({ CLAUDE_CODE_USE_BEDROCK: '1', CODEX_HOME: '/c', PATH: '/app/bin', ...LIMITS });
  });
});
