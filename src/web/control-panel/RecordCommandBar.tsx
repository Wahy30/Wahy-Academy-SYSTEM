import { useState } from 'react';
import { ActionButton, Icon } from '../ui';
import { RowMenu } from '../list/RowMenu';
import '../list/list.css';
import { controlPanelLabels as text } from '../labels';
import type { RecordCommand, RecordCommands } from './types';

/** Odoo FormController/CogMenu boundary: the view declares commands, not their presentation.
 * The same existing floating-menu primitive is used for row and record menus.
 * The authorization decision is supplied by the controller; never invented here.
 */
export function RecordCommandBar({ commands }: { commands: RecordCommands }) {
  const [open, setOpen] = useState(false);
  const items = [...(commands.print ?? []), ...(commands.actions ?? [])].filter(item => item.action.visible);
  const button = (item: RecordCommand, inMenu: boolean) => <ActionButton
    key={item.id} action={item.action} busy={item.busy} label={item.label}
    tone={inMenu ? 'secondary' : 'primary'}
    onClick={() => {
      if (!item.action.visible || !item.action.allowed || item.busy) return;
      if (inMenu) setOpen(false);
      item.onRun();
    }}
  />;
  return <>
    {commands.edit?.action.visible && button(commands.edit, false)}
    {!!items.length && <RowMenu open={open} onOpenChange={setOpen} label={text.recordActions} trigger={<Icon name="gear" size={16}/>}>
      {items.map(item => button(item, true))}
    </RowMenu>}
  </>;
}
