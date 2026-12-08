// شل مصغّر للاختبارات: بيحمل المسار الحالي (record/tab) وبيعدّي التنقّل على حارس التنقّل،
// زي الشل الحقيقي — فالضغط على تاب أو سجل بيغيّر المسار، والفورم المتغيّر بيسأل قبل ما ينتقل.
import { useState } from 'react';
import type { Me } from '../../../../web/api';
import { NavGuardProvider, useNavGuard } from '../../../../web/nav-guard';
import { PanelHost } from '../../../../web/shell/ControlPanel';
import { Subscriptions } from '../Subscriptions';
import { Lessons } from '../Lessons';

export function SubscriptionsShell({ me, initialStatus }: { me: Me; initialStatus?: string }) {
  // زرار الإضافة بقى في خانة التولبار، فالشل لازم يرندر PanelHost زي الشل الحقيقي.
  return <NavGuardProvider><PanelHost page="subscriptions" args={{}} onNavigate={() => {}}><Inner me={me} initialStatus={initialStatus} /></PanelHost></NavGuardProvider>;
}
function Inner({ me, initialStatus }: { me: Me; initialStatus?: string }) {
  const nav = useNavGuard();
  const [route, setRoute] = useState<{ record?: string; tab?: string }>({});
  const go = (next: { record?: string; tab?: string }) => nav.ask(() => setRoute(next));
  return <Subscriptions
    me={me}
    initialStatus={initialStatus}
    record={route.record}
    tab={route.tab}
    onOpen={(id) => go({ record: id })}
    onCreate={() => go({ record: 'new' })}
    onTab={(tab) => go(tab === 'list' ? {} : { tab })}
    onBack={() => go({})}
  />;
}

export function LessonsShell({ me }: { me: Me }) {
  const [record, setRecord] = useState<string | undefined>(undefined);
  return <Lessons me={me} record={record} onOpen={setRecord} onBack={() => setRecord(undefined)} />;
}
