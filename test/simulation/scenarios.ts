import type { Academy, SimulationApi } from './seed';

type TrialResponse = { trial?: { id: string; status: string; starts_at: string }; error?: { code: string; message: string } };
export async function smokeScenario(api: SimulationApi, academy: Academy) {
  const first = academy.families[0]!, second = academy.families[1]!, teacher = academy.teachers[0]!;
  // Sunday, 16:00 Cairo / 09:00 New York; within the seeded teacher's availability.
  const starts_at = '2026-01-18T14:00:00.000Z';
  const booking = await api<TrialResponse>('POST', '/trials', first.salesId, { child_id: first.children[0]!.id, teacher_id: teacher.id, starts_at, duration_min: 30 });
  if (booking.status !== 201 || !booking.body.trial) throw new Error(`initial trial: ${booking.status} ${JSON.stringify(booking.body)}`);
  const overlap = await api<TrialResponse>('POST', '/trials', second.salesId, { child_id: second.children[0]!.id, teacher_id: teacher.id, starts_at: '2026-01-18T14:15:00.000Z', duration_min: 30 });
  return { familyId: first.id, trialId: booking.body.trial.id, starts_at, overlapStatus: overlap.status, overlapCode: overlap.body.error?.code ?? null };
}
export type SmokeResult = Awaited<ReturnType<typeof smokeScenario>>;
