// شاشات السجل (الفاتورة المفتوحة والأسرة المفتوحة) بتعلن شريطها من خلال recordPanel + useToolbar:
// المسار «القسم › القائمة › السجل» بالتسمية الحقيقية، والمبدّل بيبدأ على «نموذج» ومعه «قائمة» بترجّع للقايمة.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { PanelHost, recordPanel, useToolbar } from '../shell/ControlPanel';
import { recordPagerProps } from '../control-panel/Pager';
import { invoiceRecordLabel } from '../../modules/billing/ui/invoice/InvoicePageScreen';

let host: HTMLDivElement, root: Root;
afterEach(() => { act(() => root?.unmount()); host?.remove(); vi.unstubAllGlobals(); vi.resetModules(); });

function RecordStub({ label, onBack }: { label: string; onBack: () => void }) {
  useToolbar(recordPanel(label, onBack), label);
  return <p>سجل</p>;
}

it('a record screen registers its breadcrumb and its form switcher through the panel host', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  const back = vi.fn();
  await act(async () => root.render(<PanelHost page="families" args={{}} onNavigate={() => {}}>
    <RecordStub label="أسرة النور" onBack={back} />
  </PanelHost>));
  await vi.waitFor(() => expect(host.querySelector('.control-panel-fallback')).toBeNull());
  // المسار: القسم › القائمة › السجل
  const crumbs = host.querySelector('.cp-crumbs')!;
  expect(crumbs.textContent).toContain('أسرة النور');
  expect(crumbs.textContent).not.toContain('undefined');
  expect(crumbs.textContent).not.toContain('null');
  const buttons = [...host.querySelectorAll<HTMLButtonElement>('.o_switch_view')];
  expect(buttons.map(b => b.getAttribute('aria-label'))).toEqual(['قائمة', 'نموذج']);
  expect(buttons.find(b => b.getAttribute('aria-label') === 'نموذج')!.getAttribute('aria-pressed')).toBe('true');
  await act(async () => buttons.find(b => b.getAttribute('aria-label') === 'قائمة')!.click());
  expect(back).toHaveBeenCalledTimes(1);
});

it('the record label is the real invoice reference, «مسودة» for a draft, and never the raw id', () => {
  expect(invoiceRecordLabel(false, 'INV/2026/00161')).toBe('INV/2026/00161');
  expect(invoiceRecordLabel(true, null)).toBe('مسودة');
  expect(invoiceRecordLabel(false, null)).toBe('—');
  // السجل اللي لسه بيحمّل: مفيش مسار سجل خالص بدل معرّف خام
  expect(recordPanel(null, () => {})).not.toHaveProperty('record');
  expect(recordPanel('INV/2026/00161', () => {})).toMatchObject({ record: { label: 'INV/2026/00161' }, view: { mode: 'form', available: ['form', 'list'] } });
});

it('record navigation never invents IDs or pages, and respects the busy gate', () => {
  const onOpen = vi.fn(), ids = ['a','b','c'];
  const config = { ids, scope: 'loaded-page' as const, currentId: 'b', onOpen };
  const pager = recordPagerProps(config)!;
  expect(pager.canPrev).toBe(true);
  expect(pager.canNext).toBe(true);
  pager.onPrev(); pager.onNext();
  expect(onOpen.mock.calls).toEqual([['a'],['c']]);
  onOpen.mockClear();
  const blocked = recordPagerProps({...config,disabled:true})!;
  expect(blocked.canPrev).toBe(false); expect(blocked.canNext).toBe(false);
  blocked.onPrev(); blocked.onNext();
  expect(onOpen).not.toHaveBeenCalled();
  const first = recordPagerProps({...config,currentId:'a'})!;
  const last = recordPagerProps({...config,currentId:'c'})!;
  expect(first.canPrev).toBe(false); expect(last.canNext).toBe(false);
  first.onPrev(); last.onNext();
  expect(onOpen).not.toHaveBeenCalled();
  expect(recordPagerProps({...config,currentId:'missing'})).toBeNull();
  expect(recordPagerProps({...config,ids:['a','b','b']})).toBeNull();
});
