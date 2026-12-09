import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const invokeFn = vi.fn();
vi.mock('../invokeWithTimeout', () => ({ invokeFn: (...a: unknown[]) => invokeFn(...a) }));
vi.mock('../supabase', () => ({ isSupabaseEnabled: true }));

import { INTEGRATIONS } from '../../config';
import { startVideo, pollVideo } from '../contentVideo';
import { newContentItem } from '../contentLibrary';

const base = newContentItem({ title: 'หัวข้อ', body: 'เนื้อหาปกติ ไม่มีคำเกินจริง', channel: 'social' });
const approved = { ...base, status: 'approved' as const };

describe('contentVideo (flag on, provider mocked)', () => {
  beforeEach(() => { invokeFn.mockReset(); INTEGRATIONS.videoGenLive = true; });
  afterEach(() => { INTEGRATIONS.videoGenLive = false; });

  it('rejects content that is not approved without calling the server', async () => {
    const r = await startVideo({ ...base, status: 'draft' });
    expect(r.ok).toBe(false);
    expect(invokeFn).not.toHaveBeenCalled();
  });
  it('rejects content failing guardrails without calling the server', async () => {
    const r = await startVideo({ ...approved, body: 'รับประกันผล 100%' });
    expect(r.ok).toBe(false);
    expect(invokeFn).not.toHaveBeenCalled();
  });
  it('returns the job id on success', async () => {
    invokeFn.mockResolvedValue({ data: { ok: true, jobId: 'j1', remaining: 2 } });
    expect(await startVideo(approved)).toEqual({ ok: true, jobId: 'j1', remaining: 2 });
  });
  it('maps server error codes to Thai reasons', async () => {
    invokeFn.mockResolvedValue({ data: { error: 'daily_limit_reached' } });
    const r = await startVideo(approved);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.reason).toContain('โควตา');
  });
  it('passes a FAILED job status through to the caller', async () => {
    invokeFn.mockResolvedValue({ data: { ok: true, status: 'FAILED' } });
    expect(await pollVideo('j1')).toEqual({ ok: true, status: 'FAILED', videoUrl: undefined });
  });
});
