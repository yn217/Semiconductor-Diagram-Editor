import { ChevronDown, ChevronRight, CircleAlert, GripVertical, MoreHorizontal } from 'lucide-react';
import type { ButtonHTMLAttributes, CSSProperties, HTMLAttributes, ReactNode } from 'react';
import { Button, type ButtonProps } from './primitives';
import { cn } from '../lib/cn';

export interface ToolbarButtonProps extends ButtonProps { readonly icon: ReactNode; readonly label: string; readonly selected?: boolean; readonly compact?: boolean }
export function ToolbarButton({ icon, label, selected, compact, className, ...props }: ToolbarButtonProps) {
  return <Button className={cn('cad-toolbar-button', selected && 'is-selected', compact && 'is-compact', className)} aria-pressed={selected} {...props}><span className="cad-toolbar-button__icon" aria-hidden="true">{icon}</span>{!compact && <span>{label}</span>}</Button>;
}

export interface RibbonGroupProps extends HTMLAttributes<HTMLDivElement> { readonly label: string; readonly children: ReactNode }
export function RibbonGroup({ label, children, className, ...props }: RibbonGroupProps) {
  return <section className={cn('cad-ribbon-group', className)} aria-label={label} {...props}><div className="cad-ribbon-group__content">{children}</div><div className="cad-ribbon-group__label">{label}</div></section>;
}

export interface SplitMenuButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> { readonly icon: ReactNode; readonly label: string; readonly onMenuClick?: () => void }
export function SplitMenuButton({ icon, label, onMenuClick, ...props }: SplitMenuButtonProps) {
  return <div className="cad-split-button"><ToolbarButton icon={icon} label={label} {...props} /><Button className="cad-split-button__menu" aria-label={`${label} menu`} onClick={onMenuClick}><ChevronDown size={13} /></Button></div>;
}

export interface TabItem { readonly id: string; readonly label: string; readonly disabled?: boolean }
export interface TabsProps { readonly items: readonly TabItem[]; readonly value: string; readonly onValueChange?: (id: string) => void; readonly ariaLabel: string }
export function Tabs({ items, value, onValueChange, ariaLabel }: TabsProps) {
  return <div className="cad-tabs" role="tablist" aria-label={ariaLabel}>{items.map((item) => <button key={item.id} role="tab" aria-selected={item.id === value} disabled={item.disabled} className={cn('cad-tab', item.id === value && 'is-selected')} onClick={() => onValueChange?.(item.id)}>{item.label}</button>)}</div>;
}

export interface TreeItemProps { readonly label: string; readonly icon?: ReactNode; readonly depth?: number; readonly expanded?: boolean; readonly selected?: boolean; readonly disabled?: boolean; readonly badge?: string; readonly onClick?: () => void }
export function TreeItem({ label, icon, depth = 0, expanded, selected, disabled, badge, onClick }: TreeItemProps) {
  return <button type="button" role="treeitem" aria-expanded={expanded} aria-selected={selected} disabled={disabled} className={cn('cad-tree-item', selected && 'is-selected')} style={{ '--tree-depth': depth } as CSSProperties} onClick={onClick}><span className="cad-tree-item__chevron">{expanded === undefined ? null : expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}</span><span className="cad-tree-item__icon" aria-hidden="true">{icon}</span><span className="cad-tree-item__label">{label}</span>{badge && <span className="cad-tree-item__badge">{badge}</span>}</button>;
}

export interface BreadcrumbItem { readonly id: string; readonly label: string }
export function HierarchyBreadcrumb({ items, onNavigate }: { readonly items: readonly BreadcrumbItem[]; readonly onNavigate?: (id: string) => void }) {
  return <nav className="cad-breadcrumb" aria-label="Hierarchy">{items.map((item, index) => <span key={item.id}>{index > 0 && <ChevronRight size={13} aria-hidden="true" />}<button onClick={() => onNavigate?.(item.id)} aria-current={index === items.length - 1 ? 'page' : undefined}>{item.label}</button></span>)}</nav>;
}

export function InspectorSection({ title, children, defaultOpen = true }: { readonly title: string; readonly children: ReactNode; readonly defaultOpen?: boolean }) {
  return <details className="cad-inspector-section" open={defaultOpen}><summary>{title}</summary><div className="cad-inspector-section__body">{children}</div></details>;
}

export function PropertyRow({ label, children, error, readOnly }: { readonly label: string; readonly children: ReactNode; readonly error?: string; readonly readOnly?: boolean }) {
  return <div className={cn('cad-property-row', error && 'is-error', readOnly && 'is-readonly')}><div className="cad-property-row__label">{label}</div><div className="cad-property-row__control">{children}{error && <span className="cad-property-row__error">{error}</span>}</div></div>;
}

export function StatusItem({ icon, label, tone = 'neutral' }: { readonly icon?: ReactNode; readonly label: string; readonly tone?: 'neutral' | 'success' | 'warning' | 'danger' }) {
  return <span className={cn('cad-status-item', `is-${tone}`)}>{icon}<span>{label}</span></span>;
}

export function ProblemsRow({ severity, code, message, location, selected }: { readonly severity: 'error' | 'warning' | 'info'; readonly code: string; readonly message: string; readonly location?: string; readonly selected?: boolean }) {
  return <button className={cn('cad-problems-row', `is-${severity}`, selected && 'is-selected')}><CircleAlert size={15} aria-hidden="true" /><span className="cad-problems-row__code">{code}</span><span className="cad-problems-row__message">{message}</span>{location && <span className="cad-problems-row__location">{location}</span>}</button>;
}

export function PanelHeader({ title, actions, subtitle }: { readonly title: string; readonly actions?: ReactNode; readonly subtitle?: string }) {
  return <header className="cad-panel-header"><div><strong>{title}</strong>{subtitle && <span>{subtitle}</span>}</div><div className="cad-panel-header__actions">{actions ?? <Button variant="ghost" size="compact" aria-label={`${title} options`}><MoreHorizontal size={16} /></Button>}</div></header>;
}

export function Splitter({ orientation = 'vertical', label = 'Resize panel', value = 50, ...props }: { readonly orientation?: 'vertical' | 'horizontal'; readonly label?: string; readonly value?: number } & HTMLAttributes<HTMLDivElement>) {
  return <div role="separator" tabIndex={0} aria-label={label} aria-orientation={orientation} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value} className={cn('cad-splitter', `is-${orientation}`)} {...props}><GripVertical size={14} aria-hidden="true" /></div>;
}
