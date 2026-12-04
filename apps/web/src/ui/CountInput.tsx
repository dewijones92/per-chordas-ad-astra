export function CountInput({
  value,
  min,
  max,
  label,
  testId,
  disabled = false,
  onChange,
}: {
  value: number;
  min: number;
  max: number;
  label: string;
  testId: string;
  disabled?: boolean;
  onChange: (value: number) => void;
}) {
  return (
    <input
      className="input mini"
      type="number"
      min={min}
      max={max}
      step={1}
      value={value}
      aria-label={label}
      data-testid={testId}
      disabled={disabled}
      onChange={(e) => {
        const typed = Math.round(Number(e.target.value));
        if (e.target.value.trim() === '' || !Number.isFinite(typed)) {
          console.info('dewidebug count input ignored', { testId, text: e.target.value });
          return;
        }
        const applied = Math.min(max, Math.max(min, typed));
        console.info('dewidebug count input', { testId, typed, applied });
        onChange(applied);
      }}
    />
  );
}
