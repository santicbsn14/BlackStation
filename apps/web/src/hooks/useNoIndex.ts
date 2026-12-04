import { useEffect } from 'react';

/**
 * `<meta name="robots" content="noindex, nofollow">` en el `<head>` mientras el componente está
 * montado. Cada uso agrega y saca su propio meta, así dos pantallas seguidas no se pisan.
 */
export function useNoIndex() {
  useEffect(() => {
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex, nofollow';
    document.head.append(meta);
    return () => {
      meta.remove();
    };
  }, []);
}
