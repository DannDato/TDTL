export default function Switch({ label, checked, onChange, disabled }) {
  return (
    <button className="tdt-switch" type="button" role="switch" aria-label={label}
      aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)}>
      <span aria-hidden="true" />
    </button>
  );
}
