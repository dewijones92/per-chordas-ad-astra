import type { HardBit } from '@pcaa/shared';
import { strings, tips } from '../strings.ts';
import './lost-hard-bits.css';

export function LostHardBits({
  bits,
  onForget,
}: {
  bits: readonly HardBit[];
  onForget: (bit: HardBit) => void;
}) {
  return bits.map((b) => (
    <span key={b.id} className="lost-hard-bit" data-testid="hard-bit-lost">
      <span>{strings.playAlong.hardBitLost(b.name, b.fromBar, b.toBar)}</span>
      <button
        type="button"
        className="btn small ghost icon part-toggle"
        aria-label={tips.playAlong.forget(b.name)}
        onClick={() => {
          onForget(b);
        }}
      >
        ✕
      </button>
    </span>
  ));
}

export function LostHardBitNotice({ bit, onClose }: { bit: HardBit | null; onClose: () => void }) {
  if (!bit) return null;
  return (
    <div className="lost-hard-bit-notice" role="alert" data-testid="hard-bit-lost-notice">
      <span>{strings.playAlong.hardBitLost(bit.name, bit.fromBar, bit.toBar)}</span>
      <button type="button" className="btn small" onClick={onClose}>
        {strings.playAlong.hardBitLostOk}
      </button>
    </div>
  );
}
