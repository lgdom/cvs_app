import { Minus, Plus } from 'lucide-react';

interface QuantityStepperProps {
  value: number | undefined;
  min?: number;
  max?: number;
  onChange: (next: number) => void;
  ariaLabel?: string;
  placeholder?: string;
  size?: 'sm' | 'md';
  highlight?: boolean;
  className?: string;
}

export function QuantityStepper({
  value,
  min = 1,
  max = 99999,
  onChange,
  ariaLabel = 'Cantidad',
  placeholder = '0',
  size = 'sm',
  highlight = false,
  className = '',
}: QuantityStepperProps) {
  const numeric = value ?? 0;
  const heightCls = size === 'md' ? 'min-h-11' : 'min-h-9';
  const btnWidthCls = size === 'md' ? 'w-10' : 'w-8';
  const inputWidthCls = size === 'md' ? 'w-14 text-sm' : 'w-11 text-sm';

  const decrement = () => {
    const next = Math.max(min, numeric - 1);
    onChange(next);
  };

  const increment = () => {
    const base = value === undefined || value < min ? min : value;
    const next = value === undefined && min === 0 ? 1 : Math.min(max, base + 1);
    onChange(next);
  };

  return (
    <div
      className={`inline-flex items-stretch rounded-lg border overflow-hidden transition-colors ${
        highlight
          ? 'border-[var(--brand)] bg-[var(--brand-soft)]'
          : 'border-[var(--line-strong)] bg-[var(--surface-sheet)]'
      } ${className}`}
    >
      <button
        type="button"
        onClick={decrement}
        disabled={numeric <= min}
        aria-label={`Disminuir ${ariaLabel}`}
        className={`inline-flex items-center justify-center ${heightCls} ${btnWidthCls} shrink-0 text-[var(--ink-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)] disabled:opacity-35 select-none`}
      >
        <Minus className="h-3.5 w-3.5" />
      </button>

      <input
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        placeholder={placeholder}
        aria-label={ariaLabel}
        value={value === undefined || (min === 0 && value === 0) ? '' : value}
        onChange={(e) => {
          const raw = e.target.value;
          if (raw === '') {
            onChange(min === 0 ? 0 : min);
            return;
          }
          const parsed = Math.floor(Number(raw));
          if (!Number.isNaN(parsed)) {
            onChange(Math.min(max, Math.max(min, parsed)));
          }
        }}
        className={`stepper-input ${heightCls} ${inputWidthCls} min-w-0 flex-1 border-x border-[var(--line-subtle)] bg-transparent px-1 text-center font-semibold tabular focus:outline-none ${
          highlight ? 'text-[var(--brand)]' : 'text-[var(--ink-primary)]'
        }`}
      />

      <button
        type="button"
        onClick={increment}
        disabled={numeric >= max}
        aria-label={`Aumentar ${ariaLabel}`}
        className={`inline-flex items-center justify-center ${heightCls} ${btnWidthCls} shrink-0 text-[var(--ink-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)] disabled:opacity-35 select-none`}
      >
        <Plus className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
