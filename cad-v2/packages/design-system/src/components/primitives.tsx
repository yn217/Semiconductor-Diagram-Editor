import * as DialogPrimitive from '@radix-ui/react-dialog';
import * as SelectPrimitive from '@radix-ui/react-select';
import { Slot } from '@radix-ui/react-slot';
import * as SwitchPrimitive from '@radix-ui/react-switch';
import * as TooltipPrimitive from '@radix-ui/react-tooltip';
import { cva, type VariantProps } from 'class-variance-authority';
import { Check, ChevronDown, X } from 'lucide-react';
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from 'react';
import { cn } from '../lib/cn';

const buttonVariants = cva('cad-button', {
  variants: {
    variant: { default: 'cad-button--default', primary: 'cad-button--primary', ghost: 'cad-button--ghost', danger: 'cad-button--danger' },
    size: { compact: 'cad-button--compact', standard: 'cad-button--standard', large: 'cad-button--large' },
  },
  defaultVariants: { variant: 'default', size: 'standard' },
});

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  readonly asChild?: boolean;
}

export function Button({ asChild, className, variant, size, ...props }: ButtonProps) {
  const Component = asChild ? Slot : 'button';
  return <Component className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}

export interface TextInputProps extends InputHTMLAttributes<HTMLInputElement> { readonly error?: boolean }
export function TextInput({ className, error, ...props }: TextInputProps) {
  return <input className={cn('cad-input', error && 'is-error', className)} aria-invalid={error || undefined} {...props} />;
}

export interface NumericInputProps extends Omit<TextInputProps, 'type'> { readonly unit?: string }
export function NumericInput({ unit, className, ...props }: NumericInputProps) {
  return <span className={cn('cad-numeric', className)}><TextInput type="number" {...props} />{unit && <span className="cad-numeric__unit">{unit}</span>}</span>;
}

export interface SelectOption { readonly value: string; readonly label: string }
export interface SelectProps { readonly value?: string; readonly defaultValue?: string; readonly options: readonly SelectOption[]; readonly disabled?: boolean; readonly ariaLabel: string; readonly onValueChange?: (value: string) => void }
export function Select({ options, ariaLabel, ...props }: SelectProps) {
  return <SelectPrimitive.Root {...props}>
    <SelectPrimitive.Trigger className="cad-select" aria-label={ariaLabel}><SelectPrimitive.Value /><SelectPrimitive.Icon><ChevronDown size={14} /></SelectPrimitive.Icon></SelectPrimitive.Trigger>
    <SelectPrimitive.Portal><SelectPrimitive.Content className="cad-select__content" position="popper"><SelectPrimitive.Viewport>
      {options.map((option) => <SelectPrimitive.Item className="cad-select__item" key={option.value} value={option.value}><SelectPrimitive.ItemText>{option.label}</SelectPrimitive.ItemText><SelectPrimitive.ItemIndicator><Check size={13} /></SelectPrimitive.ItemIndicator></SelectPrimitive.Item>)}
    </SelectPrimitive.Viewport></SelectPrimitive.Content></SelectPrimitive.Portal>
  </SelectPrimitive.Root>;
}

export interface ToggleProps { readonly checked?: boolean; readonly defaultChecked?: boolean; readonly disabled?: boolean; readonly label: string; readonly onCheckedChange?: (checked: boolean) => void }
export function Toggle({ label, ...props }: ToggleProps) {
  return <label className="cad-toggle"><SwitchPrimitive.Root className="cad-toggle__control" {...props}><SwitchPrimitive.Thumb className="cad-toggle__thumb" /></SwitchPrimitive.Root><span>{label}</span></label>;
}

export interface ColorControlProps { readonly value: string; readonly label: string; readonly disabled?: boolean; readonly onChange?: (value: string) => void }
export function ColorControl({ value, label, disabled, onChange }: ColorControlProps) {
  return <label className="cad-color"><input type="color" value={value} disabled={disabled} aria-label={label} onChange={(event) => onChange?.(event.target.value)} /><span>{value.toUpperCase()}</span></label>;
}

export interface DialogProps { readonly trigger: ReactNode; readonly title: string; readonly description?: string; readonly children: ReactNode; readonly defaultOpen?: boolean }
export function Dialog({ trigger, title, description, children, defaultOpen }: DialogProps) {
  return <DialogPrimitive.Root {...(defaultOpen === undefined ? {} : { defaultOpen })}><DialogPrimitive.Trigger asChild>{trigger}</DialogPrimitive.Trigger><DialogPrimitive.Portal>
    <DialogPrimitive.Overlay className="cad-dialog__overlay" />
    <DialogPrimitive.Content className="cad-dialog"><div className="cad-dialog__header"><div><DialogPrimitive.Title>{title}</DialogPrimitive.Title>{description && <DialogPrimitive.Description>{description}</DialogPrimitive.Description>}</div><DialogPrimitive.Close asChild><Button variant="ghost" size="compact" aria-label="Close dialog"><X size={16} /></Button></DialogPrimitive.Close></div>{children}</DialogPrimitive.Content>
  </DialogPrimitive.Portal></DialogPrimitive.Root>;
}

export interface TooltipProps { readonly content: ReactNode; readonly children: ReactNode }
export function Tooltip({ content, children }: TooltipProps) {
  return <TooltipPrimitive.Provider delayDuration={250}><TooltipPrimitive.Root><TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger><TooltipPrimitive.Portal><TooltipPrimitive.Content className="cad-tooltip" sideOffset={6}>{content}<TooltipPrimitive.Arrow className="cad-tooltip__arrow" /></TooltipPrimitive.Content></TooltipPrimitive.Portal></TooltipPrimitive.Root></TooltipPrimitive.Provider>;
}
