import { z } from 'zod';

import { deflateToBase64, inflateFromBase64 } from '@/core/deflate';
import type { BlockAddress } from '@/core/block-address';
import { isFieldId, isTemplateId } from '@/core/field-id';
import { PRESET_FORMAT_VERSION as FORMAT_VERSION } from '@/core/format-version';
import { parseFormula, type FormulaExpression, type FormulaTree } from '@/core/formula';
import type { JsonValue } from '@/core/json';
import { PRESET_REGISTRY } from '@/core/preset-registry';
import { Result } from 'better-result';

export const PRESET_FILE_BYTE_LIMIT = 1024 * 1024;
export const CELL_NAME_MAX_CHARACTERS = 60;
const DETAIL_MAX_CHARACTERS = 40;

const visibility = z.enum(['all', 'gm']).optional();
const repeat = z.strictObject({ id: z.string(), nameField: z.string() });

function nodeObject<Fields extends Record<string, z.ZodTypeAny>>(
  kind: keyof typeof PRESET_REGISTRY,
  fields: Fields,
): z.ZodObject<Fields> {
  return z
    .object(fields)
    .passthrough()
    .superRefine((value, context) => {
      const allowed = PRESET_REGISTRY[kind].keys;

      for (const key of Object.keys(value)) {
        if (!allowed.includes(key)) {
          context.addIssue({ code: 'unrecognized_keys', keys: [key] });
        }
      }
    });
}

const textCell = nodeObject('cell-text', { kind: z.literal('text'), text: z.string() });

const fieldCell = z.discriminatedUnion('type', [
  nodeObject('cell-field-text', {
    kind: z.literal('field'),
    type: z.literal('text'),
    id: z.string(),
    name: z.string().optional(),
  }),
  nodeObject('cell-field-number', {
    kind: z.literal('field'),
    type: z.literal('number'),
    id: z.string(),
    name: z.string().optional(),
  }),
  nodeObject('cell-field-check', {
    kind: z.literal('field'),
    type: z.literal('check'),
    id: z.string(),
    name: z.string().optional(),
  }),
  nodeObject('cell-field-select', {
    kind: z.literal('field'),
    type: z.literal('select'),
    id: z.string(),
    name: z.string().optional(),
    options: z.array(z.string()),
  }),
  nodeObject('cell-field-dice-choice', {
    kind: z.literal('field'),
    type: z.literal('dice-choice'),
    id: z.string(),
    name: z.string().optional(),
    options: z.array(z.string()),
  }),
]);

const diceCell = nodeObject('cell-dice', {
  kind: z.literal('dice'),
  formula: z.string(),
  name: z.string().optional(),
});

const tokenCell = nodeObject('cell-token', { kind: z.literal('token'), id: z.string() });
const cellSchema = z.discriminatedUnion('kind', [textCell, fieldCell, diceCell, tokenCell]);

const rowSchema = nodeObject('row', {
  visibility,
  repeat: repeat.optional(),
  cells: z.array(cellSchema),
});

const sectionSchema = nodeObject('section', {
  title: z.string().optional(),
  width: z.enum(['1/3', '1/2', 'full']).optional(),
  columns: z.number().int().positive().optional(),
  visibility,
  repeat: repeat.optional(),
  rows: z.array(rowSchema),
});

const tabSchema = nodeObject('tab', {
  title: z.string().optional(),
  visibility,
  repeat: repeat.optional(),
  sections: z.array(sectionSchema),
});

const templateFields = {
  id: z.string(),
  title: z.string(),
  visibility,
  repeat: z.strictObject({ nameField: z.string() }).optional(),
  players: z.literal('edit').optional(),
};

const templateSchema = nodeObject('template', {
  ...templateFields,
  tabs: z.array(tabSchema).min(1),
});

const structureTemplate = nodeObject('template', { ...templateFields, tabs: z.array(tabSchema) });

const fileTemplate = templateSchema;

const fileSchema = nodeObject('preset', {
  v: z.literal(FORMAT_VERSION),
  window: z
    .strictObject({
      width: z.number().int().min(480).max(1440),
      height: z.number().int().min(360).max(1080),
    })
    .optional(),
  templates: z.array(fileTemplate).min(1),
});

const structureSchema = nodeObject('preset', {
  v: z.literal(FORMAT_VERSION),
  window: z.strictObject({ width: z.number().int(), height: z.number().int() }).optional(),
  templates: z.array(structureTemplate),
});

const fileObject = z.looseObject({ v: z.unknown().optional() });

export type Preset = z.infer<typeof fileSchema>;

export type Template = z.infer<typeof templateSchema>;

export type SheetSetTemplate = Omit<Template, 'repeat'> & { repeat: { nameField: string } };

export type SingleSheetTemplate = Omit<Template, 'repeat'> & { repeat?: undefined };

