'use client';

import * as React from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';

interface ParsedOption {
  value: string;
  label: React.ReactNode;
  disabled?: boolean;
}

function parseOptions(children: React.ReactNode): ParsedOption[] {
  const options: ParsedOption[] = [];
  React.Children.forEach(children, (child) => {
    if (!child) return;
    if (Array.isArray(child)) {
      options.push(...parseOptions(child));
      return;
    }
    if (React.isValidElement<{ value?: string | number; children?: React.ReactNode; disabled?: boolean }>(child)) {
      if (child.type === 'option') {
        options.push({
          value: child.props.value !== undefined ? String(child.props.value) : String(child.props.children ?? ''),
          label: child.props.children,
          disabled: child.props.disabled,
        });
      } else if (child.props.children) {
        options.push(...parseOptions(child.props.children));
      }
    }
  });
  return options;
}

export interface SelectProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'onChange' | 'value'> {
  value?: string | number;
  onChange?: (event: { target: { value: string } }) => void;
  children?: React.ReactNode;
}

export const Select = React.forwardRef<HTMLButtonElement, SelectProps>(
  ({ className, children, value, onChange, disabled, ...props }, ref) => {
    const [open, setOpen] = React.useState(false);
    const [menuPos, setMenuPos] = React.useState<{ top: number; left: number; width: number } | null>(null);
    const triggerRef = React.useRef<HTMLButtonElement | null>(null);
    const menuRef = React.useRef<HTMLDivElement | null>(null);

    const options = React.useMemo(() => parseOptions(children), [children]);
    const currentValue = value !== undefined ? String(value) : '';
    const selected = options.find((o) => o.value === currentValue) ?? options[0];

    const setMergedRef = React.useCallback(
      (node: HTMLButtonElement | null) => {
        triggerRef.current = node;
        if (typeof ref === 'function') ref(node);
        else if (ref) ref.current = node;
      },
      [ref],
    );

    const updatePosition = React.useCallback(() => {
      if (!triggerRef.current) return;
      const rect = triggerRef.current.getBoundingClientRect();
      setMenuPos({
        top: rect.bottom + 6,
        left: rect.left,
        width: rect.width,
      });
    }, []);

    React.useEffect(() => {
      if (!open) return;
      updatePosition();

      function handleOutside(e: MouseEvent) {
        const target = e.target as Node;
        if (
          triggerRef.current &&
          !triggerRef.current.contains(target) &&
          menuRef.current &&
          !menuRef.current.contains(target)
        ) {
          setOpen(false);
        }
      }
      function handleEsc(e: KeyboardEvent) {
        if (e.key === 'Escape') setOpen(false);
      }

      document.addEventListener('mousedown', handleOutside);
      document.addEventListener('keydown', handleEsc);
      window.addEventListener('scroll', updatePosition, true);
      window.addEventListener('resize', updatePosition);
      return () => {
        document.removeEventListener('mousedown', handleOutside);
        document.removeEventListener('keydown', handleEsc);
        window.removeEventListener('scroll', updatePosition, true);
        window.removeEventListener('resize', updatePosition);
      };
    }, [open, updatePosition]);

    return (
      <div className="relative w-full">
        <button
          ref={setMergedRef}
          type="button"
          disabled={disabled}
          aria-expanded={open}
          onClick={() => !disabled && setOpen((o) => !o)}
          className={cn(
            'flex h-9 w-full items-center justify-between gap-2 rounded-xl border border-neutral-200/80 bg-white/80 pl-3 pr-2.5 text-left text-sm text-neutral-950 transition-colors focus:border-neutral-950 focus:bg-white focus:outline-none focus:ring-2 focus:ring-neutral-950/10 disabled:cursor-not-allowed disabled:bg-neutral-100',
            !disabled && 'cursor-pointer hover:border-neutral-300',
            className,
          )}
          {...props}
        >
          <span className="truncate">{selected?.label ?? 'Select...'}</span>
          <ChevronDown
            className={cn(
              'h-3.5 w-3.5 shrink-0 text-neutral-400 transition-transform duration-150',
              open && 'rotate-180 text-neutral-700',
            )}
          />
        </button>

        {open &&
          !disabled &&
          menuPos &&
          typeof document !== 'undefined' &&
          createPortal(
            <div
              ref={menuRef}
              style={{
                position: 'fixed',
                top: menuPos.top,
                left: menuPos.left,
                minWidth: Math.max(menuPos.width, 160),
                width: menuPos.width,
              }}
              className="z-[100] max-h-60 overflow-y-auto rounded-xl border border-white bg-white/80 p-1 backdrop-blur-2xl ring-1 ring-neutral-950/[0.08] shadow-[0_16px_40px_rgba(0,0,0,0.14),inset_0_1px_0_0_rgba(255,255,255,0.9)]"
            >
              {options.map((opt) => {
                const isSelected = opt.value === currentValue;
                return (
                  <button
                    key={`${opt.value}-${String(opt.label)}`}
                    type="button"
                    disabled={opt.disabled}
                    onClick={() => {
                      onChange?.({ target: { value: opt.value } });
                      setOpen(false);
                    }}
                    className={cn(
                      'flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors',
                      opt.disabled
                        ? 'cursor-not-allowed text-neutral-400'
                        : isSelected
                          ? 'bg-neutral-950 font-medium text-white cursor-pointer'
                          : 'text-neutral-700 hover:bg-neutral-950/[0.06] hover:text-neutral-950 cursor-pointer',
                    )}
                  >
                    <span className="truncate">{opt.label}</span>
                    {isSelected && <Check className="h-3 w-3 shrink-0" />}
                  </button>
                );
              })}
            </div>,
            document.body,
          )}
      </div>
    );
  },
);
Select.displayName = 'Select';
