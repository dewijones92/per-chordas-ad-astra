import {
  versionOf,
  type BasedOn,
  type Piece,
  type PieceDraftField,
  type PiecePatch,
} from '@pcaa/shared';
import type { z } from 'zod';
import { ChangedApiError } from '../api/errors.ts';
import { changedElsewhereStore } from '../sync/changed-elsewhere.ts';
import type { Backend } from '../sync/kept-list.ts';
import { OwnVersions } from '../sync/own-versions.ts';
import { activeBackend } from '../sync/use-drive-first.ts';

export interface DraftRules<T> {
  field: PieceDraftField;
  stored: z.ZodType<T>;
  read: (piece: Piece) => T;
  show: (value: T) => string;
  parse: (text: string) => T | undefined;
  patch: (value: T, basedOn: BasedOn) => PiecePatch;
}

export class DraftGuard<T> {
  readonly startText: string;
  private text: string;
  private readonly own: OwnVersions;
  private readonly pieceId: string;

  constructor(
    piece: Piece,
    private readonly rules: DraftRules<T>,
  ) {
    const shown = rules.read(piece);
    this.pieceId = piece.id;
    this.own = new OwnVersions(versionOf(shown));
    this.startText = changedElsewhereStore.get(piece.id, rules.field)?.mine ?? rules.show(shown);
    this.text = this.startText;
  }

  typed(text: string): void {
    this.text = text;
    changedElsewhereStore.setMine(this.pieceId, this.rules.field, text);
  }

  async save(value: T, send: (patch: PiecePatch) => Promise<void>): Promise<void> {
    const version = versionOf(value);
    if (this.own.isStored(version)) return;
    const basedOn = this.own.basedOn();
    const backend = activeBackend();
    const id = this.own.sending(version);
    try {
      await send(this.rules.patch(value, basedOn));
      this.own.landed(id, version);
    } catch (error) {
      if (!(error instanceof ChangedApiError)) throw error;
      const held = this.rules.stored.safeParse(error.current[this.rules.field]);
      if (!held.success) throw error;
      this.refused(held.data, backend);
    }
  }

  settle(version: string): void {
    this.own.startFrom(version);
    changedElsewhereStore.drop(this.pieceId, this.rules.field);
  }

  private refused(held: T, backend: Backend): void {
    const version = versionOf(held);
    if (this.own.recognises(version)) {
      console.info('dewidebug draft save refused: a later save of this tab is already stored', {
        piece: this.pieceId,
        field: this.rules.field,
      });
      return;
    }
    changedElsewhereStore.put({
      pieceId: this.pieceId,
      field: this.rules.field,
      mine: this.text,
      theirs: this.rules.show(held),
      version,
      backend,
    });
  }
}