export type TemplateLayout = { tabs: readonly PresetTab[] };

export type PresetTab = z.infer<typeof tabSchema>;

export type PresetSection = z.infer<typeof sectionSchema>;

export type PresetRow = z.infer<typeof rowSchema>;

export type PresetCell = z.infer<typeof cellSchema>;

export type PresetFieldCell = z.infer<typeof fieldCell>;

export type TabBlock = {
  block: BlockAddress;
  name: string;
};

export type RenderedTab = {
  sourceIndex: number;
  tab: PresetTab;
  block: TabBlock | null;
  blockIndex?: number;
};

export type WindowSize = { width: number; height: number };

export const DEFAULT_WINDOW_SIZE: WindowSize = { width: 600, height: 600 };

export const WINDOW_SIZE_LIMITS = {
  width: { min: 480, max: 1440 },
  height: { min: 360, max: 1080 },
} as const;

type FieldReference =
  | { scope: 'block'; scopeId?: string; scopePath?: readonly string[] }
  | { scope: 'sheet'; rowId: string };

export type PresetFailure =
  | { code: 'too-large' }
  | { code: 'not-json' }
  | { code: 'newer-version' }
  | { code: 'unsupported-version' }
  | { code: 'invalid-structure' }
  | { code: 'invalid-template-id'; detail: string }
  | { code: 'untitled-tab'; detail: string }
  | { code: 'duplicate-template'; detail: string }
  | { code: 'bad-name-field'; detail: string; field: string }
  | { code: 'invalid-id'; detail: string }
  | { code: 'duplicate-id'; detail: string }
  | {
      code: 'shadowed-field-id';
      field: string;
      path: readonly number[];
      enclosingPath: readonly number[];
    }
  | {
      code: 'shadowed-repeat-id';
      detail: string;
      path: readonly number[];
      enclosingPath: readonly number[];
    }
  | { code: 'unresolved-formula-field'; detail: string; field: string; path: readonly number[] }
  | { code: 'bad-repeat' }
  | { code: 'duplicate-section'; detail: string }
  | { code: 'row-too-wide' }
  | { code: 'bad-formula'; detail: string }
  | { code: 'bad-window' }
  | { code: 'no-options'; field: string }
  | { code: 'blank-option'; field: string }
  | { code: 'duplicate-option'; detail: string; field: string }
  | { code: 'bad-die-option'; detail: string; field: string }
  | { code: 'die-field-as-number'; detail: string; field: string }
  | { code: 'field-not-die'; detail: string; field: string }
  | { code: 'blank-name'; detail: string; cell: 'field' | 'dice' }
  | { code: 'long-name'; detail: string; cell: 'field' | 'dice' };

type PresetProblem = { failure: PresetFailure; path: readonly number[] };

type FieldScope = {
  ids: Set<string>;
  fields: Map<string, number[]>;
  parent: FieldScope | null;
};

type RepeatLocation = { id: string; path: readonly number[] };

const encoder = new TextEncoder();

export function parsePresetFile(text: string): Result<Preset, PresetFailure> {
  if (encoder.encode(text).length > PRESET_FILE_BYTE_LIMIT)
    return Result.err({ code: 'too-large' });
  let candidate: unknown;

  try {
    candidate = JSON.parse(text);
  } catch {
    return Result.err({ code: 'not-json' });
  }

  const object = fileObject.safeParse(candidate);

  if (!object.success) return Result.err({ code: 'invalid-structure' });
  const versionResult = z.number().safeParse(object.data.v);

  if (!versionResult.success || !Number.isInteger(versionResult.data)) {
    return Result.err({ code: 'unsupported-version' });
  }

  const version = versionResult.data;
  const candidateObject = object.data;

  if (version > FORMAT_VERSION) return Result.err({ code: 'newer-version' });

  if (version < FORMAT_VERSION) return Result.err({ code: 'unsupported-version' });

  if (
    Object.hasOwn(candidateObject, 'window') &&
    !fileSchema.shape.window.safeParse(candidateObject.window).success
  ) {
    return Result.err({ code: 'bad-window' });
  }

  const parsed = fileSchema.safeParse(candidateObject);

  if (!parsed.success) return Result.err({ code: 'invalid-structure' });
  const failure = presetProblems(parsed.data)[0]?.failure ?? null;

  return failure === null ? Result.ok(parsed.data) : Result.err(failure);
}

export function parsePresetStructure(candidate: JsonValue): Preset | null {
  const parsed = structureSchema.safeParse(candidate);

  return parsed.success ? parsed.data : null;
}

export function encodePreset(preset: Preset): string {
  return deflateToBase64(JSON.stringify(preset));
}

export function decodePreset(data: string): Result<Preset, PresetFailure> {
  const text = inflateFromBase64(data, PRESET_FILE_BYTE_LIMIT);

  return text.isOk() ? parsePresetFile(text.value) : Result.err({ code: 'invalid-structure' });
}

