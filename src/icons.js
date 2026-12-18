const s = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;

export const ICON = {
  transport: s('<rect x="5" y="3.5" width="14" height="14" rx="2.5"/><path d="M5 11h14M8.5 20.5v-3M15.5 20.5v-3"/><circle cx="8.5" cy="14.3" r=".6" fill="currentColor"/><circle cx="15.5" cy="14.3" r=".6" fill="currentColor"/>'),
  water: s('<path d="M12 3.5c3.2 4.1 5.5 7.2 5.5 10.2a5.5 5.5 0 0 1-11 0c0-3 2.3-6.1 5.5-10.2z"/>'),
  food: s('<path d="M5 9h11v4a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5z"/><path d="M16 10h1.5a2.25 2.25 0 0 1 0 4.5H16M8 3.5v2.5M11 3.5v2.5"/>'),
  stay: s('<path d="M3 19V6M3 15h18v4M21 15v-2.5a3 3 0 0 0-3-3h-7V15"/><circle cx="7" cy="11.5" r="1.8"/>'),
  plus: s('<path d="M12 5v14M5 12h14"/>'),
  minus: s('<path d="M5 12h14"/>'),
  compass: s('<path class="needle" d="M12 3l3 9h-6z" fill="#C2412D" stroke="#C2412D"/><path d="M12 21l-3-9h6z"/>'),
  tilt: s('<path d="M4 17l8-4 8 4-8 4z"/><path d="M12 13V4M9 7l3-3 3 3"/>'),
  locate: s('<circle cx="12" cy="12" r="3.5"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3"/><circle cx="12" cy="12" r="7"/>'),
  reset: s('<path d="M4 12a8 8 0 1 0 2.4-5.7"/><path d="M4 4v4h4"/>'),
  back: s('<path d="M15 5l-7 7 7 7"/>'),
  tent: s('<path d="M3 20L12 4l9 16z"/><path d="M12 20l-3.5-6h7z"/><path d="M2 20h20"/>'),
  info: s('<circle cx="12" cy="12" r="9"/><path d="M12 11v6"/><circle cx="12" cy="7.6" r=".9" fill="currentColor"/>'),
  up: s('<path d="M12 5l7 8H5z" fill="currentColor" stroke="none"/>'),
  down: s('<path d="M12 19l7-8H5z" fill="currentColor" stroke="none"/>'),
  camera: s('<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>'),
  close: s('<path d="M6 6l12 12M18 6L6 18"/>'),
};
