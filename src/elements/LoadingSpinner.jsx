export default function LoadingSpinner() {
  return <span className="action-spinner" aria-hidden="true" />;
}

export function LoadingStatus({ children, className = "" }) {
  return <p role="status" className={"loading-inline " + className}><LoadingSpinner />{children}</p>;
}
