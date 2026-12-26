export function SettingSwitch({
  id,
  checked,
  disabled = false,
  onChange,
  label,
}: {
  id?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
  label: string;
}) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="setting-switch disabled:opacity-45"
    >
      <span />
    </button>
  );
}
