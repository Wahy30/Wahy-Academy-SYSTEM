import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach,beforeEach,expect,it,vi } from 'vitest';
import { RefreshButton } from '../ui/actions/RefreshButton';
let host:HTMLDivElement,root:ReturnType<typeof createRoot>;
beforeEach(()=>{vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);host=document.createElement('div');document.body.append(host);root=createRoot(host);});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();});
const render=(props:Parameters<typeof RefreshButton>[0])=>act(async()=>root.render(<RefreshButton {...props}/>));
const button=()=>host.querySelector('button')!;

it('one refresh control: the verb belongs to the component, the screen supplies only the target',async()=>{
  await render({onClick:vi.fn()});
  expect(button().textContent).toBe('تحديث');
  await render({onClick:vi.fn(),target:'المحادثة'});
  expect(button().textContent).toBe('تحديث المحادثة');
  await render({onClick:vi.fn(),target:'القايمة'});
  expect(button().textContent).toBe('تحديث القايمة');
});

it('it is the shared ActionButton, so the utility tone and the tap target come from there',async()=>{
  await render({onClick:vi.fn()});
  expect(button().className).toContain('wahy-action-utility');
  await render({onClick:vi.fn(),variant:'secondary'});
  expect(button().className).toContain('wahy-action-secondary');
});

it('clicking refreshes once; a busy control cannot be clicked twice',async()=>{
  const onClick=vi.fn();
  await render({onClick});
  await act(async()=>button().click());
  expect(onClick).toHaveBeenCalledTimes(1);
  await render({onClick,busy:true});
  expect(button().disabled).toBe(true);
  expect(button().getAttribute('aria-busy')).toBe('true');
  await act(async()=>button().click());
  expect(onClick).toHaveBeenCalledTimes(1);
});

it('a blocked refresh shows its reason instead of failing silently',async()=>{
  await render({onClick:vi.fn(),reason:'فيه طلب شغّال. استنى يخلص.'});
  expect(button().disabled).toBe(true);
  expect(host.textContent).toContain('فيه طلب شغّال. استنى يخلص.');
  expect(button().getAttribute('aria-describedby')).toBeTruthy();
});

it('a bare «تحديث» can still say what it refreshes to a screen reader',async()=>{
  await render({onClick:vi.fn(),ariaLabel:'تحديث قايمة المحادثات'});
  expect(button().getAttribute('aria-label')).toBe('تحديث قايمة المحادثات');
  expect(button().textContent).toBe('تحديث');
});