export function formatPresetFile(preset: Preset): string {
  const file =
    preset.window === undefined
      ? { v: FORMAT_VERSION, templates: preset.templates }
      : { v: FORMAT_VERSION, window: preset.window, templates: preset.templates };

  return JSON.stringify(file, null, 2);
}

export function windowSizeOf(preset: Preset | null): WindowSize {
  return preset?.window ?? DEFAULT_WINDOW_SIZE;
}

export function templateById(preset: Preset, id: string): Template | null {
  return preset.templates.find((item) => item.id === id) ?? null;
}

export function rowCells(row: PresetRow): readonly PresetCell[] {
  return row.cells;
}

export function firstFieldId(row: PresetRow): string | null {
  return rowCells(row).find((item) => item.kind === 'field')?.id ?? null;
}

export function sectionFields(section: PresetSection): PresetFieldCell[] {
  return section.rows.flatMap((item) =>
    item.repeat === undefined || item.repeat.id === section.repeat?.id
      ? rowCells(item).filter(
          (candidate): candidate is PresetFieldCell => candidate.kind === 'field',
        )
      : [],
  );
}

// The fields of a tab-level walk: a repeat section yields nothing, since it is a scope of its own.
export function nonRepeatSectionFields(section: PresetSection): PresetFieldCell[] {
  return fieldCellsOf(nonRepeatRows(section));
}

// The fields of the section's own non-repeat rows, whether the section repeats or not.
export function nonRepeatRowsFields(section: PresetSection): PresetFieldCell[] {
  return fieldCellsOf(unrepeatedRows(section));
}

function fieldCellsOf(rows: readonly PresetRow[]): PresetFieldCell[] {
  return rows.flatMap((row) =>
    rowCells(row).filter((cell): cell is PresetFieldCell => cell.kind === 'field'),
  );
}

export function nonRepeatRows(section: PresetSection): PresetRow[] {
  return section.repeat === undefined ? unrepeatedRows(section) : [];
}

function unrepeatedRows(section: PresetSection): PresetRow[] {
  return section.rows.filter((row) => row.repeat === undefined);
}

export function shownRepeatTabs<T extends { repeat?: { id: string } }>(
  tabs: readonly T[],
  shown: (index: number) => boolean,
): T[] {
  return tabs
    .filter((tab, index) => tab.repeat !== undefined && shown(index))
    .filter(
      (tab, index, all) =>
        all.findIndex((candidate) => candidate.repeat?.id === tab.repeat?.id) === index,
    );
}

export function repeatSectionId(section: PresetSection): string | null {
  return section.repeat?.id ?? null;
}

export function layoutSections(layout: TemplateLayout): PresetSection[] {
  return layout.tabs.flatMap((item) => item.sections);
}

export type TemplateSectionPlace = { tabIndex: number; sectionIndex: number };

export type TemplateRowPlace = TemplateSectionPlace & {
  rowIndex: number;
  path?: readonly string[];
};

export function sectionAt(
  layout: TemplateLayout,
  place: TemplateSectionPlace,
): PresetSection | null {
  return layout.tabs[place.tabIndex]?.sections[place.sectionIndex] ?? null;
}

export function placedSections(
  layout: TemplateLayout,
): { place: TemplateSectionPlace; section: PresetSection }[] {
  return layout.tabs.flatMap((tab, tabIndex) =>
    tab.sections.map((item, sectionIndex) => ({
      place: { tabIndex, sectionIndex },
      section: item,
    })),
  );
}

export function openTabIndex(
  layout: TemplateLayout,
  chosen: number | undefined,
  shown?: (index: number) => boolean,
  rendered: readonly unknown[] = layout.tabs,
): number | null {
  if (
    chosen !== undefined &&
    Number.isInteger(chosen) &&
    chosen >= 0 &&
    chosen < rendered.length &&
    (shown === undefined || shown(chosen))
  )
    return chosen;

  if (shown === undefined) return 0;
  const index = rendered.findIndex((_tab, i) => shown(i));

  return index === -1 ? null : index;
}

export function expandedTabs(
  layout: TemplateLayout,
  blocks: ReadonlyMap<string, readonly TabBlock[]> = new Map(),
): RenderedTab[] {
  const result: RenderedTab[] = [];

  layout.tabs.forEach((tab, sourceIndex) => {
    if (tab.repeat === undefined) {
      result.push({ sourceIndex, tab, block: null });

      return;
    }

    result.push(
      ...(blocks.get(tab.repeat.id) ?? []).map((block, blockIndex) => ({
        sourceIndex,
        tab,
        block,
        blockIndex: blockIndex + 1,
      })),
    );
  });

  return result;
}

type RepeatTabPlace = { place: { tabIndex: number }; tab: PresetTab };

