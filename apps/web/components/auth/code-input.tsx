'use client';
import { useId, useState } from 'react';

/**
 * Six-box code field, Figma "Segmented code field" 6016:26211: 60px boxes, radius 10, #DDE3E8 border,
 * the active box #33A7F5, DM Sans Medium 24 #102D40. One real input sits over the drawn boxes, so
 * typing fast, pasting and backspace all behave like a normal field.
 */
export function CodeInput({ value, onChange, error, label = 'Verification code' }: { value: string; onChange: (v: string) => void; error?: string; label?: string }) {
  const id = useId();
  const [focused, setFocused] = useState(false);
  const active = Math.min(value.length, 5);
  return (
    <div className="flex w-full flex-col items-center gap-[8px]">
      <div className="relative w-full px-[42px]">
        <div className="flex w-full items-start gap-[10px]" aria-hidden>
          {Array.from({ length: 6 }, (_, i) => (
            <div
              key={i}
              className={`flex h-[60px] min-w-0 flex-1 items-center justify-center rounded-[10px] border bg-white p-[12px] font-[family-name:var(--font-dm)] text-[24px] font-medium leading-[24px] text-[#102d40] ${
                error ? 'border-[#fda29b]' : focused && i === active ? 'border-[#33a7f5]' : 'border-[#dde3e8]'
              }`}
            >
              {value[i] ?? ''}
            </div>
          ))}
        </div>
        <input
          id={id}
          aria-label={label}
          aria-invalid={!!error}
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          value={value}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 6))}
          className="absolute inset-0 h-full w-full cursor-text bg-transparent text-transparent caret-transparent outline-none selection:bg-transparent"
        />
      </div>
      {error && <p className="text-[14px] leading-[20px] text-[#d92d20]">{error}</p>}
    </div>
  );
}
