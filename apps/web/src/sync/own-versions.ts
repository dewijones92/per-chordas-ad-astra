import { MAX_BASED_ON, type BasedOn } from '@pcaa/shared';

interface Sent {
  id: number;
  version: string;
}

export class OwnVersions {
  private readonly unanswered: Sent[] = [];
  private lastId = 0;
  private confirmedId = 0;
  private isCertain = true;

  constructor(private confirmed: string) {}

  basedOn(): BasedOn {
    const newest = this.unanswered.slice(1 - MAX_BASED_ON).map((s) => s.version);
    return [...new Set([this.confirmed, ...newest])];
  }

  isStored(version: string): boolean {
    return this.isCertain && this.unanswered.length === 0 && this.confirmed === version;
  }

  sending(version: string): number {
    this.lastId += 1;
    this.unanswered.push({ id: this.lastId, version });
    return this.lastId;
  }

  landed(id: number, version: string): void {
    if (id <= this.confirmedId) return;
    this.confirmedId = id;
    this.confirmed = version;
    this.isCertain = true;
    this.forgetUpTo(id);
  }

  recognises(version: string): boolean {
    if (this.confirmed === version) return true;
    const mine = this.unanswered.findLast((s) => s.version === version);
    if (!mine) return false;
    this.landed(mine.id, version);
    return true;
  }

  startFrom(version: string): void {
    const isOwnAnswer = this.lastId > 0 && this.confirmedId === 0;
    this.isCertain = isOwnAnswer || this.confirmed === version;
    this.confirmedId = this.lastId;
    this.confirmed = version;
    this.unanswered.length = 0;
  }

  private forgetUpTo(id: number): void {
    const left = this.unanswered.filter((s) => s.id > id);
    this.unanswered.splice(0, this.unanswered.length, ...left);
  }
}