export function repeatTabById(layout: TemplateLayout, id: string): RepeatTabPlace | null {
  const tabIndex = layout.tabs.findIndex((candidate) => candidate.repeat?.id === id);
  const tab = tabIndex === -1 ? undefined : layout.tabs[tabIndex];

  return tab === undefined ? null : { place: { tabIndex }, tab };
}

export function repeatSectionByPath(
  layout: TemplateLayout,
  scopePath: readonly string[],
): PresetSection | null {
  return repeatSectionPlaceByPath(layout, scopePath)?.section ?? null;
}

function tabAsSection(tab: PresetTab): PresetSection {
  return {
    title: tab.title,
    visibility: tab.visibility,
    repeat: tab.repeat,
    rows: tab.sections.flatMap((section) =>
      section.repeat === undefined ? section.rows.filter((row) => row.repeat === undefined) : [],
    ),
  };
}

export function repeatSectionPlaceByPath(
  layout: TemplateLayout,
  scopePath: readonly string[],
): { place: TemplateSectionPlace; section: PresetSection | undefined } | null {
  const scope = repeatScopeByPath(layout, scopePath);

  if (scope !== null) {
    return {
      place: scope.place,
      section:
        scope.row === null
          ? scope.section
          : { ...scope.section, repeat: scope.row.repeat, rows: [scope.row] },
    };
  }

  return null;
}

type RepeatScope = {
  place: TemplateSectionPlace;
  section: PresetSection;
  row: PresetRow | null;
};

export function repeatScopeByPath(
  layout: TemplateLayout,
  scopePath: readonly string[],
): RepeatScope | null {
  const [tabScopeId, childScopeId, rowScopeId] = scopePath;

  for (const [tabIndex, tab] of layout.tabs.entries()) {
    if (tab.repeat?.id === tabScopeId) {
      if (scopePath.length === 1) {
        return {
          place: { tabIndex, sectionIndex: 0 },
          section: tabAsSection(tab),
          row: null,
        };
      }

      for (const [sectionIndex, section] of tab.sections.entries()) {
        if (childScopeId !== undefined && section.repeat?.id === childScopeId) {
          if (scopePath.length === 2) {
            return { place: { tabIndex, sectionIndex }, section, row: null };
          }

          const row =
            rowScopeId === undefined
              ? undefined
              : section.rows.find((candidate) => candidate.repeat?.id === rowScopeId);

          return row === undefined ? null : { place: { tabIndex, sectionIndex }, section, row };
        }

        if (childScopeId !== undefined && section.repeat === undefined) {
          const row = section.rows.find((candidate) => candidate.repeat?.id === childScopeId);

          if (row !== undefined && scopePath.length === 2) {
            return { place: { tabIndex, sectionIndex }, section, row };
          }
        }
      }

      return null;
    }

    if ((scopePath.length === 1 || scopePath.length === 2) && tab.repeat === undefined) {
      for (const [sectionIndex, section] of tab.sections.entries()) {
        if (section.repeat?.id === tabScopeId) {
          if (scopePath.length === 2) {
            const row = section.rows.find((candidate) => candidate.repeat?.id === childScopeId);

            return row === undefined ? null : { place: { tabIndex, sectionIndex }, section, row };
          }

          return { place: { tabIndex, sectionIndex }, section, row: null };
        }

        // A root row repeat sits only in a plain section; a repeat section's rows are nested scopes.
        const row =
          scopePath.length === 1 && section.repeat === undefined
            ? section.rows.find((candidate) => candidate.repeat?.id === tabScopeId)
            : undefined;

        if (row !== undefined) return { place: { tabIndex, sectionIndex }, section, row };
      }
    }
  }

  return null;
}

function scopeFallback(layout: TemplateLayout, id: string): RepeatScope | null {
  for (const { place, section } of placedSections(layout)) {
    if (section.repeat?.id === id) return { place, section, row: null };

    const row = section.rows.find((candidate) => candidate.repeat?.id === id);

    if (row !== undefined) return { place, section, row };
  }

  return null;
}

export function plainRow(layout: TemplateLayout, rowId: string): readonly PresetCell[] | null {
  for (const { place, section } of placedSections(layout)) {
    if (layout.tabs[place.tabIndex]?.repeat !== undefined) continue;

    if (repeatSectionId(section) !== null) continue;

    const row = section.rows.find(
      (item) => item.repeat === undefined && firstFieldId(item) === rowId,
    );

    if (row !== undefined) return rowCells(row);
  }

  return null;
}

export function plainRowIdOf(layout: TemplateLayout, fieldId: string): string | null {
  for (const { row, rowId } of plainSheetFieldRows(layout)) {
    if (row.cells.some((cell) => cell.kind === 'field' && cell.id === fieldId)) {
      return rowId;
    }
  }

  return null;
}

