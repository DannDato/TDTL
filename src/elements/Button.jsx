const variants = {
  primary: 'bg-[var(--login-accent)] text-white enabled:hover:bg-[var(--login-accent-hover)]',
  outline: 'border border-[var(--login-accent)] text-[var(--login-accent-hover)] enabled:hover:bg-[var(--login-accent-hover)] enabled:hover:text-white',
};

export default function Button({ variant = 'primary', type = 'button', className = 'py-3', ...props }) {
  const base = 'flex w-full items-center justify-center rounded-xl px-6 font-medium shadow-md transition duration-300 enabled:cursor-pointer enabled:hover:scale-[1.02] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--login-accent-hover)] disabled:opacity-55';

  return <button type={type} className={[base, variants[variant], className].join(' ')} {...props} />;
}
