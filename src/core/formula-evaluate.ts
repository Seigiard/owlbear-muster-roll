import type {
  ArithmeticOperator,
  ComparisonOperator,
  FormulaExpression,
  FormulaTree,
} from '@/core/formula';
import { parseNumberInput } from '@/core/number-input';
import {
  plainRow,
  repeatScopeIdsAt,
  repeatScopePathAt,
  resolveFieldReference,
  scopeFieldsAt,
  sectionAt,
  type PresetCell,
  type PresetFieldCell,
  type TemplateLayout,
  type TemplateRowPlace,
} from '@/core/preset';
import type { FieldValue } from '@/core/records';
import { Result } from 'better-result';
import { isChecked, valueText, type FieldValueMap } from '@/core/sheet-values';

const NO_VALUES: FieldValueMap = new Map();

// The comparison's left side is the roll and its right side the target. With no comparison the
// whole tree is the roll, `target` and `outcome` are `null` and `targetFaces` is empty. `faces` are
// the dice of the roll side, `targetFaces` those of the target side, each in tree order.
export type RollResult = {
  roll: number;
  faces: number[];
  target: number | null;
  targetFaces: number[];
  outcome: 'success' | 'failure' | null;
};

// `field` names an id that is unknown, out of scope, empty or not a number. `arithmetic` is a
// division by zero or a step that is not finite or not a safe integer in size, and names no field.
export type EvaluationFailure = { code: 'field'; fieldId: string } | { code: 'arithmetic' };

// The number an id stands for, or `null` when it gives the field error.
export type FieldLookup = (id: string) => number | null;

// The number of sides chosen by a dice-choice field, or `null` for an unknown, empty, non-die or
// differently typed value. A stale value that is still a die size remains usable.
type DiceFieldLookup = (id: string) => number | null;

// A value in [0, 1), as `Math.random` returns.
export type RandomSource = () => number;

// The face one die of `sides` shows. The evaluator clamps a face out of range to [1, sides].
export type FaceSource = (sides: number) => number;

// One `NdM` of a formula.
export type DiceTerm = { count: number; sides: number };

// The face one die of `sides` shows.
export type DieFace = { sides: number; face: number };

// The values of the plain row named by `rowId`, read from the sheet's root block.
type SheetRowValues = (rowId: string) => FieldValueMap;

type BlockValues = (scopePath: readonly string[]) => FieldValueMap | null;

// Walks the Story 1.5 tree in order, left before right, so dice faces come out in tree order. The
// first failure stops the walk, and the faces rolled so far are discarded.
export function evaluateFormula(
  tree: FormulaTree,
  lookup: FieldLookup,
  faces: FaceSource = randomFaces(Math.random),
): Result<RollResult, EvaluationFailure> {
  const rollFaces: number[] = [];
  const targetFaces: number[] = [];
  let sideFaces = rollFaces;

  // Past the safe range a number is inexact, so it is refused like Infinity.
  function evaluate(expression: FormulaExpression): Result<number, EvaluationFailure> {
    const value = evaluateStep(expression);

    if (
      value.isOk() &&
      (!Number.isFinite(value.value) || Math.abs(value.value) > Number.MAX_SAFE_INTEGER)
    ) {
      return Result.err({ code: 'arithmetic' });
    }

    return value;
  }

  function evaluateStep(expression: FormulaExpression): Result<number, EvaluationFailure> {
    if (expression.kind === 'integer') {
      return Result.ok(expression.value);
    }

    if (expression.kind === 'dice') {
      return Result.ok(rollDice(expression.count, expression.sides));
    }

    if (expression.kind === 'field') {
      const value = lookup(expression.id);

      return value === null
        ? Result.err({ code: 'field', fieldId: expression.id })
        : Result.ok(value);
    }

    if (expression.kind === 'dice-field') {
      return Result.err({ code: 'field', fieldId: expression.id });
    }

    if (expression.kind === 'call') {
      const argument = evaluate(expression.argument);

      if (!argument.isOk()) {
        return argument;
      }

      return Result.ok(
        expression.name === 'floor' ? Math.floor(argument.value) : Math.ceil(argument.value),
      );
    }

    const left = evaluate(expression.left);

    if (!left.isOk()) {
      return left;
    }

    const right = evaluate(expression.right);

    if (!right.isOk()) {
      return right;
    }

    return arithmetic(expression.operator, left.value, right.value);
  }

  function rollDice(count: number, sides: number): number {
    let total = 0;

    for (let index = 0; index < count; index += 1) {
      const face = clampFace(faces(sides), sides);

      sideFaces.push(face);
      total += face;
    }

    return total;
  }

  if (tree.kind !== 'comparison') {
    const roll = evaluate(tree);

    return roll.isOk()
      ? Result.ok({ roll: roll.value, faces: rollFaces, target: null, targetFaces, outcome: null })
      : roll;
  }

  const roll = evaluate(tree.left);

  if (!roll.isOk()) {
    return roll;
  }

  sideFaces = targetFaces;

  const target = evaluate(tree.right);

  if (!target.isOk()) {
    return target;
  }

  const holds = compare(tree.operator, roll.value, target.value);

  return Result.ok({
    roll: roll.value,
    faces: rollFaces,
    target: target.value,
    targetFaces,
    outcome: holds ? 'success' : 'failure',
  });
}