export function resolveFieldReference(
  layout: TemplateLayout,
  from: TemplateRowPlace,
  id: string,
): FieldReference | null {
  for (const group of fieldReferencesAt(layout, from)) {
    if (group.ids.includes(id)) return group.reference;
  }

  return null;
}

export function readableFieldIds(layout: TemplateLayout, from: TemplateRowPlace): string[] {
  const ids = new Set<string>();

  for (const group of fieldReferencesAt(layout, from)) {
    for (const id of group.ids) {
      ids.add(id);
    }
  }

  return [...ids];
}

function* fieldReferencesAt(
  layout: TemplateLayout,
  from: TemplateRowPlace,
): Generator<{ ids: string[]; reference: FieldReference }> {
  if (sectionAt(layout, from)?.rows[from.rowIndex] === undefined) return;

  const scopeIds = repeatScopeIdsAt(layout, from);

  for (const [index, scopeId] of scopeIds.entries()) {
    const scopePath = scopeIds.slice(index).toReversed();

    const reference: FieldReference =
      scopePath.length === 1 && scopeIds.length === 1
        ? { scope: 'block' }
        : index === 0
          ? { scope: 'block', scopePath }
          : { scope: 'block', scopeId, scopePath };

    const ids = scopeFieldsAt(layout, from, scopeId, scopePath).map(({ id }) => id);

    yield { ids, reference };
  }

  for (const { row, rowId } of plainSheetFieldRows(layout)) {
    const ids = row.cells.flatMap((field) => (field.kind === 'field' ? [field.id] : []));

    yield { ids, reference: { scope: 'sheet', rowId } };
  }
}

function* plainSheetFieldRows(
  layout: TemplateLayout,
): Generator<{ row: PresetRow; rowId: string }> {
  for (const { place, section } of placedSections(layout)) {
    if (layout.tabs[place.tabIndex]?.repeat !== undefined || section.repeat !== undefined) {
      continue;
    }

    for (const row of section.rows) {
      if (row.repeat !== undefined) continue;

      const rowId = firstFieldId(row);

      if (rowId !== null) {
        yield { row, rowId };
      }
    }
  }
}

export function repeatScopeIdsAt(layout: TemplateLayout, from: TemplateRowPlace): string[] {
  const section = sectionAt(layout, from);
  const row = section?.rows[from.rowIndex];
  const tab = layout.tabs[from.tabIndex];
  const ids: string[] = [];

  if (row?.repeat !== undefined) ids.push(row.repeat.id);

  if (section?.repeat !== undefined) ids.push(section.repeat.id);

  if (tab?.repeat !== undefined) ids.push(tab.repeat.id);

  return ids;
}

export function repeatScopePathAt(layout: TemplateLayout, from: TemplateRowPlace): string[] {
  return repeatScopeIdsAt(layout, from).toReversed();
}

function scopeFieldsByIdFallback(layout: TemplateLayout, scopeId: string): PresetFieldCell[] {
  const scope = scopeFallback(layout, scopeId);

  if (scope === null) return [];

  const section =
    scope.row === null
      ? scope.section
      : { ...scope.section, repeat: scope.row.repeat, rows: [scope.row] };

  return sectionFields(section);
}

export function scopeFieldsAt(
  layout: TemplateLayout,
  from: TemplateRowPlace,
  scopeId: string,
  scopePath?: readonly string[],
): PresetFieldCell[] {
  const path =
    scopePath ??
    (() => {
      const currentPath = repeatScopePathAt(layout, from);
      const index = currentPath.lastIndexOf(scopeId);

      return index === -1 ? [] : currentPath.slice(0, index + 1);
    })();

  const currentPath = repeatScopePathAt(layout, from);
  const isAncestor = path.every((part, index) => currentPath[index] === part);

  if (isAncestor && path.length > 0) {
    const section = sectionAt(layout, from);
    const row = section?.rows[from.rowIndex];
    const tab = layout.tabs[from.tabIndex];
    const last = path.at(-1);

    if (row !== undefined && row.repeat?.id === last && path.length === currentPath.length) {
      return row.cells.filter((cell): cell is PresetFieldCell => cell.kind === 'field');
    }

    const sectionPathLength = currentPath.length - (row?.repeat === undefined ? 0 : 1);

    if (section !== null && section.repeat?.id === last && path.length === sectionPathLength) {
      return section.rows.flatMap((candidateRow) =>
        candidateRow.repeat === undefined
          ? candidateRow.cells.filter((cell): cell is PresetFieldCell => cell.kind === 'field')
          : [],
      );
    }

    if (tab !== undefined && tab.repeat?.id === last && path.length === 1) {
      return tab.sections.flatMap(nonRepeatSectionFields);
    }
  }

  const scoped = repeatSectionByPath(layout, path);

  if (scoped !== null) return sectionFields(scoped);

  const section = sectionAt(layout, from);
  const row = section?.rows[from.rowIndex];
  const tab = layout.tabs[from.tabIndex];

  if (row?.repeat?.id === scopeId) {
    return row.cells.filter((cell): cell is PresetFieldCell => cell.kind === 'field');
  }

  if (section?.repeat?.id === scopeId) {
    return sectionFields(section);
  }

  if (tab?.repeat?.id === scopeId) {
    return tab.sections.flatMap(nonRepeatSectionFields);
  }

  return scopeFieldsByIdFallback(layout, scopeId);
}

