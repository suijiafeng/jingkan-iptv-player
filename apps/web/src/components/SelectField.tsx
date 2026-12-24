import type { ComponentPropsWithoutRef } from 'react';
import { ChevronDown } from 'lucide-react';

export function SelectField(props: ComponentPropsWithoutRef<'select'>) {
  return (
    <div className="select-field">
      <select {...props} />
      <ChevronDown size={16} aria-hidden="true" />
    </div>
  );
}
