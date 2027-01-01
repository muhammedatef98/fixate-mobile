const mockRpc = jest.fn();
const mockMfa = { listFactors: jest.fn(), unenroll: jest.fn(), enroll: jest.fn(), challengeAndVerify: jest.fn() };
jest.mock('../services/supabaseClient', () => ({
  supabase: { rpc: (...a: unknown[]) => mockRpc(...a), auth: { get mfa() { return mockMfa; } } },
}));
jest.mock('../utils/logger', () => ({ logger: { warn: jest.fn(), error: jest.fn() } }));

import { confirmCode, getSecondStep, isSecondStepPending, qrShape, startSetup } from '../services/secondStepService';

beforeEach(() => jest.resetAllMocks());

describe('second step for admins', () => {
  test('only blocks staff who still have something to do', () => {
    expect((['none', 'ok'] as const).map(isSecondStepPending)).toEqual([false, false]);
    expect((['setup', 'required', 'code'] as const).map(isSecondStepPending)).toEqual([true, true, true]);
  });

  test('an unreadable or unknown answer leaves the known state alone', async () => {
    mockRpc.mockResolvedValueOnce({ data: null, error: { code: 'PGRST202' } });
    expect(await getSecondStep()).toBeNull();
    mockRpc.mockResolvedValueOnce({ data: 'surprise', error: null });
    expect(await getSecondStep()).toBeNull();
    mockRpc.mockResolvedValueOnce({ data: 'code', error: null });
    expect(await getSecondStep()).toBe('code');
  });

  test('setup clears half-done attempts but never a working authenticator', async () => {
    mockMfa.listFactors.mockResolvedValue({ data: { all: [{ id: 'old', status: 'unverified' }, { id: 'good', status: 'verified' }] }, error: null });
    mockMfa.unenroll.mockResolvedValue({ error: null });
    mockMfa.enroll.mockResolvedValue({ data: { id: 'new', totp: { secret: 'S', uri: 'otpauth://x' } }, error: null });
    expect(await startSetup()).toEqual({ factorId: 'new', secret: 'S', uri: 'otpauth://x' });
    expect(mockMfa.unenroll.mock.calls).toEqual([[{ factorId: 'old' }]]);
  });

  test('tries each authenticator, and fails when none accepts the code', async () => {
    mockMfa.listFactors.mockResolvedValue({ data: { totp: [{ id: 'a' }, { id: 'b' }] }, error: null });
    mockMfa.challengeAndVerify.mockResolvedValueOnce({ error: new Error('wrong') }).mockResolvedValueOnce({ error: null });
    await expect(confirmCode('123456')).resolves.toBeUndefined();
    mockMfa.challengeAndVerify.mockResolvedValue({ error: new Error('wrong') });
    await expect(confirmCode('123456')).rejects.toThrow('wrong');
    mockMfa.listFactors.mockResolvedValue({ data: { totp: [] }, error: null });
    await expect(confirmCode('123456')).rejects.toThrow('no authenticator');
  });

  test('draws the QR on the device', () => {
    const qr = qrShape('otpauth://totp/Fixate:a?secret=ABC');
    expect(qr.size).toBeGreaterThan(20);
    expect(qr.path.startsWith('M0 0h1v1h-1z')).toBe(true);
  });
});