export function presetProblems(preset: Preset): PresetProblem[] {
  const problems: PresetProblem[] = [];
  const templateIds = new Set<string>();
  preset.templates.forEach((item, ti) => {
    const path = [ti];

    if (!isTemplateId(item.id))
      problems.push({ failure: { code: 'invalid-template-id', detail: short(item.id) }, path });
    else if (templateIds.has(item.id))
      problems.push({ failure: { code: 'duplicate-template', detail: short(item.id) }, path });
    else templateIds.add(item.id);

    if (item.tabs.length > 1)
      item.tabs.forEach((t, i) => {
        if (t.title === undefined || t.title.trim() === '')
          problems.push({
            failure: { code: 'untitled-tab', detail: short(item.id) },
            path: [...path, i],
          });
      });
    problems.push(...treeProblems(item, path));
    problems.push(...formulaTypeProblems(item, path));

    if (item.repeat !== undefined && !templateHasNameField(item, item.repeat.nameField)) {
      problems.push({
        failure: {
          code: 'bad-name-field',
          detail: short(item.id),
          field: short(item.repeat.nameField),
        },
        path,
      });
    }
  });

  return problems;
}

function templateHasNameField(template: Template, id: string): boolean {
  return template.tabs
    .filter((tab) => tab.repeat === undefined)
    .some((tab) =>
      tab.sections
        .filter((section) => section.repeat === undefined)
        .some((section) =>
          section.rows
            .filter((row) => row.repeat === undefined)
            .some((row) =>
              row.cells.some(
                (candidate) =>
                  candidate.kind === 'field' && candidate.id === id && candidate.type === 'text',
              ),
            ),
        ),
    );
}

function formulaTypeProblems(template: Template, templatePath: number[]): PresetProblem[] {
  const problems: PresetProblem[] = [];

  placedSections(template).forEach(({ place, section }) => {
    section.rows.forEach((row, rowIndex) => {
      row.cells.forEach((candidate, cellIndex) => {
        if (candidate.kind !== 'dice') return;
        const parsed = parseFormula(candidate.formula);

        if (!parsed.isOk()) return;

        const from = { ...place, rowIndex };
        const path = [...templatePath, place.tabIndex, place.sectionIndex, rowIndex, cellIndex];

        problems.push(
          ...unresolvedFormulaProblems(template, from, parsed.value, candidate.formula, path),
        );

        const failure = formulaTypeFailure(template, from, parsed.value, candidate.formula);

        if (failure !== null) problems.push({ failure, path });
      });
    });
  });

  return problems;
}

function unresolvedFormulaProblems(
  template: Template,
  from: TemplateRowPlace,
  tree: FormulaTree,
  formula: string,
  path: readonly number[],
): PresetProblem[] {
  const missing = new Set<string>();

  const walk = (expression: FormulaExpression): void => {
    if (expression.kind === 'field' || expression.kind === 'dice-field') {
      if (resolveFieldReference(template, from, expression.id) === null) missing.add(expression.id);

      return;
    }

    if (expression.kind === 'integer' || expression.kind === 'dice') return;

    if (expression.kind === 'call') {
      walk(expression.argument);

      return;
    }

    walk(expression.left);
    walk(expression.right);
  };

  if (tree.kind === 'comparison') {
    walk(tree.left);
    walk(tree.right);
  } else {
    walk(tree);
  }

  return [...missing].map((field) => ({
    failure: {
      code: 'unresolved-formula-field',
      detail: short(formula),
      field: short(field),
      path,
    },
    path,
  }));
}

function formulaTypeFailure(
  template: Template,
  from: TemplateRowPlace,
  tree: FormulaTree,
  formula: string,
): PresetFailure | null {
  const walk = (expression: FormulaExpression): PresetFailure | null => {
    if (expression.kind === 'field') {
      const field = fieldReference(template, from, expression.id);

      return field?.type === 'dice-choice'
        ? { code: 'die-field-as-number', detail: short(formula), field: short(expression.id) }
        : null;
    }

    if (expression.kind === 'dice-field') {
      const field = fieldReference(template, from, expression.id);

      return field !== null && field.type !== 'dice-choice'
        ? { code: 'field-not-die', detail: short(formula), field: short(expression.id) }
        : null;
    }

    if (expression.kind === 'integer' || expression.kind === 'dice') return null;

    if (expression.kind === 'call') return walk(expression.argument);

    return walk(expression.left) ?? walk(expression.right);
  };

  return tree.kind === 'comparison' ? (walk(tree.left) ?? walk(tree.right)) : walk(tree);
}