// Each face is `floor(random() * sides) + 1`.
export function randomFaces(random: RandomSource): FaceSource {
  return (sides) => Math.floor(random() * sides) + 1;
}

// The listed faces in order, one per die, each for a die of its `sides`. A die of other sides, or
// one past the end of the list, throws: the caller builds the list from `formulaDiceTerms`, so
// either means a broken caller, not a bad formula.
export function listedFaces(faces: readonly DieFace[]): FaceSource {
  let index = 0;

  return (sides) => {
    const die = faces[index];

    if (die?.sides !== sides) {
      throw new Error(`Listed face ${index + 1} is not for a d${sides}`);
    }

    index += 1;

    return die.face;
  };
}

// The `NdM` terms of a formula, both sides of a comparison, in the order the evaluator rolls them.
export function formulaDiceTerms(tree: FormulaTree): DiceTerm[] {
  const terms: DiceTerm[] = [];

  function walk(expression: FormulaTree): void {
    switch (expression.kind) {
      case 'dice':
        terms.push({ count: expression.count, sides: expression.sides });

        return;
      case 'call':
        walk(expression.argument);

        return;
      case 'binary':
      case 'comparison':
        walk(expression.left);
        walk(expression.right);

        return;
      case 'integer':
      case 'field':
      case 'dice-field':
        return;
      default:
        expression satisfies never;
    }
  }

  walk(tree);

  return terms;
}

// The dice-choice lookup for a dice cell in the row at `from`. It uses the same repeat-block-first
// scope as `formulaFieldLookup`, but accepts only a field of type `dice-choice` and a value d1..d1000.
export function formulaDiceFieldLookup(
  layout: TemplateLayout,
  from: TemplateRowPlace,
  sheetRow: SheetRowValues,
  ownBlock: FieldValueMap = NO_VALUES,
  blockAt: BlockValues = () => null,
): DiceFieldLookup {
  return (id) => {
    const resolved = resolvedFieldLookup(layout, from, id);

    if (resolved === null) return null;

    const { reference, cell, scopePath } = resolved;

    if (cell === null || cell.type !== 'dice-choice') {
      return null;
    }

    const values =
      reference.scope === 'block'
        ? blockValuesFor(layout, from, scopePath, ownBlock, blockAt)
        : sheetRow(reference.rowId);

    return diceChoiceSides(valueText(values.get(id)));
  };
}

// Replaces every dice-choice node with a literal dice node before terms are listed or the tree is
// evaluated. Unknown, empty and non-die values stay roll-time field errors; a stale die-size value
// is resolved and rolled even when it is no longer one of the field's options.
export function resolveFormulaDiceFields(
  tree: FormulaTree,
  lookup: DiceFieldLookup,
): Result<FormulaTree, Extract<EvaluationFailure, { code: 'field' }>> {
  function resolveExpression(
    expression: FormulaExpression,
  ): Result<FormulaExpression, Extract<EvaluationFailure, { code: 'field' }>> {
    if (expression.kind === 'dice-field') {
      const sides = lookup(expression.id);

      return sides === null
        ? Result.err({ code: 'field', fieldId: expression.id })
        : Result.ok({ kind: 'dice', count: expression.count, sides });
    }

    if (
      expression.kind === 'integer' ||
      expression.kind === 'dice' ||
      expression.kind === 'field'
    ) {
      return Result.ok(expression);
    }

    if (expression.kind === 'call') {
      const argument = resolveExpression(expression.argument);

      return argument.isOk() ? Result.ok({ ...expression, argument: argument.value }) : argument;
    }

    const left = resolveExpression(expression.left);

    if (!left.isOk()) {
      return left;
    }

    const right = resolveExpression(expression.right);

    return right.isOk()
      ? Result.ok({ ...expression, left: left.value, right: right.value })
      : right;
  }

  if (tree.kind === 'comparison') {
    const left = resolveExpression(tree.left);

    if (!left.isOk()) {
      return left;
    }

    const right = resolveExpression(tree.right);

    return right.isOk() ? Result.ok({ ...tree, left: left.value, right: right.value }) : right;
  }

  return resolveExpression(tree);
}

