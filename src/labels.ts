import type { DataFiltersLabels, FilterOperator } from './types.js'

export const defaultFilterLabels: DataFiltersLabels = {
  filters: 'Фильтры', active: 'Активные фильтры', add: 'Добавить', addGroup: 'Добавить группу',
  chooseField: 'Выберите поле', searchFields: 'Поиск полей…', noFields: 'Подходящих полей нет',
  clear: 'Сбросить', cancel: 'Отмена', apply: 'Применить', done: 'Готово', back: 'Назад', close: 'Закрыть',
  field: 'Поле', operator: 'Условие', value: 'Значение', lower: 'От', upper: 'До',
  and: 'И', or: 'Или', group: 'Группа условий', edit: 'Редактировать', remove: 'Удалить',
  empty: 'Условия ещё не добавлены', invalid: 'Выберите допустимое значение', yes: 'Да', no: 'Нет',
  invalidRange: '«До» должно быть не меньше «От».',
  loading: 'Загрузка…', views: 'Представления', all: 'Все материалы', results: count => `Результатов ${count}`,
  searchOptions: 'Поиск…', noOptions: 'Нет опций', noMatches: 'Ничего не найдено', selectAll: 'Выбрать все', clearSelection: 'Очистить выбор',
  advanced: 'Редактор условий', anySelected: 'Любое из выбранных', allSelected: 'Все выбранные',
  pendingChanges: 'Изменения вступят в силу после применения.',
}

export const defaultFilterOperatorLabels: Record<FilterOperator, string> = {
  eq: 'равно', neq: 'не равно', contains: 'содержит', notContains: 'не содержит', startsWith: 'начинается с',
  gt: '>', gte: '≥', lt: '<', lte: '≤', between: 'в диапазоне', anyOf: 'любое из', allOf: 'все из',
  noneOf: 'ни одного из', empty: 'пусто', notEmpty: 'не пусто',
}