function fieldReference(
  template: Template,
  from: TemplateRowPlace,
  id: string,
): PresetFieldCell | null {
  const reference = resolveFieldReference(template, from, id);

  if (reference === null) return null;

  if (reference.scope === 'block') {
    return (
      scopeFieldsAt(
        template,
        from,
        reference.scopeId ?? repeatScopeIdsAt(template, from)[0] ?? '',
      ).find((field) => field.id === id) ?? null
    );
  }

  return (
    plainRow(template, reference.rowId)?.find(
      (candidate): candidate is PresetFieldCell =>
        candidate.kind === 'field' && candidate.id === id,
    ) ?? null
  );
}

function treeProblems(template: Template, templatePath: number[]): PresetProblem[] {
  const problems: PresetProblem[] = [];

  const rootScope: FieldScope = {
    ids: new Set<string>(),
    fields: new Map(),
    parent: null,
  };

  const repeatIdsByParent = new Map<string, Set<string>>();
  const repeatScopes: FieldScope[] = [];

  const newRepeatScope = (parent: FieldScope): FieldScope => {
    const scope: FieldScope = { ids: new Set(), fields: new Map(), parent };

    repeatScopes.push(scope);

    return scope;
  };

  const addRepeat = (
    repeatValue: { id: string; nameField: string },
    parentRepeats: readonly RepeatLocation[],
    path: readonly number[],
  ): RepeatLocation[] => {
    const enclosing = parentRepeats.find((repeatScope) => repeatScope.id === repeatValue.id);

    if (enclosing !== undefined) {
      problems.push({
        failure: {
          code: 'shadowed-repeat-id',
          detail: short(repeatValue.id),
          path,
          enclosingPath: enclosing.path,
        },
        path,
      });
    }

    const parentKey = parentRepeats.map((repeatScope) => repeatScope.path.join('.')).join('/');
    const ids = repeatIdsByParent.get(parentKey) ?? new Set<string>();

    if (ids.has(repeatValue.id)) {
      problems.push({
        failure: { code: 'duplicate-section', detail: short(repeatValue.id) },
        path,
      });
    }

    ids.add(repeatValue.id);
    repeatIdsByParent.set(parentKey, ids);

    return [...parentRepeats, { id: repeatValue.id, path }];
  };

  template.tabs.forEach((tab, ti) => {
    const tabScope = tab.repeat === undefined ? rootScope : newRepeatScope(rootScope);
    let tabRepeatAncestors: readonly RepeatLocation[] = [];

    if (tab.repeat !== undefined) {
      if (!validRepeat(tab.repeat))
        problems.push({ failure: { code: 'bad-repeat' }, path: [...templatePath, ti] });
      tabRepeatAncestors = addRepeat(tab.repeat, [], [...templatePath, ti]);

      if (!hasTextFieldInScope(tab, tab.repeat.nameField, true)) {
        problems.push({
          failure: {
            code: 'bad-name-field',
            detail: short(tab.repeat.id),
            field: short(tab.repeat.nameField),
          },
          path: [...templatePath, ti],
        });
      }
    }

    tab.sections.forEach((section, si) => {
      const sectionPath = [...templatePath, ti, si];
      let sectionRepeatAncestors = tabRepeatAncestors;

      if (section.repeat !== undefined) {
        if (!validRepeat(section.repeat))
          problems.push({ failure: { code: 'bad-repeat' }, path: sectionPath });
        sectionRepeatAncestors = addRepeat(section.repeat, tabRepeatAncestors, sectionPath);
      }

      const sectionScope = section.repeat === undefined ? tabScope : newRepeatScope(tabScope);
      section.rows.forEach((item, ri) => {
        const rowPath = [...sectionPath, ri];

        if (item.repeat !== undefined && !validRepeat(item.repeat))
          problems.push({ failure: { code: 'bad-repeat' }, path: rowPath });

        if (item.repeat !== undefined) {
          addRepeat(item.repeat, sectionRepeatAncestors, rowPath);
        }

        if (section.columns !== undefined && item.cells.length > section.columns)
          problems.push({ failure: { code: 'row-too-wide' }, path: rowPath });
        const rowScope = item.repeat === undefined ? sectionScope : newRepeatScope(sectionScope);
        item.cells.forEach((candidate, ci) => {
          const failure = cellFailure(candidate, rowScope.ids);

          if (
            candidate.kind === 'field' &&
            failure?.code !== 'invalid-id' &&
            !rowScope.fields.has(candidate.id)
          ) {
            rowScope.fields.set(candidate.id, [...rowPath, ci]);
          }

          if (failure !== null) problems.push({ failure, path: [...rowPath, ci] });
        });

        if (item.repeat !== undefined && !hasTextFieldInScope(item, item.repeat.nameField, true)) {
          problems.push({
            failure: {
              code: 'bad-name-field',
              detail: short(item.repeat.id),
              field: short(item.repeat.nameField),
            },
            path: rowPath,
          });
        }
      });

      if (
        section.repeat !== undefined &&
        !hasTextFieldInScope(section, section.repeat.nameField, true)
      ) {
        problems.push({
          failure: {
            code: 'bad-name-field',
            detail: short(section.repeat.id),
            field: short(section.repeat.nameField),
          },
          path: sectionPath,
        });
      }
    });
  });

  problems.push(...shadowedFieldProblems(repeatScopes));

  return problems;
}

