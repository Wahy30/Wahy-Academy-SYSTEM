// اختبار الكومبوننت المشترك للاختيار القابل للبحث (٨ ديسمبر ٢٠٢٦).
// اللي بيتأكد هنا: الكتابة جزئية بتفلتر بالتطبيع العربي، الكيبورد بيختار، الخيار المقفول ما بيتختارش،
// والبحث بالسيرفر بيتنده بالكلمة اللي اتكتبت (مش فلترة محلية) وبيرجّع نتايجه في القايمة.
import { afterEach, expect, it, vi } from 'vitest';
import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { SearchSelect } from '../ui';

const settle = async (ms = 450) => { await act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); }); };
const type = async (box: HTMLInputElement, value: string) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(box, value);
    box.dispatchEvent(new Event('input', { bubbles: true }));
  });
};
const key = async (box: HTMLInputElement, name: string) => {
  await act(async () => { box.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true })); });
};
// ٩ ديسمبر ٢٠٢٦: القايمة بقت portal على body — بنقراها من المستند.
const shown = (_host: HTMLElement) => [...document.querySelectorAll('[role="option"]')].map((option) => option.textContent ?? '');

async function mount(element: React.ReactElement) {
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => root.render(element));
  const box = host.querySelector<HTMLInputElement>('[data-search-select-input]')!;
  return { host, root, box, close: async () => { await act(async () => root.unmount()); host.remove(); } };
}

// ٩ ديسمبر ٢٠٢٦: البحث بالسيرفر مش بيفضّي القايمة وهو شغال — الأسماء اللي الموظف شايفها بتفضل معروضة
// والتحميل بيبان كسطر تحتها. قبل الإصلاح كانت بتختفي مع كل طلب، وعلى نت بطيء الموظف يفتكر إن البحث باظ.
it('البحث بالسيرفر مش بيفضّي الأسماء المعروضة وهو شغال', async () => {
  let call = 0;
  const load = vi.fn(async () => {
    call += 1;
    if (call === 1) return { options: [{ key: 't1', label: 'مدرس أول' }], nextCursor: null };
    await new Promise((resolve) => setTimeout(resolve, 900));
    return { options: [{ key: 't2', label: 'مدرس تاني' }], nextCursor: null };
  });
  const { host, box, close } = await mount(<SearchSelect label="المدرس" value="" onChange={() => {}} load={load} />);
  await act(async () => { box.focus(); });
  await settle(500);
  expect(shown(host)).toContain('مدرس أول');
  await type(box, 'تاني');
  await settle(450);
  expect(load).toHaveBeenCalledTimes(2);
  expect(shown(host)).toContain('مدرس أول');
  await settle(900);
  expect(shown(host)).toContain('مدرس تاني');
  await close();
});

// ٩ ديسمبر ٢٠٢٦: عيب الستيدج — قايمة المدرس كانت بتختفي لوحدها بعد ثانيتين من الكتابة.
// القاعدة: القايمة تتقفل بس لما الموظف يختار، أو يدوس Esc، أو يدوس برّه. مفيش إغلاق بالوقت ولا بفقد فوكس عابر.
it('القايمة بتفضل مفتوحة بعد ما الكتابة تهدى، وفقد الفوكس العابر مش بيقفلها — الضغط برّه بس', async () => {
  const load = vi.fn(async () => ({ options: [{ key: 't1', label: 'مدرس QA-INSTINCT' }, { key: 't2', label: 'مدرس تاني' }], nextCursor: null }));
  const { host, box, close } = await mount(<SearchSelect label="المدرس" value="" onChange={() => {}} load={load} />);
  await act(async () => { box.focus(); });
  await type(box, 'QA');
  await settle(2600);
  expect(document.querySelector('[role="listbox"]')).not.toBeNull();
  expect(shown(host)).toContain('مدرس QA-INSTINCT');
  await act(async () => { box.blur(); });
  expect(document.querySelector('[role="listbox"]')).not.toBeNull();
  await act(async () => { document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); });
  expect(document.querySelector('[role="listbox"]')).toBeNull();
  await close();
});

