import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db';
import { deleteAccountData } from '../delete';

const list = vi.fn();
const remove = vi.fn();
const rpc = vi.fn();
const from = vi.fn(() => ({ list, remove }));
const supabase = { storage: { from }, rpc } as unknown as SupabaseClient<Database>;

const files = (n: number, start = 0) => Array.from({ length: n }, (_, i) => ({ name: `f${start + i}.pdf` }));

beforeEach(() => {
  vi.clearAllMocks();
  list.mockResolvedValue({ data: files(2), error: null });
  remove.mockResolvedValue({ data: [], error: null });
  rpc.mockResolvedValue({ data: null, error: null });
});

describe('deleteAccountData', () => {
  it("removes the user's resume files, then deletes the account", async () => {
    expect(await deleteAccountData(supabase, 'u1')).toEqual({ error: null });
    expect(from).toHaveBeenCalledWith('resumes');
    expect(list).toHaveBeenCalledWith('u1', { limit: 1000, offset: 0 });
    expect(remove).toHaveBeenCalledWith(['u1/f0.pdf', 'u1/f1.pdf']);
    expect(rpc).toHaveBeenCalledWith('delete_my_account');
    expect(remove.mock.invocationCallOrder[0]).toBeLessThan(rpc.mock.invocationCallOrder[0]);
  });

  it('pages through a long folder before removing anything', async () => {
    list.mockResolvedValueOnce({ data: files(1000), error: null }).mockResolvedValueOnce({ data: files(3, 1000), error: null });
    expect(await deleteAccountData(supabase, 'u1')).toEqual({ error: null });
    expect(list).toHaveBeenNthCalledWith(2, 'u1', { limit: 1000, offset: 1000 });
    expect(remove).toHaveBeenCalledTimes(2);
    expect(remove.mock.calls[1][0]).toHaveLength(3);
  });

  it('skips the remove call when there are no files', async () => {
    list.mockResolvedValue({ data: [], error: null });
    expect(await deleteAccountData(supabase, 'u1')).toEqual({ error: null });
    expect(remove).not.toHaveBeenCalled();
    expect(rpc).toHaveBeenCalled();
  });

  it('keeps the account when the files can not be listed or removed', async () => {
    list.mockResolvedValueOnce({ data: null, error: { message: 'down' } });
    expect(await deleteAccountData(supabase, 'u1')).toEqual({ error: "Couldn't read your resume files: down" });
    remove.mockResolvedValueOnce({ data: null, error: { message: 'denied' } });
    expect(await deleteAccountData(supabase, 'u1')).toEqual({ error: "Couldn't delete your resume files: denied" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('reports a failed account deletion', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'boom' } });
    expect(await deleteAccountData(supabase, 'u1')).toEqual({ error: "Couldn't delete your account: boom" });
  });
});
