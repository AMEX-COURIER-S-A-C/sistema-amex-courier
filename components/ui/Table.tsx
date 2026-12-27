import React from 'react';

export interface TableProps extends React.HTMLAttributes<HTMLTableElement> {
  containerClassName?: string;
}

export const Table = React.forwardRef<HTMLTableElement, TableProps>(
  ({ className = '', containerClassName = '', children, ...props }, ref) => (
    <div className={`w-full overflow-x-auto rounded-[8px] border border-[var(--amex-border,#e2e6ed)] bg-[var(--amex-surface,#ffffff)] ${containerClassName}`}>
      <table ref={ref} className={`w-full caption-bottom text-[12.5px] text-left border-collapse ${className}`} {...props}>
        {children}
      </table>
    </div>
  )
);
Table.displayName = 'Table';

export const TableHeader = React.forwardRef<
  HTMLTableSectionElement,
  React.HTMLAttributes<HTMLTableSectionElement>
>(({ className = '', ...props }, ref) => (
  <thead ref={ref} className={`bg-[var(--amex-surface-subtle,#f6f7f9)] border-b border-[var(--amex-border,#e2e6ed)] text-[var(--amex-ink-secondary,#475569)] font-semibold ${className}`} {...props} />
));
TableHeader.displayName = 'TableHeader';

export const TableBody = React.forwardRef<
  HTMLTableSectionElement,
  React.HTMLAttributes<HTMLTableSectionElement>
>(({ className = '', ...props }, ref) => (
  <tbody ref={ref} className={`divide-y divide-[var(--amex-border-subtle,#edf0f5)] ${className}`} {...props} />
));
TableBody.displayName = 'TableBody';

export const TableFooter = React.forwardRef<
  HTMLTableSectionElement,
  React.HTMLAttributes<HTMLTableSectionElement>
>(({ className = '', ...props }, ref) => (
  <tfoot ref={ref} className={`bg-[var(--amex-surface-subtle,#f6f7f9)] font-medium text-[var(--amex-ink-secondary,#475569)] border-t border-[var(--amex-border,#e2e6ed)] ${className}`} {...props} />
));
TableFooter.displayName = 'TableFooter';

export const TableRow = React.forwardRef<
  HTMLTableRowElement,
  React.HTMLAttributes<HTMLTableRowElement>
>(({ className = '', ...props }, ref) => (
  <tr
    ref={ref}
    className={`transition-colors hover:bg-[var(--amex-surface-hover,#f6f7f9)] data-[state=selected]:bg-[var(--amex-brand-subtle,#eff6ff)] ${className}`}
    {...props}
  />
));
TableRow.displayName = 'TableRow';

export const TableHead = React.forwardRef<
  HTMLTableCellElement,
  React.ThHTMLAttributes<HTMLTableCellElement>
>(({ className = '', ...props }, ref) => (
  <th
    ref={ref}
    className={`h-9 px-3 text-left align-middle text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--amex-ink-secondary,#475569)] whitespace-nowrap [&:has([role=checkbox])]:pr-0 ${className}`}
    {...props}
  />
));
TableHead.displayName = 'TableHead';

export const TableCell = React.forwardRef<
  HTMLTableCellElement,
  React.TdHTMLAttributes<HTMLTableCellElement>
>(({ className = '', ...props }, ref) => (
  <td
    ref={ref}
    className={`px-3 py-2 align-middle text-[var(--amex-ink,#0f172a)] [&:has([role=checkbox])]:pr-0 ${className}`}
    {...props}
  />
));
TableCell.displayName = 'TableCell';

export default Table;
