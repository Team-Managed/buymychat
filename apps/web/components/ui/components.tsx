import type { ReactNode } from 'react';

export type ButtonProps = {
  children: ReactNode;
  variant?: 'primary' | 'secondary' | 'quiet' | 'danger';
  size?: 'sm' | 'md';
  disabled?: boolean;
  onClick?: () => void;
  type?: 'button' | 'submit' | 'reset';
};

export function Button({ children, variant = 'secondary', size = 'md', ...props }: ButtonProps) {
  return (
    <button className={['ui-button', 'ui-button--' + variant, 'ui-button--' + size].join(' ')} {...props}>
      {children}
    </button>
  );
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={['ui-card', className].filter(Boolean).join(' ')}>{children}</section>;
}

export type TableColumn<T extends object> = {
  key: keyof T;
  label: string;
  align?: 'left' | 'right';
};

export function Table<T extends object>({
  columns,
  rows,
  caption,
}: {
  columns: TableColumn<T>[];
  rows: T[];
  caption: string;
}) {
  return (
    <div className="ui-table-wrap">
      <table className="ui-table">
        <caption>{caption}</caption>
        <thead>
          <tr>
            {columns.map((column) => (
              <th
                key={String(column.key)}
                scope="col"
                className={column.align === 'right' ? 'is-right' : ''}
              >
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length ? (
            rows.map((row, index) => (
              <tr key={index}>
                {columns.map((column) => (
                  <td
                    key={String(column.key)}
                    className={column.align === 'right' ? 'is-right' : ''}
                  >
                    {row[column.key] as ReactNode}
                  </td>
                ))}
              </tr>
            ))
          ) : (
            <tr>
              <td colSpan={columns.length} className="ui-table-empty">
                No rows yet
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
