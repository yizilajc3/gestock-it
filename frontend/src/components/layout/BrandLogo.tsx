import { cn } from '@/lib/utils';

/**
 * Logo de l'organisation (SEP Congo) sur fond blanc, recadré au format 2 : 1
 * pour retirer les marges blanches de l'image carrée d'origine.
 */
export function BrandLogo({ className }: { className?: string }) {
  return (
    <span className={cn('inline-flex shrink-0 overflow-hidden rounded-md bg-white ring-1 ring-black/5', className)}>
      <img src="/logo-sep.jpg" alt="SEP Congo" className="size-full object-cover" style={{ objectPosition: '50% 52%' }} draggable={false} />
    </span>
  );
}
