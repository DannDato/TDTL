import { useId, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';

export default function Input({ label, type = 'text', ...props }) {
  const id = useId();
  const [showPassword, setShowPassword] = useState(false);
  const isPassword = type === 'password';
  const VisibilityIcon = showPassword ? EyeOff : Eye;

  return (
    <div className="flex w-full flex-col gap-1">
      <label htmlFor={id} className="pl-1 text-left text-sm font-medium text-gray-700">{label}</label>
      <div className="relative w-full">
        <input
          id={id}
          type={isPassword && showPassword ? 'text' : type}
          className={'w-full border-b border-gray-900 bg-transparent px-4 py-3 text-gray-900 outline-none transition-colors focus:border-[var(--login-accent)]' + (isPassword ? ' pr-12' : '')}
          {...props}
        />
        {isPassword && (
          <button
            type="button"
            onClick={() => setShowPassword(!showPassword)}
            aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
            className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-600 transition-colors hover:text-[var(--login-accent)] focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            <VisibilityIcon size={20} aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
}
