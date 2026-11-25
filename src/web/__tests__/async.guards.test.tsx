import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useResource } from '../useResource';
import { UNCERTAIN_WRITE, useMutation, type MutationResult } from '../useMutation';
import { HttpError } from '../api';

function deferred<T>() { let resolve!: (v: T) => void; const promise = new Promise<T>(r => { resolve = r; }); return { promise, resolve }; }
describe('screen request guards', () => {
  let host: HTMLDivElement, root: Root;
  beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
  afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
  it('ignores_out_of_order_read_response', async () => {
    const first = deferred<string>(), second = deferred<string>();
    const load = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    function Screen() { const { resource, reload } = useResource<string>('same-key', load); return <><button onClick={reload}>تحديث</button><output>{resource.status === 'ready' ? resource.data : resource.status}</output></>; }
    await act(async () => root.render(<Screen />));
    await act(async () => host.querySelector('button')!.click());
    await act(async () => second.resolve('new')); await act(async () => first.resolve('old'));
    expect(host.querySelector('output')?.textContent).toBe('new');
  });
  it('aborts_read_when_screen_unmounts', async () => {
    let signal: AbortSignal | undefined; const pending = deferred<string>();
    function Screen() { useResource('key', s => { signal = s; return pending.promise; }); return null; }
    await act(async () => root.render(<Screen />)); expect(signal?.aborted).toBe(false);
    await act(async () => root.render(null)); expect(signal?.aborted).toBe(true); await act(async () => pending.resolve('fictional'));
  });
  it('does_not_fetch_when_resource_key_is_null', async () => {
    const load = vi.fn(async () => 'fictional');
    function Screen() { const { resource } = useResource(null, load); return <output>{resource.status}</output>; }
    await act(async () => root.render(<Screen />)); expect(load).not.toHaveBeenCalled(); expect(host.textContent).toBe('idle');
  });
  it('prevents_duplicate_mutation_requests', async () => {
    const pending = deferred<string>(), operation = vi.fn(() => pending.promise);
    let mutation!: ReturnType<typeof useMutation>;
    function Screen() { mutation = useMutation(); return null; }
    await act(async () => root.render(<Screen />));
    let first!: Promise<MutationResult<string>>, second!: Promise<MutationResult<string>>;
    await act(async () => { first = mutation.run(operation); second = mutation.run(operation); });
    expect(operation).toHaveBeenCalledTimes(1); await expect(second).resolves.toEqual({ status: 'busy' });
    await act(async () => pending.resolve('ok')); await expect(first).resolves.toEqual({ status: 'success', data: 'ok' });
  });
  it('does_not_retry_uncertain_write', async () => {
    const operation = vi.fn(async () => { throw new Error('FICTIONAL_PRIVATE_SENTINEL'); });
    let mutation!: ReturnType<typeof useMutation>;
    function Screen() { mutation = useMutation(); return null; }
    await act(async () => root.render(<Screen />));
    await act(async () => { expect(await mutation.run(operation)).toEqual({ status: 'uncertain', message: UNCERTAIN_WRITE }); });
    await act(async () => { expect(await mutation.run(operation)).toEqual({ status: 'uncertain', message: UNCERTAIN_WRITE }); });
    expect(operation).toHaveBeenCalledTimes(1); expect(mutation.uncertain).toBe(true);
    await act(async () => mutation.resetAfterReview());
    await act(async () => { await mutation.run(operation); }); expect(operation).toHaveBeenCalledTimes(2);
  });
  it('conflict_is_definite_and_not_uncertain', async () => {
    const operation = vi.fn(async () => { throw new HttpError(409, 'conflict'); });
    let mutation!: ReturnType<typeof useMutation>;
    function Screen() { mutation = useMutation(); return null; }
    await act(async () => root.render(<Screen />));
    await act(async () => { expect(await mutation.run(operation)).toMatchObject({ status: 'error', code: 'conflict' }); });
    expect(mutation.uncertain).toBe(false);
  });
  it('ignores_mutation_result_after_unmount', async () => {
    const pending = deferred<string>(); let mutation!: ReturnType<typeof useMutation>;
    function Screen() { mutation = useMutation(); return null; }
    await act(async () => root.render(<Screen />)); let result!: Promise<unknown>;
    await act(async () => { result = mutation.run(() => pending.promise); });
    await act(async () => root.render(null)); await act(async () => pending.resolve('fictional'));
    await expect(result).resolves.toEqual({ status: 'stale' });
  });
});
