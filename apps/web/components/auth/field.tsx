'use client';
import Image from 'next/image';
import { useId, useState, type InputHTMLAttributes } from 'react';

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'className'> & { label: string; error?: string; password?: boolean };

/**
 * Input field, Figma "Input field" 6016:25421: label 14/20 #344054, 60px box, #D0D5DD border, radius 12.
 * The error state (red border, message under the field) is not drawn on the board; it uses the same
 * palette's error tones.
 */
export function AuthField({ label, error, password, id, ...rest }: Props) {
  const auto = useId();
  const fid = id ?? auto;
  const [shown, setShown] = useState(false);
  return (
    <div className="flex w-full flex-col items-start gap-[6px]">
      <label htmlFor={fid} className="text-[14px] font-medium leading-[20px] text-[#344054]">
        {label}
      </label>
      <div
        className={`flex h-[60px] w-full items-center gap-[8px] overflow-clip rounded-[12px] border bg-white px-[14px] py-[10px] shadow-[0px_1px_2px_0px_rgba(16,24,40,0.05)] ${
          error ? 'border-[#fda29b]' : 'border-[#d0d5dd] focus-within:border-[#33a7f5]'
        }`}
      >
        <input
          id={fid}
          aria-invalid={!!error}
          aria-describedby={error ? `${fid}-err` : undefined}
          type={password ? (shown ? 'text' : 'password') : rest.type}
          {...rest}
          className="min-w-0 flex-1 bg-transparent text-[16px] leading-[24px] text-[#101828] outline-none placeholder:text-[#667085]"
        />
        {password && (
          <button type="button" aria-label={shown ? 'Hide password' : 'Show password'} aria-pressed={shown} onClick={() => setShown((v) => !v)} className="shrink-0">
            <Image src="/figma/eye.svg" alt="" width={24} height={24} className={shown ? 'opacity-50' : ''} />
          </button>
        )}
      </div>
      {error && (
        <p id={`${fid}-err`} className="text-[14px] leading-[20px] text-[#d92d20]">
          {error}
        </p>
      )}
    </div>
  );
}
