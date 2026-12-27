import { useState } from 'react';
import { Field } from '../components/ui';
export function Num({
  label,
  value,
  onChange,
  min = -20000,
  max = 20000,
  step = 1,
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
  min?: number;
  max?: number;
  step?: number;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <Field label={label}>
      <input
        aria-label={label}
        type="number"
        value={draft ?? Number(value.toFixed(2))}
        onBlur={() => setDraft(null)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur();
        }}
        min={min}
        max={max}
        step={step}
        onChange={(e) => {
          setDraft(e.currentTarget.value);
          const n = e.currentTarget.valueAsNumber;
          if (Number.isFinite(n) && n >= min && n <= max) onChange(n);
        }}
      />
    </Field>
  );
}
