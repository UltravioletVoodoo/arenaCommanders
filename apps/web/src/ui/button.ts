import './button.css';

export type ButtonVariant = 'default' | 'primary';
export type ButtonSize = 'default' | 'small';

export interface ButtonClassOptions {
  readonly variant?: ButtonVariant;
  readonly size?: ButtonSize;
}

/** Shared button classes for menus, lobby panels and overlays. */
export function buttonClass(options: ButtonClassOptions = {}): string {
  const classes = ['ui-btn'];
  if (options.variant === 'primary') classes.push('ui-btn--primary');
  if (options.size === 'small') classes.push('ui-btn--small');
  return classes.join(' ');
}
