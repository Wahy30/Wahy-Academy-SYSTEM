import { act, useLayoutEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpError, RequestError } from '../api';
import { UNCERTAIN_WRITE, useMutation, type MutationResult } from '../useMutation';
import { useResource, type Resource } from '../useResource';

function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(r => { resolve = r; }); return { promise, resolve }; }
describe('additional async guard coverage', () => {
  let host: HTMLDivElement, root: Root;
  beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
  afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
  it('only_4xx_http_errors_are_definite_and_uncertain_writes_require_review', async () => {
    let mutation!: ReturnType<typeof useMutation>;
    function Screen() { mutation = useMutation(); return null; }
    await act(async () => root.render(<Screen />));
    const save = vi.fn(async () => 'fictional-saved');
    for (const error of [new HttpError(400, 'validation'), new HttpError(409, 'conflict'), new HttpError(429, 'rate_limited')]) {
      await act(async () => { expect(await mutation.run(async () => { throw error; })).toMatchObject({ status: 'error', code: error.code }); });
      expect(mutation.uncertain).toBe(false);
      await act(async () => { expect(await mutation.run(save)).toEqual({ status: 'success', data: 'fictional-saved' }); });
    }
    for (const error of [new HttpError(500, 'internal'), new HttpError(503, 'internal'), new RequestError()]) {
      const operation = vi.fn(async () => { throw error; });
      const previousSaves = save.mock.calls.length;
      await act(async () => { expect(await mutation.run(operation)).toEqual({ status: 'uncertain', message: UNCERTAIN_WRITE }); });
      expect(mutation.uncertain).toBe(true);
      await act(async () => { expect(await mutation.run(save)).toEqual({ status: 'uncertain', message: UNCERTAIN_WRITE }); });
      expect(operation).toHaveBeenCalledTimes(1); expect(save).toHaveBeenCalledTimes(previousSaves);
      await act(async () => mutation.resetAfterReview());
      expect(mutation.uncertain).toBe(false);
      await act(async () => { expect(await mutation.run(save)).toEqual({ status: 'success', data: 'fictional-saved' }); });
      expect(save).toHaveBeenCalledTimes(previousSaves + 1);
    }
  });
  it('aborts_in_flight_mutation_signal_on_unmount', async () => {
    const pending = deferred<string>(), operation = vi.fn((_signal: AbortSignal) => pending.promise);
    let mutation!: ReturnType<typeof useMutation>, result!: Promise<MutationResult<string>>;
    function Screen() { mutation = useMutation(); return null; }
    await act(async () => root.render(<Screen />));
    await act(async () => { result = mutation.run(operation); });
    expect(operation).toHaveBeenCalledTimes(1);
    const signal = operation.mock.calls[0][0], aborted = vi.fn();
    signal.addEventListener('abort', aborted);
    expect(signal.aborted).toBe(false);
    await act(async () => root.render(null));
    expect(signal.aborted).toBe(true); expect(aborted).toHaveBeenCalledTimes(1);
    await act(async () => pending.resolve('fictional-saved'));
    await expect(result).resolves.toEqual({ status: 'stale' });
  });
  it('never_exposes_previous_resource_on_key_or_revision_change', async () => {
    const first = deferred<string>(), second = deferred<string>(), refreshed = deferred<string>();
    const loadFirst = vi.fn(() => first.promise), loadSecond = vi.fn().mockReturnValueOnce(second.promise).mockReturnValueOnce(refreshed.promise);
    const commits: Resource<string>[] = [];
    function Screen({ resourceKey }: { resourceKey: string }) {
      const { resource, reload } = useResource<string>(resourceKey, resourceKey === 'fictional-a' ? loadFirst : loadSecond);
      // Capture each committed view before passive effects can hide a stale ready result.
      useLayoutEffect(() => { commits.push(resource); });
      return <><button type="button" onClick={reload}>تحديث</button><output>{resource.status === 'ready' ? resource.data : resource.status}</output></>;
    }
    const visible = () => host.querySelector('output')?.textContent;
    const expectOnlyLoading = () => {
      expect(commits.length).toBeGreaterThan(0);
      for (const resource of commits) expect(resource).toEqual({ status: 'loading' });
      expect(visible()).toBe('loading');
    };
    await act(async () => root.render(<Screen resourceKey="fictional-a" />));
    await act(async () => first.resolve('fictional-old-data')); expect(visible()).toBe('fictional-old-data');
    commits.length = 0;
    await act(async () => root.render(<Screen resourceKey="fictional-b" />));
    expectOnlyLoading(); expect(loadSecond).toHaveBeenCalledTimes(1);
    await act(async () => second.resolve('fictional-new-data')); expect(visible()).toBe('fictional-new-data');
    commits.length = 0;
    await act(async () => host.querySelector('button')!.click());
    expectOnlyLoading(); expect(loadSecond).toHaveBeenCalledTimes(2);
    await act(async () => refreshed.resolve('fictional-refreshed-data')); expect(visible()).toBe('fictional-refreshed-data');
  });
});
