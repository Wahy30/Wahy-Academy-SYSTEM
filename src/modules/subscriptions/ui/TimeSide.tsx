import { TimeRange } from '../../../web/schedule/TimeRange';
import type { LocalSide } from './types';
export function TimeSide({side}:{side:LocalSide|null}){return <TimeRange side={side} isolated showZone/>;}