// ٩ ديسمبر ٢٠٢٦: سبب التعطيل لازم يوصل لقارئ الشاشة — الحقل بيتوصل بعنصر الشرح بـ`aria-describedby`،
// ونفس السبب بيظهر بالماوس عبر `title`.
it('سبب التعطيل بيتوصل بقارئ الشاشة عبر describedBy وبيبان في title', async () => {
  const { box, close } = await mount(<>
    <span id="alloc-reason">اختار الأسرة الأول.</span>
    <SearchSelect label="الفاتورة" value="" onChange={() => {}} options={[{ key: 'a', label: 'INV/1' }]} describedBy="alloc-reason" title="اختار الأسرة الأول." />
  </>);
  expect(box.getAttribute('aria-describedby')).toBe('alloc-reason');
  expect(box.getAttribute('title')).toBe('اختار الأسرة الأول.');
  await close();
});

// ٩ ديسمبر ٢٠٢٦: عيب الستيدج — القايمة كانت بتقع تحت الهيدر الثابت لأنها جوه الحقل.
// الحل: portal على `document.body` بموضع ثابت وطبقة أعلى من الشريط، وفتح لفوق لما مفيش مكان تحت.
// نفس القاعدة على القايمة اللي جاية من `options` (زي قايمة المدرس في فورم الاشتراك، من غير `load`):
// الكتابة تهدى، الخانة تفقد الفوكس لوحدها، والقايمة لازم تفضل مفتوحة لحد ما الموظف يختار أو يدوس برّه.
it('قايمة المدرس (options من غير load): فقد الفوكس العابر مش بيقفلها، والضغط برّه بيقفلها', async () => {
  const { box, close } = await mount(<SearchSelect label="المدرس" value="" onChange={() => {}} options={[{ key: 't1', label: 'مدرس QA-INSTINCT' }, { key: 't2', label: 'مدرس تاني' }]} />);
  await act(async () => { box.focus(); });
  await type(box, 'QA');
  await settle(2600);
  expect(document.querySelector('[role="listbox"]')).not.toBeNull();
  expect([...document.querySelectorAll('[role="option"]')].map((o) => o.textContent)).toContain('مدرس QA-INSTINCT');
  await act(async () => { box.blur(); });
  expect(document.querySelector('[role="listbox"]')).not.toBeNull();
  await act(async () => { document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); });
  expect(document.querySelector('[role="listbox"]')).toBeNull();
  await close();
});

it('القايمة بتترسم في body مش جوه حاوية بتقص، وطبقتها أعلى من الشريط', async () => {
  const { box, close } = await mount(<div style={{ overflow: 'hidden', blockSize: 40 }}>
    <SearchSelect label="المدرس" value="" onChange={() => {}} options={[{ key: 'a', label: 'مدرس أ' }]} />
  </div>);
  await act(async () => { box.focus(); });
  const menu = document.querySelector<HTMLElement>('.search-select-menu')!;
  expect(menu).not.toBeNull();
  expect(menu.parentElement).toBe(document.body);
  expect(menu.closest('.search-select')).toBeNull();
  expect(menu.getAttribute('data-drop')).toBe('down');
  expect(menu.style.position).toBe('fixed');
  await close();
});

it('لو مفيش مكان تحت، القايمة بتفتح لفوق', async () => {
  const { box, close } = await mount(<SearchSelect label="المدرس" value="" onChange={() => {}} options={[{ key: 'a', label: 'مدرس أ' }]} />);
  box.getBoundingClientRect = () => ({ top: 700, bottom: 730, left: 10, right: 210, width: 200, height: 30, x: 10, y: 700, toJSON: () => ({}) }) as DOMRect;
  await act(async () => { box.focus(); });
  const menu = document.querySelector<HTMLElement>('.search-select-menu')!;
  expect(menu.getAttribute('data-drop')).toBe('up');
  expect(menu.style.bottom).not.toBe('');
  await close();
});

afterEach(() => {
  // القايمة بقت portal على body: لو تست وقع قبل `close()` بنشيل أي قايمة سايبة عشان ماتتسرّبش للتست اللي بعده.
  document.querySelectorAll('.search-select-menu').forEach((node) => node.remove());
  vi.unstubAllGlobals();
});