// The lookup for a dice cell in the row at `from`. It resolves fields in order: the cell's own
// repeat block (`ownBlock`), enclosing blocks from nearest outward (`blockAt` with the owning scope
// path), then the same sheet (`sheetRow`). An id never crosses sheets.
export function formulaFieldLookup(
  layout: TemplateLayout,
  from: TemplateRowPlace,
  sheetRow: SheetRowValues,
  ownBlock: FieldValueMap = NO_VALUES,
  blockAt: BlockValues = () => null,
): FieldLookup {
  return (id) => {
    const resolved = resolvedFieldLookup(layout, from, id);

    if (resolved === null) return null;

    const { reference, cell, scopePath } = resolved;

    if (cell === null) {
      return null;
    }

    const values =
      reference.scope === 'block'
        ? blockValuesFor(layout, from, scopePath, ownBlock, blockAt)
        : sheetRow(reference.rowId);

    return fieldNumber(cell, values.get(id));
  };
}

type ReferencedFieldCell = {
  cell: PresetFieldCell | null;
  scopePath: readonly string[];
};

function resolvedFieldLookup(
  layout: TemplateLayout,
  from: TemplateRowPlace,
  id: string,
):
  | (ReferencedFieldCell & { reference: NonNullable<ReturnType<typeof resolveFieldReference>> })
  | null {
  const section = sectionAt(layout, from);
  const reference = resolveFieldReference(layout, from, id);

  if (reference === null || section === null) return null;

  return { reference, ...referencedFieldCell(layout, from, reference, id) };
}

function referencedFieldCell(
  layout: TemplateLayout,
  from: TemplateRowPlace,
  reference: NonNullable<ReturnType<typeof resolveFieldReference>>,
  id: string,
): ReferencedFieldCell {
  const scopePath =
    reference.scope === 'block' ? (reference.scopePath ?? repeatScopePathAt(layout, from)) : [];

  const cell =
    reference.scope === 'block'
      ? (scopeFieldsAt(
          layout,
          from,
          reference.scopeId ?? repeatScopeIdsAt(layout, from)[0] ?? '',
          scopePath,
        ).find((field) => field.id === id) ?? null)
      : fieldInCells(plainRow(layout, reference.rowId) ?? [], id);

  return { cell, scopePath };
}

// A `check` field is never empty: only `true` counts as 1. A `number` or `text` field counts only
// when the Story 1.9 parser accepts the whole text the field shows, so a value of another type, as a
// field whose type changed leaves it, counts as it reads. An empty text parses to `null`, which is
// the empty-field error.
function fieldNumber(cell: PresetFieldCell, value: FieldValue | undefined): number | null {
  if (cell.type === 'check') {
    return isChecked(value) ? 1 : 0;
  }

  const parsed = parseNumberInput(valueText(value));

  return parsed.isOk() ? parsed.value : null;
}

function diceChoiceSides(value: string): number | null {
  const match = /^d([1-9][0-9]{0,2}|1000)$/.exec(value);

  return match === null ? null : Number(match[1]);
}

function arithmetic(
  operator: ArithmeticOperator,
  left: number,
  right: number,
): Result<number, EvaluationFailure> {
  if (operator === '+') {
    return Result.ok(left + right);
  }

  if (operator === '-') {
    return Result.ok(left - right);
  }

  if (operator === '*') {
    return Result.ok(left * right);
  }

  return right === 0 ? Result.err({ code: 'arithmetic' }) : Result.ok(left / right);
}

// A random source outside [0, 1) would give a face of 0 or sides + 1, and NaN no face at all.
function clampFace(face: number, sides: number): number {
  return Number.isFinite(face) ? Math.min(Math.max(face, 1), sides) : 1;
}

function compare(operator: ComparisonOperator, roll: number, target: number): boolean {
  if (operator === '<=') {
    return roll <= target;
  }

  if (operator === '<') {
    return roll < target;
  }

  if (operator === '>=') {
    return roll >= target;
  }

  return roll > target;
}

function blockValuesFor(
  layout: TemplateLayout,
  from: TemplateRowPlace,
  scopePath: readonly string[],
  ownBlock: FieldValueMap,
  blockAt: BlockValues,
): FieldValueMap {
  const ownScopePath = repeatScopePathAt(layout, from);

  if (
    scopePath.length === ownScopePath.length &&
    scopePath.every((id, index) => id === ownScopePath[index])
  ) {
    return ownBlock;
  }

  return blockAt(scopePath) ?? NO_VALUES;
}

function fieldInCells(cells: readonly PresetCell[], id: string): PresetFieldCell | null {
  const cell = cells.find((candidate) => candidate.kind === 'field' && candidate.id === id);

  return cell?.kind === 'field' ? cell : null;
}