function shadowedFieldProblems(scopes: readonly FieldScope[]): PresetProblem[] {
  const problems: PresetProblem[] = [];

  for (const scope of scopes) {
    for (const [field, path] of scope.fields) {
      let enclosing = scope.parent;

      while (enclosing !== null) {
        const enclosingPath = enclosing.fields.get(field);

        if (enclosingPath !== undefined) {
          problems.push({
            failure: { code: 'shadowed-field-id', field, path, enclosingPath },
            path,
          });
          break;
        }

        enclosing = enclosing.parent;
      }
    }
  }

  return problems;
}

function validRepeat(value: unknown): value is { id: string; nameField: string } {
  const parsed = repeat.safeParse(value);

  return parsed.success && isFieldId(parsed.data.id) && isFieldId(parsed.data.nameField);
}

function hasTextFieldInScope(
  owner: Template | PresetTab | PresetSection | PresetRow,
  id: string,
  block: boolean,
): boolean {
  void block;

  const rows =
    'cells' in owner
      ? [owner]
      : 'rows' in owner
        ? owner.rows.filter((row) => row.repeat === undefined)
        : 'sections' in owner
          ? owner.sections
              .filter((section) => section.repeat === undefined)
              .flatMap((section) => section.rows.filter((row) => row.repeat === undefined))
          : owner.tabs.flatMap((tab) =>
              tab.sections
                .filter((section) => section.repeat === undefined)
                .flatMap((section) => section.rows.filter((row) => row.repeat === undefined)),
            );

  return rows.some((item) =>
    rowCells(item).some(
      (candidate) => candidate.kind === 'field' && candidate.id === id && candidate.type === 'text',
    ),
  );
}

function cellFailure(candidate: PresetCell, scope: Set<string>): PresetFailure | null {
  if (candidate.kind === 'text' || candidate.kind === 'token') {
    if (candidate.kind === 'token' && !isFieldId(candidate.id))
      return { code: 'invalid-id', detail: short(candidate.id) };

    if (candidate.kind === 'token' && scope.has(candidate.id))
      return { code: 'duplicate-id', detail: short(candidate.id) };

    if (candidate.kind === 'token') scope.add(candidate.id);

    return null;
  }

  if (candidate.kind === 'dice') {
    const parsed = parseFormula(candidate.formula);

    if (!parsed.isOk()) return { code: 'bad-formula', detail: short(candidate.formula) };

    return nameFailure(candidate.name, short(candidate.formula), 'dice');
  }

  if (!isFieldId(candidate.id)) return { code: 'invalid-id', detail: short(candidate.id) };

  if (scope.has(candidate.id)) return { code: 'duplicate-id', detail: short(candidate.id) };
  scope.add(candidate.id);

  if (candidate.type === 'select' || candidate.type === 'dice-choice') {
    if (candidate.options.length === 0) return { code: 'no-options', field: short(candidate.id) };
    const seen = new Set<string>();

    for (const option of candidate.options) {
      if (option.trim() === '') return { code: 'blank-option', field: short(candidate.id) };

      if (seen.has(option))
        return { code: 'duplicate-option', detail: short(option), field: short(candidate.id) };
      seen.add(option);

      if (candidate.type === 'dice-choice' && !/^d(?:[1-9][0-9]{0,2}|1000)$/.test(option)) {
        return { code: 'bad-die-option', detail: short(option), field: short(candidate.id) };
      }
    }
  }

  return nameFailure(candidate.name, short(candidate.id), 'field');
}

function nameFailure(
  name: string | undefined,
  detail: string,
  cellKind: 'field' | 'dice',
): PresetFailure | null {
  if (name === undefined) return null;

  if (name.trim() === '') return { code: 'blank-name', detail, cell: cellKind };

  return Array.from(name).length > CELL_NAME_MAX_CHARACTERS
    ? { code: 'long-name', detail, cell: cellKind }
    : null;
}

function short(value: string): string {
  const chars = Array.from(value);

  return chars.length > DETAIL_MAX_CHARACTERS
    ? `${chars.slice(0, DETAIL_MAX_CHARACTERS).join('')}…`
    : value;
}