it('typing part of a name returns every close name, with Arabic normalization', async () => {
  const options = [{ key: 'a', label: 'أحمد علي' }, { key: 'b', label: 'هالة محمد' }, { key: 'c', label: 'محمود أحمد' }];
  const page = await mount(<SearchSelect label="الاسم" value="" onChange={() => {}} options={options} />);
  await act(async () => page.box.focus());
  expect(shown(page.host)).toEqual(['أحمد علي', 'هالة محمد', 'محمود أحمد']);
  // «احمد» بالهمزة المكسورة والكتابة العادية بيلاقوا «أحمد» — ومطابقة جزئية في أي موضع.
  await type(page.box, 'احمد');
  expect(shown(page.host)).toEqual(['أحمد علي', 'محمود أحمد']);
  await type(page.box, 'هاله');
  expect(shown(page.host)).toEqual(['هالة محمد']);
  await page.close();
});

function Controlled({ options, onChoose }: { options: { key: string; label: string }[]; onChoose: (key: string) => void }) {
  const [value, setValue] = useState('');
  return <SearchSelect label="الأسرة" value={value} onChange={(key) => { setValue(key); onChoose(key); }} options={options} />;
}

it('the keyboard picks the highlighted name and the field shows the name, never the id', async () => {
  const chosen = vi.fn();
  const options = [{ key: 'ID-01M8W90N', label: 'أسرة تجريبية' }, { key: 'ID-01M8W90P', label: 'أسرة تانية' }];
  const page = await mount(<Controlled options={options} onChoose={chosen} />);
  await act(async () => page.box.focus());
  await key(page.box, 'ArrowDown');
  await key(page.box, 'Enter');
  expect(chosen).toHaveBeenCalledWith('ID-01M8W90P');
  expect(page.box.value).toBe('أسرة تانية');
  expect(page.box.value).not.toMatch(/01M8W90/);
  await page.close();
});

it('a disabled option is skipped by the keyboard and cannot be clicked', async () => {
  const chosen = vi.fn();
  const options = [{ key: 'a', label: 'مدرس من غير حساب', disabled: true, reason: 'المدرس ده من غير حساب دخول' }];
  const page = await mount(<SearchSelect label="المدرس" value="" onChange={chosen} options={options} />);
  await act(async () => page.box.focus());
  const option = document.querySelector<HTMLElement>('[role="option"]')!;
  expect(option.getAttribute('aria-disabled')).toBe('true');
  await act(async () => { option.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); });
  await key(page.box, 'Enter');
  expect(chosen).not.toHaveBeenCalled();
  await page.close();
});

it('a server search is called with what was typed, not with the whole list', async () => {
  const load = vi.fn(async (query: string) => ({ options: query ? [{ key: 'f1', label: 'أسرة ' + query }] : [], nextCursor: null }));
  const page = await mount(<SearchSelect label="الأسرة" value="" onChange={() => {}} load={load} />);
  await act(async () => page.box.focus());
  await settle();
  expect(load).toHaveBeenLastCalledWith('', expect.any(AbortSignal));
  await type(page.box, 'سلمى');
  await settle();
  expect(load).toHaveBeenLastCalledWith('سلمى', expect.any(AbortSignal));
  expect(shown(page.host)).toEqual(['أسرة سلمى']);
  await page.close();
});

it('allowEmpty={false} hides the clear action, default keeps it', async () => {
  const options = [{ key: 'a', label: 'أحمد علي' }];
  const kept = await mount(<SearchSelect label="الاسم" value="a" onChange={() => {}} options={options} />);
  await act(async () => kept.box.focus());
  expect(document.querySelector('.search-select-clear')).not.toBeNull();
  await kept.close();
  const fixed = await mount(<SearchSelect label="الاسم" value="a" allowEmpty={false} onChange={() => {}} options={options} />);
  await act(async () => fixed.box.focus());
  expect(document.querySelector('.search-select-clear')).toBeNull();
  await fixed.close();
});

it('shows emptyLabel as the field text when nothing is chosen (the screen\'s explicit default)', async () => {
  const page = await mount(<SearchSelect label="الاسم" value="" emptyLabel="الافتراضي (كاش)" onChange={() => {}} options={[{ key: 'a', label: 'بنك' }]} />);
  expect(page.box.placeholder).toBe('الافتراضي (كاش)');
  await page.close();
});
