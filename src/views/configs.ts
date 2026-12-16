// Представление = JSON-настройка поверх библиотеки готовых элементов.
// ИИ никогда не пишет код интерфейса; в будущем он сможет только заполнять такие настройки.

export type Filter =
  | { field: string; op: 'eq'; value: unknown }
  | { field: string; op: 'in'; value: unknown[] }
  | { field: string; op: 'exists' }
  | { field: string; op: 'missing' }
  | { field: string; op: 'between'; from?: string; to?: string };

export type ViewConfig = {
  id: string;
  title: string;
  filter: Filter[];
  sort: { field: string; dir: 'asc' | 'desc' }[];
  group?: string;
  component: 'list' | 'calendar' | 'map';
  chips?: string;
  swipe?: 'archive';
  colorBy?: string;
};

export const VIEWS: Record<'want' | 'calendar' | 'map', ViewConfig> = {
  want: {
    id: 'want',
    title: 'Хочу',
    filter: [{ field: 'archived_at', op: 'missing' }],
    sort: [{ field: 'created_at', dir: 'desc' }],
    group: 'type',
    component: 'list',
    chips: 'type',
    swipe: 'archive',
  },
  calendar: {
    id: 'calendar',
    title: 'Календарь',
    filter: [
      { field: 'archived_at', op: 'missing' },
      { field: 'date_start', op: 'exists' },
    ],
    sort: [{ field: 'date_start', dir: 'asc' }],
    component: 'calendar',
    colorBy: 'type',
  },
  map: {
    id: 'map',
    title: 'Карта',
    filter: [
      { field: 'archived_at', op: 'missing' },
      { field: 'lat', op: 'exists' },
      { field: 'lon', op: 'exists' },
    ],
    sort: [{ field: 'created_at', dir: 'desc' }],
    component: 'map',
    colorBy: 'type',
  },
};
