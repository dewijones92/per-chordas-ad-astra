import type { Setlists } from '@pcaa/shared';
import { useState } from 'react';
import { api } from '../api/client.ts';
import { activeBackend, useDriveFirst } from '../sync/use-drive-first.ts';
import type { AsyncState } from '../ui/use-async.ts';
import { applySetlistEdit, SaveOrder, saveSetlistEdit, type SetlistEdit } from './edits.ts';
import { heldEdits, type NotSaved } from './held-edits.ts';

export function useSetlistEdits({ data, setData, reload }: AsyncState<Setlists>) {
  const [order] = useState(() => new SaveOrder());
  const isDriveFirst = useDriveFirst();
  const shown: Setlists = { setlists: data?.setlists ?? [] };

  const showConfirmed = () => {
    const confirmed = order.confirmedOnceIdle();
    if (confirmed !== null) setData(() => confirmed);
  };

  const saveEdit = (edit: SetlistEdit): void => {
    const backend = activeBackend();
    const saving = order.run(() => saveSetlistEdit(api, edit, shown), shown);
    saving.then(
      (outcome) => {
        if (outcome.kind === 'held') heldEdits.add({ ...edit, backend });
        order.confirm(outcome.lists);
        showConfirmed();
      },
      () => {
        showConfirmed();
        reload();
      },
    );
    setData(() => applySetlistEdit(edit, shown));
  };

  const doHeldAgain = async (): Promise<readonly NotSaved[]> => {
    const edits = heldEdits.getSnapshot().filter((edit) => !isDriveFirst(edit));
    const doing = order.run(() => heldEdits.doAgain(api, shown, edits), shown);
    setData(() => edits.reduce((lists, edit) => applySetlistEdit(edit, lists), shown));
    const { lists, problems, stopped } = await doing;
    order.confirm(lists);
    showConfirmed();
    if (stopped) reload();
    return problems;
  };

  return { inOrder: order.run, saveEdit, doHeldAgain };
}
