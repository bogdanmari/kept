/** Иконки, которые ИИ может выбрать для нового типа (рисуются в components/Icon). */
export const TYPE_ICONS = ['place', 'film', 'book', 'event', 'note', 'product', 'project', 'recipe', 'music', 'person', 'idea', 'gift', 'travel', 'sport', 'health', 'work', 'tag', 'link'];
export const iconSchema = (prefix = '') => ({ type: 'string', enum: TYPE_ICONS, description: `${prefix}иконка из набора` });
