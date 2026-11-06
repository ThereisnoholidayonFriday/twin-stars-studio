import { useEffect } from 'react';

/** Only transient menus participate; dialogs and disclosure content do not. */
export function useDismissibleMenus() {
  useEffect(() => {
    const selector = 'details.wb-attachment-menu, [data-transient-menu]';
    const close = (event: Event) => {
      if (event.type === 'keydown' && (event as KeyboardEvent).key !== 'Escape') return;
      document.querySelectorAll<HTMLElement>(selector).forEach(menu => {
        if (event.type !== 'keydown' && menu.contains(event.target as Node)) return;
        if (menu.tagName === 'DETAILS') menu.removeAttribute('open');
        else menu.dispatchEvent(new CustomEvent('dismiss-menu'));
      });
    };
    document.addEventListener('pointerdown', close, true);
    document.addEventListener('keydown', close, true);
    return () => { document.removeEventListener('pointerdown', close, true); document.removeEventListener('keydown', close, true); };
  }, []);
}
